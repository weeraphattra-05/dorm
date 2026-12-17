import { useCallback, useEffect, useMemo, useState } from "react";
import { LogIn, LogOut, Download, Trash2, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useDorm } from "../lib/dorm";
import { downloadCsv, fmtDateTime, todayStr } from "../lib/csv";

interface Room { id: string; room_no: string }
interface Resident { id: string; full_name: string; room_id: string | null }
interface Log {
  id: string; person_type: "resident" | "visitor"; person_name: string; room_no: string | null;
  direction: "in" | "out"; note: string | null; occurred_at: string; recorded_by_email: string | null;
}

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export default function Access() {
  const { dorm, isOwner } = useDorm();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [residents, setResidents] = useState<Resident[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [type, setType] = useState<"resident" | "visitor">("resident");
  const [residentId, setResidentId] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [visitRoom, setVisitRoom] = useState("");
  const [note, setNote] = useState("");

  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [dir, setDir] = useState("all");
  const [q, setQ] = useState("");

  const [editing, setEditing] = useState<Log | null>(null);
  const [editTime, setEditTime] = useState("");
  const [editNote, setEditNote] = useState("");

  const roomNo = useCallback((id: string | null) => rooms.find((r) => r.id === id)?.room_no ?? null, [rooms]);

  useEffect(() => {
    if (!dorm) return;
    Promise.all([
      supabase.from("rooms").select("id, room_no").eq("dorm_id", dorm.id).order("room_no"),
      supabase.from("residents").select("id, full_name, room_id").eq("dorm_id", dorm.id).eq("is_active", true).order("full_name"),
    ]).then(([r, p]) => {
      setRooms((r.data as Room[]) ?? []);
      setResidents((p.data as Resident[]) ?? []);
    });
  }, [dorm]);

  const loadLogs = useCallback(async () => {
    if (!dorm) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("access_logs").select("*").eq("dorm_id", dorm.id)
      .gte("occurred_at", new Date(from + "T00:00:00").toISOString())
      .lte("occurred_at", new Date(to + "T23:59:59.999").toISOString())
      .order("occurred_at", { ascending: false }).limit(5000);
    if (error) toast.error("โหลดข้อมูลไม่สำเร็จ: " + error.message);
    setLogs((data as Log[]) ?? []);
    setLoading(false);
  }, [dorm, from, to]);
  useEffect(() => { loadLogs(); }, [loadLogs]);

  const record = async (direction: "in" | "out") => {
    if (!dorm) return;
    let who: Record<string, unknown>;
    if (type === "resident") {
      const r = residents.find((x) => x.id === residentId);
      if (!r) return toast.error("กรุณาเลือกผู้พัก");
      who = { resident_id: r.id, person_name: r.full_name, room_no: roomNo(r.room_id) };
    } else {
      if (!visitorName.trim()) return toast.error("กรุณากรอกชื่อผู้มาเยี่ยม");
      who = { person_name: visitorName.trim(), room_no: visitRoom.trim() || null };
    }
    setSaving(true);
    const { error } = await supabase.from("access_logs").insert({
      dorm_id: dorm.id, person_type: type, direction, note: note.trim() || null, ...who,
    });
    setSaving(false);
    if (error) return toast.error("บันทึกไม่สำเร็จ: " + error.message);
    toast.success(direction === "in" ? "บันทึก “เข้า” แล้ว" : "บันทึก “ออก” แล้ว");
    setResidentId(""); setVisitorName(""); setVisitRoom(""); setNote("");
    loadLogs();
  };

  const saveEdit = async () => {
    if (!editing) return;
    const { error } = await supabase.from("access_logs")
      .update({ occurred_at: new Date(editTime).toISOString(), note: editNote.trim() || null })
      .eq("id", editing.id);
    if (error) return toast.error("แก้ไขไม่สำเร็จ: " + error.message);
    toast.success("แก้ไขแล้ว (บันทึกในประวัติแล้ว)");
    setEditing(null);
    loadLogs();
  };

  const remove = async (l: Log) => {
    if (!confirm(`ลบรายการของ ${l.person_name}?\nการลบจะถูกบันทึกในประวัติการแก้ไข`)) return;
    const { error } = await supabase.from("access_logs").delete().eq("id", l.id);
    if (error) toast.error("ลบไม่สำเร็จ: " + error.message); else loadLogs();
  };

  const filtered = useMemo(() => logs.filter((l) =>
    (dir === "all" || l.direction === dir) &&
    (!q.trim() || `${l.person_name} ${l.room_no ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))
  ), [logs, dir, q]);

  const exportCsv = () => {
    if (!filtered.length) return toast.error("ไม่มีข้อมูลให้ส่งออก");
    downloadCsv(
      `ประวัติเข้า-ออก_${from}_ถึง_${to}.csv`,
      ["วันเวลา", "ชื่อ", "ประเภท", "ห้อง", "เข้า/ออก", "หมายเหตุ", "ผู้บันทึก"],
      filtered.map((l) => [
        fmtDateTime(l.occurred_at), l.person_name,
        l.person_type === "resident" ? "ผู้พัก" : "ผู้มาเยี่ยม", l.room_no ?? "",
        l.direction === "in" ? "เข้า" : "ออก", l.note ?? "", l.recorded_by_email ?? "",
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">บันทึกคนเข้า-ออก</h1>
        <p className="text-sm text-slate-500">ระบบบันทึกชื่อผู้บันทึกให้อัตโนมัติ และเก็บประวัติทุกครั้งที่แก้ไข</p>
      </div>

      <div className="card space-y-3 p-4">
        <div className="flex gap-2">
          {(["resident", "visitor"] as const).map((t) => (
            <button key={t} type="button" onClick={() => setType(t)}
              className={type === t ? "btn" : "btn-outline"}>
              {t === "resident" ? "ผู้พัก" : "ผู้มาเยี่ยม"}
            </button>
          ))}
        </div>
        {type === "resident" ? (
          <select className="input" value={residentId} onChange={(e) => setResidentId(e.target.value)} aria-label="เลือกผู้พัก">
            <option value="">— เลือกผู้พัก —</option>
            {residents.map((r) => (
              <option key={r.id} value={r.id}>{r.full_name}{roomNo(r.room_id) ? ` (ห้อง ${roomNo(r.room_id)})` : ""}</option>
            ))}
          </select>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="input" placeholder="ชื่อผู้มาเยี่ยม" value={visitorName} onChange={(e) => setVisitorName(e.target.value)} />
            <input className="input" placeholder="ไปห้อง" value={visitRoom} onChange={(e) => setVisitRoom(e.target.value)} />
          </div>
        )}
        <input className="input" placeholder="หมายเหตุ (ถ้ามี) เช่น ทะเบียนรถ" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <button disabled={saving} onClick={() => record("in")}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-green-600 font-medium text-white hover:bg-green-700 disabled:opacity-50">
            <LogIn className="h-5 w-5" /> เข้า
          </button>
          <button disabled={saving} onClick={() => record("out")}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-orange-500 font-medium text-white hover:bg-orange-600 disabled:opacity-50">
            <LogOut className="h-5 w-5" /> ออก
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-slate-500">จากวันที่
          <input type="date" className="input mt-1 h-9" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-xs text-slate-500">ถึงวันที่
          <input type="date" className="input mt-1 h-9" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <select className="input h-9 w-auto" value={dir} onChange={(e) => setDir(e.target.value)} aria-label="กรองเข้า/ออก">
          <option value="all">เข้า+ออก</option><option value="in">เฉพาะเข้า</option><option value="out">เฉพาะออก</option>
        </select>
        <input className="input h-9 w-44" placeholder="ค้นหาชื่อ/ห้อง" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-outline ml-auto" onClick={exportCsv}>
          <Download className="h-4 w-4" /> ส่งออก CSV ({filtered.length})
        </button>
      </div>

      <div className="card overflow-hidden">
        {loading && <p className="p-8 text-center text-sm text-slate-500">กำลังโหลด...</p>}
        {!loading && filtered.length === 0 && <p className="p-8 text-center text-sm text-slate-500">ไม่มีรายการในช่วงที่เลือก</p>}
        <ul className="divide-y divide-slate-100">
          {filtered.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-4 py-3">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${l.direction === "in" ? "bg-green-100 text-green-700" : "bg-orange-100 text-orange-700"}`}>
                {l.direction === "in" ? <LogIn className="h-4 w-4" /> : <LogOut className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  <span className="font-semibold">{l.person_name}</span>
                  {l.room_no && <span className="text-slate-500"> · ห้อง {l.room_no}</span>}
                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs">{l.person_type === "resident" ? "ผู้พัก" : "ผู้มาเยี่ยม"}</span>
                </p>
                <p className="text-xs text-slate-500">
                  {fmtDateTime(l.occurred_at)} · บันทึกโดย {l.recorded_by_email ?? "—"}{l.note && ` · ${l.note}`}
                </p>
              </div>
              <button className="btn-outline px-2" aria-label="แก้ไข"
                onClick={() => { setEditing(l); setEditTime(toLocalInput(l.occurred_at)); setEditNote(l.note ?? ""); }}>
                <Pencil className="h-4 w-4" />
              </button>
              {isOwner && (
                <button className="btn-outline px-2" aria-label="ลบ" onClick={() => remove(l)}>
                  <Trash2 className="h-4 w-4 text-red-600" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {editing && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4" onClick={() => setEditing(null)}>
          <div className="card w-full max-w-sm space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">แก้ไข: {editing.person_name}</h2>
              <button aria-label="ปิด" onClick={() => setEditing(null)}><X className="h-5 w-5" /></button>
            </div>
            <label className="block text-sm">วันเวลา
              <input type="datetime-local" className="input mt-1" value={editTime} onChange={(e) => setEditTime(e.target.value)} />
            </label>
            <label className="block text-sm">หมายเหตุ
              <input className="input mt-1" value={editNote} onChange={(e) => setEditNote(e.target.value)} />
            </label>
            <p className="text-xs text-slate-500">ค่าเดิมและชื่อคนแก้จะถูกเก็บในหน้า “ประวัติแก้ไข”</p>
            <button className="btn w-full" onClick={saveEdit}>บันทึกการแก้ไข</button>
          </div>
        </div>
      )}
    </div>
  );
}
