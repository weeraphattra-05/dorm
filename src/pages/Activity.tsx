import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Download, History, Pencil, Plus, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useDorm } from "../lib/dorm";
import { downloadCsv, fmtDateTime, todayStr } from "../lib/csv";

interface AuditLog {
  id: number; user_email: string | null; table_name: string; action: "INSERT" | "UPDATE" | "DELETE";
  record_label: string | null; changes: Record<string, { old: unknown; new: unknown }> | null;
  data: Record<string, unknown> | null; created_at: string;
}

const TABLE: Record<string, string> = {
  rooms: "ห้องพัก", residents: "ผู้พัก", access_logs: "บันทึกเข้า-ออก",
  staff_invites: "คำเชิญพนักงาน", dorm_members: "สมาชิก", dorms: "ข้อมูลหอพัก",
};
const FIELD: Record<string, string> = {
  room_no: "เลขห้อง", floor: "ชั้น", monthly_rent: "ค่าเช่า/เดือน", full_name: "ชื่อ-นามสกุล",
  phone: "เบอร์โทร", room_id: "ห้อง", move_in_date: "วันเข้าพัก", is_active: "พักอยู่",
  person_name: "ชื่อ", person_type: "ประเภทบุคคล", direction: "เข้า/ออก", occurred_at: "วันเวลา",
  note: "หมายเหตุ", recorded_by_email: "ผู้บันทึก", email: "อีเมล", role: "ตำแหน่ง",
  status: "สถานะ", name: "ชื่อ", move_out_date: "วันที่ออก", stay_price: "ราคา",
  guests_count: "จำนวนคน", payment_status: "การชำระเงิน", deposit_amount: "ยอดมัดจำ",
  slip_path: "สลีป", rental_type: "ประเภทเช่า", bed_type: "ประเภทเตียง",
};
// แปลงค่าที่เก็บเป็นรหัสให้อ่านง่าย (เฉพาะช่องที่เป็นรหัส)
const VALUE_LABEL: Record<string, Record<string, string>> = {
  payment_status: { full: "ชำระเต็มจำนวน", deposit: "มัดจำ" },
  rental_type: { monthly: "รายเดือน", daily: "รายวัน" },
  bed_type: { single: "เตียงเดี่ยว", double: "เตียงคู่" },
  direction: { in: "เข้า", out: "ออก" },
  person_type: { resident: "ผู้พัก", visitor: "ผู้มาเยี่ยม" },
  role: { owner: "เจ้าของ", staff: "พนักงาน" },
  status: { pending: "รอล็อกอินครั้งแรก", accepted: "ล็อกอินแล้ว" },
};
const ACTION = {
  INSERT: { label: "เพิ่ม", icon: Plus, cls: "bg-green-100 text-green-700" },
  UPDATE: { label: "แก้ไข", icon: Pencil, cls: "bg-blue-100 text-blue-700" },
  DELETE: { label: "ลบ", icon: Trash2, cls: "bg-red-100 text-red-700" },
} as const;
const HIDDEN = new Set(["id", "dorm_id", "created_at", "updated_at", "invited_by", "user_id", "owner_id", "token", "recorded_by", "resident_id"]);

const show = (v: unknown, key?: string): string => {
  if (key && typeof v === "string" && VALUE_LABEL[key]?.[v]) return VALUE_LABEL[key][v];
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "ใช่" : "ไม่";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
};

