-- ============================================================
-- ระบบหอพัก (หอเดียว) — รันไฟล์นี้ทั้งไฟล์ใน Supabase → SQL Editor
-- รันซ้ำได้: จะล้างตารางเดิมของระบบนี้ก่อน (ข้อมูลเดิมจะหาย)
-- ============================================================
drop table if exists public.audit_logs, public.access_logs, public.residents,
  public.rooms, public.staff_invites, public.dorm_members, public.dorms cascade;
drop function if exists public.create_dorm(text), public.accept_invite(text),
  public.claim_membership(), public.dorm_exists(), public.remove_member(uuid, uuid),
  public.is_member(uuid), public.is_owner(uuid), public.tg_audit(),
  public.tg_set_recorder(), public.tg_set_inviter(), public.tg_updated_at() cascade;

-- ---------- ตาราง ----------
create table public.dorms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.dorm_members (
  dorm_id uuid not null references public.dorms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner','staff')),
  created_at timestamptz not null default now(),
  primary key (dorm_id, user_id)
);

create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references public.dorms(id) on delete cascade,
  email text not null,
  role text not null default 'staff' check (role in ('staff')),
  token text not null unique
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  status text not null default 'pending' check (status in ('pending','accepted')),
  invited_by uuid,
  created_at timestamptz not null default now(),
  unique (dorm_id, email)
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references public.dorms(id) on delete cascade,
  room_no text not null,
  floor int,
  monthly_rent numeric not null default 0 check (monthly_rent >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dorm_id, room_no)
);

