import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { makeTempClient, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useDorm } from "../lib/dorm";

interface Member { user_id: string; email: string; role: "owner" | "staff" }
interface Invite { id: string; email: string }

export default function Staff() {
  const { user } = useAuth();
  const { dorm, isOwner } = useDorm();
  const [members, setMembers] = useState<Member[]>([]);
  const [waiting, setWaiting] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!dorm) return;
    const m = await supabase.from("dorm_members").select("user_id, email, role").eq("dorm_id", dorm.id).order("created_at");
    setMembers((m.data as Member[]) ?? []);
    if (isOwner) {
      const i = await supabase.from("staff_invites").select("id, email").eq("dorm_id", dorm.id).eq("status", "pending");
      setWaiting((i.data as Invite[]) ?? []);
    }
  }, [dorm, isOwner]);
  useEffect(() => { load(); }, [load]);

  // เจ้าของสร้างบัญชีพนักงาน: กำหนดอีเมล + รหัสผ่านให้เอง
  const addStaff = async (e: FormEvent) => {
    e.preventDefault();
    if (!dorm) return;
    const addr = email.trim().toLowerCase();
    if (members.some((m) => m.email === addr)) return toast.error("อีเมลนี้เป็นสมาชิกอยู่แล้ว");
    setBusy(true);
    const tmp = makeTempClient();
    const { data, error } = await tmp.auth.signUp({ email: addr, password: pw });
    if (error || !data.user || data.user.identities?.length === 0) {
      setBusy(false);
      return toast.error(
        error?.message?.toLowerCase().includes("already") || data?.user?.identities?.length === 0
          ? "อีเมลนี้มีบัญชีอยู่แล้ว ใช้อีเมลอื่น"
          : "สร้างบัญชีไม่สำเร็จ: " + (error?.message ?? "")
      );
    }
    await supabase.from("staff_invites").delete().eq("dorm_id", dorm.id).eq("email", addr);
    const { error: e2 } = await supabase.from("staff_invites").insert({ dorm_id: dorm.id, email: addr });
    setBusy(false);
    if (e2) return toast.error("บันทึกสิทธิ์ไม่สำเร็จ: " + e2.message);
    toast.success(`สร้างบัญชีให้ ${addr} แล้ว บอกอีเมลและรหัสผ่านให้พนักงานได้เลย`, { duration: 7000 });
    setEmail(""); setPw("");
    load();
  };

  const removeMember = async (m: Member) => {
    if (!dorm || !confirm(`ลบ ${m.email} ออกจากหอพัก?\nจะเข้าระบบไม่ได้อีก`)) return;
    const { error } = await supabase.rpc("remove_member", { p_dorm: dorm.id, p_user: m.user_id });
    if (error) toast.error(error.message); else { toast.success("ลบแล้ว"); load(); }
  };

  const cancelWaiting = async (i: Invite) => {
    if (!confirm(`ยกเลิกสิทธิ์ของ ${i.email}?`)) return;
    const { error } = await supabase.from("staff_invites").delete().eq("id", i.id);
    if (error) toast.error(error.message); else load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">พนักงาน</h1>
        <p className="text-sm text-slate-500">เจ้าของสร้างบัญชีให้พนักงาน (กำหนดอีเมลและรหัสผ่านเอง) พนักงานนำไปล็อกอินที่หน้าเข้าสู่ระบบ</p>
      </div>

      {isOwner && (
        <form onSubmit={addStaff} className="card grid gap-2 p-4 sm:grid-cols-[1fr_1fr_auto]">
          <input className="input" type="email" required placeholder="อีเมลพนักงาน" autoComplete="off"
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="input" type="text" required minLength={8} placeholder="รหัสผ่าน (อย่างน้อย 8 ตัว)" autoComplete="off"
            value={pw} onChange={(e) => setPw(e.target.value)} />
          <button className="btn" disabled={busy}><UserPlus className="h-4 w-4" />เพิ่มพนักงาน</button>
        </form>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">สมาชิก ({members.length})</h2>
        <ul className="card divide-y divide-slate-100">
          {members.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {m.email}{m.user_id === user?.id && <span className="text-slate-400"> (คุณ)</span>}
              </span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${m.role === "owner" ? "bg-indigo-100 text-indigo-700" : "bg-slate-100"}`}>
                {m.role === "owner" ? "เจ้าของ" : "พนักงาน"}
              </span>
              {isOwner && m.role !== "owner" && (
                <button className="btn-outline px-2" aria-label="ลบพนักงาน" onClick={() => removeMember(m)}>
                  <Trash2 className="h-4 w-4 text-red-600" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {isOwner && waiting.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">สร้างบัญชีแล้ว รอล็อกอินครั้งแรก</h2>
          <ul className="card divide-y divide-slate-100">
            {waiting.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1 truncate">{i.email}</span>
                <button className="btn-outline px-2" aria-label="ยกเลิก" onClick={() => cancelWaiting(i)}>
                  <Trash2 className="h-4 w-4 text-red-600" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