export default function Activity() {
  const { dorm } = useDorm();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [tf, setTf] = useState("all");
  const [uf, setUf] = useState("all");

  useEffect(() => {
    if (!dorm) return;
    setLoading(true);
    supabase.from("audit_logs").select("*").eq("dorm_id", dorm.id)
      .order("created_at", { ascending: false }).limit(2000)
      .then(({ data, error }) => {
        setError(error?.message ?? null);
        setLogs((data as AuditLog[]) ?? []);
        setLoading(false);
      });
  }, [dorm]);

  const users = useMemo(() => [...new Set(logs.map((l) => l.user_email ?? "ระบบ"))], [logs]);
  const tables = useMemo(() => [...new Set(logs.map((l) => l.table_name))], [logs]);
  const filtered = logs.filter((l) => (tf === "all" || l.table_name === tf) && (uf === "all" || (l.user_email ?? "ระบบ") === uf));

  const fieldsOf = (l: AuditLog) =>
    Object.entries((l.action === "UPDATE" ? l.changes : l.data) ?? {}).filter(([k]) => !HIDDEN.has(k));

  const exportCsv = () => {
    if (!filtered.length) return;
    downloadCsv(`ประวัติการแก้ไข_${todayStr()}.csv`,
      ["วันเวลา", "ผู้แก้ไข", "การกระทำ", "ประเภทข้อมูล", "รายการ", "รายละเอียด"],
      filtered.map((l) => [
        fmtDateTime(l.created_at), l.user_email ?? "ระบบ", ACTION[l.action].label,
        TABLE[l.table_name] ?? l.table_name, l.record_label ?? "",
        fieldsOf(l).map(([k, v]) => l.action === "UPDATE"
          ? `${FIELD[k] ?? k}: ${show((v as any).old, k)} → ${show((v as any).new, k)}`
          : `${FIELD[k] ?? k}: ${show(v, k)}`).join(" | "),
      ]));
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">ประวัติการแก้ไข</h1>
        <p className="text-sm text-slate-500">บันทึกอัตโนมัติทุกครั้งที่มีการเพิ่ม แก้ไข หรือลบข้อมูล (แก้ไขหรือลบประวัติไม่ได้)</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <select className="input h-9 w-auto" value={tf} onChange={(e) => setTf(e.target.value)} aria-label="กรองประเภท">
          <option value="all">ทุกประเภท</option>
          {tables.map((t) => <option key={t} value={t}>{TABLE[t] ?? t}</option>)}
        </select>
        <select className="input h-9 w-auto" value={uf} onChange={(e) => setUf(e.target.value)} aria-label="กรองผู้แก้ไข">
          <option value="all">ทุกคน</option>
          {users.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
        <button className="btn-outline ml-auto" onClick={exportCsv}><Download className="h-4 w-4" />ส่งออก CSV ({filtered.length})</button>
      </div>

      <div className="card overflow-hidden">
        {loading && <p className="p-8 text-center text-sm text-slate-500">กำลังโหลด...</p>}
        {!loading && error && <p className="p-8 text-center text-sm text-red-600">โหลดไม่สำเร็จ: {error}</p>}
        {!loading && !error && filtered.length === 0 && (
          <div className="flex flex-col items-center gap-2 p-10 text-slate-500"><History className="h-8 w-8" /><p className="text-sm">ยังไม่มีประวัติ</p></div>
        )}
        <ul className="divide-y divide-slate-100">
          {filtered.map((l) => {
            const a = ACTION[l.action]; const Icon = a.icon; const open = openId === l.id; const fields = fieldsOf(l);
            return (
              <li key={l.id}>
                <button type="button" onClick={() => setOpenId(open ? null : l.id)} aria-expanded={open}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50">
                  <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${a.cls}`}><Icon className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      <b>{l.user_email ?? "ระบบ"}</b> {a.label}{TABLE[l.table_name] ?? l.table_name}{" "}
                      {l.record_label && <span className="font-medium">“{l.record_label}”</span>}
                    </p>
                    <p className="text-xs text-slate-500">
                      {fmtDateTime(l.created_at)}
                      {l.action === "UPDATE" && fields.length > 0 && ` · เปลี่ยน: ${fields.map(([k]) => FIELD[k] ?? k).join(", ")}`}
                    </p>
                  </div>
                  {fields.length > 0 && (open ? <ChevronDown className="mt-1 h-4 w-4 text-slate-400" /> : <ChevronRight className="mt-1 h-4 w-4 text-slate-400" />)}
                </button>
                {open && fields.length > 0 && (
                  <div className="px-4 pb-4 sm:pl-[60px]">
                    <table className="w-full overflow-hidden rounded-lg border border-slate-200 text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-3 py-2 text-left">ข้อมูล</th>
                          {l.action === "UPDATE" ? <><th className="px-3 py-2 text-left">ก่อนแก้</th><th className="px-3 py-2 text-left">หลังแก้</th></> : <th className="px-3 py-2 text-left">ค่า</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {fields.map(([k, v]) => (
                          <tr key={k} className="border-t border-slate-100">
                            <td className="px-3 py-2 text-slate-500">{FIELD[k] ?? k}</td>
                            {l.action === "UPDATE" ? (
                              <>
                                <td className="px-3 py-2 text-red-600 line-through">{show((v as any).old, k)}</td>
                                <td className="px-3 py-2 font-medium text-green-700">{show((v as any).new, k)}</td>
                              </>
                            ) : <td className="px-3 py-2">{show(v, k)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}