create table public.residents (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references public.dorms(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete set null,
  full_name text not null,
  phone text,
  move_in_date date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.access_logs (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references public.dorms(id) on delete cascade,
  person_type text not null check (person_type in ('resident','visitor')),
  resident_id uuid references public.residents(id) on delete set null,
  person_name text not null,
  room_no text,
  direction text not null check (direction in ('in','out')),
  note text,
  occurred_at timestamptz not null default now(),
  recorded_by uuid,
  recorded_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.access_logs (dorm_id, occurred_at desc);

create table public.audit_logs (
  id bigserial primary key,
  dorm_id uuid,
  user_id uuid,
  user_email text,
  table_name text not null,
  action text not null check (action in ('INSERT','UPDATE','DELETE')),
  record_label text,
  changes jsonb,
  data jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_logs (dorm_id, created_at desc);

-- ---------- ฟังก์ชันตรวจสิทธิ์ ----------
create or replace function public.is_member(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from dorm_members where dorm_id = d and user_id = auth.uid());
$$;
create or replace function public.is_owner(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from dorm_members where dorm_id = d and user_id = auth.uid() and role = 'owner');
$$;

-- ---------- RPC: สร้างหอพัก / รับคำเชิญ / ลบพนักงาน ----------
-- มีหอพักถูกตั้งค่าแล้วหรือยัง (เรียกได้ก่อนล็อกอิน ใช้ตัดสินใจว่าจะแสดงหน้าตั้งค่าครั้งแรกไหม)
create or replace function public.dorm_exists() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from dorms);
$$;

-- ตั้งค่าครั้งแรก: สร้างหอพัก + ผู้ใช้คนนี้เป็นเจ้าของ (ทำได้ครั้งเดียว มีหอเดียว)
create or replace function public.create_dorm(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare d uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if exists (select 1 from dorms) then raise exception 'ระบบถูกตั้งค่าแล้ว'; end if;
  if length(trim(coalesce(p_name,''))) = 0 then raise exception 'กรุณากรอกชื่อหอพัก'; end if;
  insert into dorms(name, owner_id) values (trim(p_name), auth.uid()) returning id into d;
  insert into dorm_members(dorm_id, user_id, email, role)
    values (d, auth.uid(), lower(auth.jwt() ->> 'email'), 'owner');
  return d;
end $$;

-- พนักงานล็อกอินครั้งแรก: ถ้าเจ้าของเพิ่มอีเมลนี้ไว้ จะได้สิทธิ์เข้าหอพักอัตโนมัติ
create or replace function public.claim_membership() returns uuid
language plpgsql security definer set search_path = public as $$
declare inv staff_invites; me text := lower(coalesce(auth.jwt() ->> 'email',''));
begin
  if auth.uid() is null then return null; end if;
  select * into inv from staff_invites where lower(email) = me and status = 'pending' limit 1;
  if not found then return null; end if;
  insert into dorm_members(dorm_id, user_id, email, role)
    values (inv.dorm_id, auth.uid(), me, 'staff') on conflict do nothing;
  update staff_invites set status = 'accepted' where id = inv.id;
  return inv.dorm_id;
end $$;

create or replace function public.remove_member(p_dorm uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m dorm_members;
begin
  if not is_owner(p_dorm) then raise exception 'เฉพาะเจ้าของเท่านั้น'; end if;
  select * into m from dorm_members where dorm_id = p_dorm and user_id = p_user;
  if not found then return; end if;
  if m.role = 'owner' then raise exception 'ลบเจ้าของไม่ได้'; end if;
  delete from dorm_members where dorm_id = p_dorm and user_id = p_user;
  delete from staff_invites where dorm_id = p_dorm and lower(email) = lower(m.email);
end $$;

grant execute on function public.create_dorm(text), public.claim_membership(),
  public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.dorm_exists() to anon, authenticated;

-- ---------- Trigger ----------
create or replace function public.tg_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;

create trigger t_rooms_upd before update on rooms for each row execute function tg_updated_at();
create trigger t_res_upd before update on residents for each row execute function tg_updated_at();
create trigger t_acc_upd before update on access_logs for each row execute function tg_updated_at();

-- ผู้บันทึกกำหนดโดยฐานข้อมูล ปลอมจากหน้าเว็บไม่ได้
create or replace function public.tg_set_recorder() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.recorded_by := auth.uid();
    new.recorded_by_email := lower(coalesce(auth.jwt() ->> 'email',''));
  else
    new.recorded_by := old.recorded_by;
    new.recorded_by_email := old.recorded_by_email;
  end if;
  return new;
end $$;
create trigger t_acc_rec before insert or update on access_logs
  for each row execute function tg_set_recorder();

create or replace function public.tg_set_inviter() returns trigger
language plpgsql security definer set search_path = public as $$
begin new.invited_by := auth.uid(); new.email := lower(trim(new.email)); return new; end $$;
create trigger t_inv_by before insert on staff_invites
  for each row execute function tg_set_inviter();

-- บันทึกประวัติการแก้ไข: ใคร / ทำอะไร / ค่าเดิม → ค่าใหม่
create or replace function public.tg_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; o jsonb; diff jsonb := '{}'::jsonb; k text; lbl text; did uuid;
begin
  r := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  o := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  lbl := coalesce(r->>'full_name', r->>'person_name', r->>'room_no', r->>'name', r->>'email', r->>'id');
  did := nullif(case when tg_table_name = 'dorms' then r->>'id' else r->>'dorm_id' end, '')::uuid;

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(r) loop
      if k <> 'updated_at' and (o->k) is distinct from (r->k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('old', o->k, 'new', r->k));
      end if;
    end loop;
    if diff = '{}'::jsonb then return new; end if;
  end if;

  insert into audit_logs(dorm_id, user_id, user_email, table_name, action, record_label, changes, data)
  values (did, auth.uid(), lower(auth.jwt() ->> 'email'), tg_table_name, tg_op, lbl,
          case when tg_op = 'UPDATE' then diff end,
          case when tg_op <> 'UPDATE' then r end);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger a_dorms after update on dorms for each row execute function tg_audit();
create trigger a_members after insert or update or delete on dorm_members for each row execute function tg_audit();
create trigger a_invites after insert or update or delete on staff_invites for each row execute function tg_audit();
create trigger a_rooms after insert or update or delete on rooms for each row execute function tg_audit();
create trigger a_res after insert or update or delete on residents for each row execute function tg_audit();
create trigger a_acc after insert or update or delete on access_logs for each row execute function tg_audit();

revoke execute on function public.tg_audit(), public.tg_set_recorder(), public.tg_set_inviter()
  from public, anon, authenticated;

-- ---------- RLS ----------
alter table dorms enable row level security;
alter table dorm_members enable row level security;
alter table staff_invites enable row level security;
alter table rooms enable row level security;
alter table residents enable row level security;
alter table access_logs enable row level security;
alter table audit_logs enable row level security;

grant select, update on dorms to authenticated;
grant select on dorm_members to authenticated;
grant select, insert, delete on staff_invites to authenticated;
grant select, insert, update, delete on rooms, residents, access_logs to authenticated;
grant select on audit_logs to authenticated;

create policy dorms_sel on dorms for select to authenticated using (is_member(id));
create policy dorms_upd on dorms for update to authenticated using (is_owner(id)) with check (is_owner(id));

create policy mem_sel on dorm_members for select to authenticated using (is_member(dorm_id));
-- ไม่มี policy เขียน: เพิ่ม/ลบสมาชิกผ่าน RPC เท่านั้น

create policy inv_sel on staff_invites for select to authenticated using (is_owner(dorm_id));
create policy inv_ins on staff_invites for insert to authenticated with check (is_owner(dorm_id));
create policy inv_del on staff_invites for delete to authenticated using (is_owner(dorm_id));

create policy rooms_sel on rooms for select to authenticated using (is_member(dorm_id));
create policy rooms_ins on rooms for insert to authenticated with check (is_member(dorm_id));
create policy rooms_upd on rooms for update to authenticated using (is_member(dorm_id)) with check (is_member(dorm_id));
create policy rooms_del on rooms for delete to authenticated using (is_owner(dorm_id));

create policy res_sel on residents for select to authenticated using (is_member(dorm_id));
create policy res_ins on residents for insert to authenticated with check (is_member(dorm_id));
create policy res_upd on residents for update to authenticated using (is_member(dorm_id)) with check (is_member(dorm_id));
create policy res_del on residents for delete to authenticated using (is_owner(dorm_id));

create policy acc_sel on access_logs for select to authenticated using (is_member(dorm_id));
create policy acc_ins on access_logs for insert to authenticated with check (is_member(dorm_id));
create policy acc_upd on access_logs for update to authenticated using (is_member(dorm_id)) with check (is_member(dorm_id));
create policy acc_del on access_logs for delete to authenticated using (is_owner(dorm_id));

-- audit_logs: อ่านได้อย่างเดียว ไม่มี policy แก้ไข/ลบ
create policy audit_sel on audit_logs for select to authenticated
  using (dorm_id is not null and is_member(dorm_id));
