import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X, Download, Pencil, CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useDorm } from "../lib/dorm";
import { todayStr } from "../lib/csv";
import { nightsBetween, PAYMENT_LABEL, type PaymentStatus } from "../lib/booking";

interface Room {
  id: string;
  room_no: string;
}

interface ResidentHistoryRow {
  id: string;
  full_name: string;
  phone: string | null;
  room_id: string | null;
  is_active: boolean;
  move_in_date: string | null;
  move_out_date: string | null;
  stay_price: number | null;
  guests_count: number | null;
  payment_status: PaymentStatus | null;
  deposit_amount: number | null;
  slip_path: string | null;
  note: string | null;
  created_at: string;
}

type Status = "upcoming" | "staying" | "checked_out" | "cancelled";
type StatusFilter = "all" | Status;

const STATUS_UI: Record<Status, { label: string; icon: string; cls: string }> = {
  upcoming: { label: "จองล่วงหน้า", icon: "🟡", cls: "text-amber-700" },
  staying: { label: "เข้าพัก", icon: "🔴", cls: "text-rose-700" },
  checked_out: { label: "ออกจากห้อง", icon: "✅", cls: "text-emerald-700" },
  cancelled: { label: "ยกเลิกการจอง", icon: "⚪", cls: "text-slate-500" },
};

const money = (n: number | null | undefined) => `${Number(n ?? 0).toLocaleString()} ฿`;

const fmtDMY = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
};

const fmtMY = (ym: string) => {
  if (!ym) return "ทุกเดือน";
  const [y, m] = ym.split("-");
  if (!y || !m) return ym;
  return `${m}/${y}`;
};

const escapeHtml = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export default function GuestHistory() {
  const { dorm, isOwner } = useDorm();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [rows, setRows] = useState<ResidentHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedMonth, setSelectedMonth] = useState(todayStr().slice(0, 7));
  const [selected, setSelected] = useState<ResidentHistoryRow | null>(null);
  const [slipUrl, setSlipUrl] = useState<string | null>(null);
  const monthInputRef = useRef<HTMLInputElement>(null);
  const today = todayStr();

  // state สำหรับโหมดแก้ไข
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ef, setEf] = useState({
    full_name: "",
    phone: "",
    guests_count: "1",
    move_in_date: "",
    move_out_date: "",
    stay_price: "",
    note: "",
  });

  const load = useCallback(async () => {
    if (!dorm) return;
    setLoading(true);
    const [r, p] = await Promise.all([
      supabase.from("rooms").select("id, room_no").eq("dorm_id", dorm.id),
      supabase.from("residents").select("*").eq("dorm_id", dorm.id).order("created_at", { ascending: false }),
    ]);
    setRooms((r.data as Room[]) ?? []);
    setRows((p.data as ResidentHistoryRow[]) ?? []);
    setLoading(false);
  }, [dorm]);

  useEffect(() => {
    load();
  }, [load]);

  const roomNo = useCallback(
    (id: string | null) => rooms.find((r) => r.id === id)?.room_no ?? "—",
    [rooms]
  );

  const statusOf = useCallback(
    (r: ResidentHistoryRow): Status => {
      if (!r.is_active) {
        const zeroNight = r.move_in_date && r.move_out_date && r.move_out_date <= r.move_in_date;
        return zeroNight ? "cancelled" : "checked_out";
      }
      if (r.move_out_date && r.move_out_date <= today) return "checked_out";
      if (r.move_in_date && r.move_in_date > today) return "upcoming";
      return "staying";
    },
    [today]
  );

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (selectedMonth) {
        const inMonth =
          (r.move_in_date && r.move_in_date.startsWith(selectedMonth)) ||
          (r.move_out_date && r.move_out_date.startsWith(selectedMonth));
        if (!inMonth) return false;
      }
      if (statusFilter !== "all" && statusOf(r) !== statusFilter) return false;
      if (search.trim()) {
        const keyword = search.trim().toLowerCase();
        const text = `${r.full_name} ${r.phone ?? ""} ${roomNo(r.room_id)} ${r.note ?? ""}`.toLowerCase();
        if (!text.includes(keyword)) return false;
      }
      return true;
    });
  }, [rows, selectedMonth, statusFilter, search, statusOf, roomNo]);

  const closeDetail = () => {
    setSelected(null);
    setSlipUrl(null);
    setEditing(false);
  };

  const startEdit = (r: ResidentHistoryRow) => {
    setEf({
      full_name: r.full_name,
      phone: r.phone ?? "",
      guests_count: String(r.guests_count ?? 1),
      move_in_date: r.move_in_date ?? "",
      move_out_date: r.move_out_date ?? "",
      stay_price: r.stay_price != null ? String(r.stay_price) : "",
      note: r.note ?? "",
    });
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!selected) return;
    if (!ef.full_name.trim()) return toast.error("กรุณากรอกชื่อผู้เข้าพัก");
    if (!ef.move_in_date) return toast.error("กรุณาระบุวันที่เข้า");
    if (ef.move_out_date && ef.move_out_date <= ef.move_in_date) {
      return toast.error("วันที่ออกต้องหลังวันที่เข้า");
    }
    const guestsNum = Number(ef.guests_count);
    if (!Number.isInteger(guestsNum) || guestsNum < 1) {
      return toast.error("จำนวนคนต้องเป็นตัวเลขตั้งแต่ 1 ขึ้นไป");
    }

    const patch = {
      full_name: ef.full_name.trim(),
      phone: ef.phone.trim() || null,
      guests_count: guestsNum,
      move_in_date: ef.move_in_date,
      move_out_date: ef.move_out_date || null,
      stay_price: ef.stay_price !== "" ? Number(ef.stay_price) : 0,
      note: ef.note.trim() || null,
    };

    setSaving(true);
    const { error } = await supabase.from("residents").update(patch).eq("id", selected.id);
    setSaving(false);

    if (error) return toast.error("บันทึกการแก้ไขไม่สำเร็จ: " + error.message);
    toast.success("แก้ไขข้อมูลเรียบร้อยแล้ว");
    setSelected({ ...selected, ...patch });
    setEditing(false);
    load();
  };

  const handleCheckOutNow = async (r: ResidentHistoryRow) => {
    if (!confirm(`ยืนยันให้ "${r.full_name}" ออกจากห้อง ${roomNo(r.room_id)} วันนี้?`)) return;
    const { error } = await supabase
      .from("residents")
      .update({ is_active: false, move_out_date: todayStr() })
      .eq("id", r.id);
    if (error) return toast.error("ทำรายการไม่สำเร็จ: " + error.message);
    toast.success("อัปเดตสถานะออกจากห้องแล้ว");
    closeDetail();
    load();
  };

  const handleCancelBooking = async (r: ResidentHistoryRow) => {
    if (!confirm(`ยกเลิกการจองของ "${r.full_name}" (ห้อง ${roomNo(r.room_id)})?\nห้องจะว่างในช่วงวันที่นั้น`)) return;
    const { error } = await supabase
      .from("residents")
      .update({ is_active: false, move_out_date: r.move_in_date })
      .eq("id", r.id);
    if (error) return toast.error("ยกเลิกไม่สำเร็จ: " + error.message);
    toast.success("ยกเลิกการจองแล้ว");
    closeDetail();
    load();
  };

  const handleMarkPaid = async (r: ResidentHistoryRow) => {
    if (!confirm(`บันทึกว่า "${r.full_name}" ชำระเงินครบเต็มจำนวนแล้ว?`)) return;
    const { error } = await supabase.from("residents").update({ payment_status: "full" }).eq("id", r.id);
    if (error) return toast.error("บันทึกไม่สำเร็จ: " + error.message);
    toast.success("บันทึกว่าชำระครบแล้ว");
    setSelected({ ...r, payment_status: "full" });
    load();
  };

  const handleDelete = async (r: ResidentHistoryRow) => {
    if (!confirm(`ลบประวัติของ "${r.full_name}" (ห้อง ${roomNo(r.room_id)})?`)) return;
    const { error } = await supabase.from("residents").delete().eq("id", r.id);
    if (error) return toast.error("ลบไม่สำเร็จ: " + error.message);
    toast.success("ลบรายการแล้ว");
    if (selected?.id === r.id) closeDetail();
    load();
  };

  const viewSlip = async (path: string) => {
    const { data, error } = await supabase.storage.from("slips").createSignedUrl(path, 120);
    if (error || !data) return toast.error("เปิดสลีปไม่สำเร็จ: " + (error?.message ?? ""));
    setSlipUrl(data.signedUrl);
  };

  const exportPdf = () => {
    if (!filtered.length) return toast.error("ไม่มีข้อมูลให้ส่งออกในเดือนที่เลือก");

    const win = window.open("", "_blank", "width=1024,height=768");
    if (!win) {
      toast.error("เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาต Pop-up แล้วลองใหม่");
      return;
    }

    const monthTitle = selectedMonth ? `ประจำเดือน ${fmtMY(selectedMonth)}` : "ทั้งหมด";
    const totalPrice = filtered.reduce((s, r) => s + Number(r.stay_price ?? 0), 0);
    const rowsHtml = filtered
      .map(
        (r, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td><b>${escapeHtml(r.full_name)}</b></td>
            <td>${escapeHtml(r.phone ?? "—")}</td>
            <td>${escapeHtml(roomNo(r.room_id))}</td>
            <td style="text-align:center">${escapeHtml(r.guests_count ?? 1)}</td>
            <td>${escapeHtml(fmtDMY(r.move_in_date))}</td>
            <td>${escapeHtml(fmtDMY(r.move_out_date))}</td>
            <td style="text-align:right">${escapeHtml(Number(r.stay_price ?? 0).toLocaleString())}</td>
            <td>${escapeHtml(r.payment_status ? PAYMENT_LABEL[r.payment_status] : "—")}</td>
            <td>${escapeHtml(STATUS_UI[statusOf(r)].label)}</td>
            <td>${escapeHtml(r.note ?? "—")}</td>
          </tr>
        `
      )
      .join("");

    win.document.write(`<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>ประวัติผู้เข้าพัก (${escapeHtml(monthTitle)})</title>
  <style>
    body { font-family: "Sarabun", "Noto Sans Thai", Arial, sans-serif; margin: 24px; color: #0f172a; }
    h1 { margin: 0 0 4px; font-size: 22px; }
    p { margin: 0 0 16px; font-size: 13px; color: #475569; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #1e293b; color: #fff; }
    tr:nth-child(even) { background: #f8fafc; }
    .summary { margin-top: 12px; font-size: 13px; font-weight: bold; text-align: right; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <h1>ประวัติผู้เข้าพัก (${escapeHtml(monthTitle)})</h1>
  <p>พิมพ์เมื่อวันที่ ${escapeHtml(fmtDMY(today))} · จำนวน ${filtered.length} รายการ</p>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>ชื่อผู้เข้าพัก</th>
        <th>เบอร์โทร</th>
        <th>ห้อง</th>
        <th>คน</th>
        <th>Check-in</th>
        <th>Check-out</th>
        <th>ราคา (บาท)</th>
        <th>ชำระเงิน</th>
        <th>สถานะ</th>
        <th>หมายเหตุ</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="summary">ยอดรวมราคา: ${totalPrice.toLocaleString()} บาท</div>
</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => {
      win.print();
    }, 250);
  };

  const payBadge = (r: ResidentHistoryRow) =>
    r.payment_status === "deposit" ? (
      <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-sm font-bold text-amber-800">มัดจำ</span>
    ) : (
      <span className="rounded-lg bg-emerald-100 px-2.5 py-1 text-sm font-bold text-emerald-800">เต็มจำนวน</span>
    );

  const editNights =
    ef.move_in_date && ef.move_out_date && ef.move_out_date > ef.move_in_date
      ? nightsBetween(ef.move_in_date, ef.move_out_date)
      : 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900">ประวัติผู้เข้าพัก</h1>
        <p className="mt-1 text-base text-slate-600">รายการลูกค้าและการจองทั้งหมด</p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div
          onClick={() => monthInputRef.current?.showPicker?.()}
          className="relative flex h-11 w-40 cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 hover:border-slate-300"
        >
          <span>{fmtMY(selectedMonth)}</span>
          <CalendarDays className="h-4 w-4 text-slate-800" />
          <input
            ref={monthInputRef}
            type="month"
            aria-label="เลือกเดือน"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="sr-only"
          />
        </div>
        {selectedMonth && (
          <button
            type="button"
            onClick={() => setSelectedMonth("")}
            className="btn-outline h-11 bg-white px-3 text-xs font-bold text-slate-600"
          >
            ทุกเดือน
          </button>
        )}
        <input
          className="input h-11 w-64 bg-white text-base"
          placeholder="ค้นหาชื่อ / เบอร์โทร / เลขห้อง"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="input h-11 w-auto bg-white text-base font-medium"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          aria-label="กรองสถานะ"
        >
          <option value="all">ทุกสถานะ ({rows.length})</option>
          <option value="staying">🔴 เข้าพักอยู่</option>
          <option value="upcoming">🟡 จองล่วงหน้า</option>
          <option value="checked_out">✅ ออกจากห้องแล้ว</option>
          <option value="cancelled">⚪ ยกเลิกการจอง</option>
        </select>
        <button
          type="button"
          onClick={exportPdf}
          className="btn-outline ml-auto h-11 bg-white text-sm font-bold"
        >
          <Download className="h-4 w-4" /> ส่งออก PDF 
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
        <table className="w-full min-w-[900px] border-collapse text-left">
          <thead>
            <tr className="bg-[#162133] text-base font-bold text-white">
              <th className="px-5 py-4">ชื่อผู้เข้าพัก</th>
              <th className="px-4 py-4">ห้อง</th>
              <th className="px-4 py-4">Check-in</th>
              <th className="px-4 py-4">Check-out</th>
              <th className="px-4 py-4">ราคา</th>
              <th className="px-4 py-4">ชำระเงิน</th>
              <th className="px-4 py-4">สถานะ</th>
              <th className="px-5 py-4">รายละเอียด</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-base text-slate-800">
            {loading && (
              <tr>
                <td colSpan={8} className="p-8 text-center text-slate-500">กำลังโหลดข้อมูล...</td>
              </tr>
            )}
            {!loading && filtered.length === 0 && (
              <tr>
                <td colSpan={8} className="p-8 text-center text-slate-500">ไม่มีประวัติผู้เข้าพักในเดือนที่เลือก</td>
              </tr>
            )}
            {!loading &&
              filtered.map((r) => {
                const st = STATUS_UI[statusOf(r)];
                return (
                  <tr key={r.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-4 font-semibold text-slate-900">
                      {r.full_name}
                      {r.phone && <div className="text-sm font-normal text-slate-500">{r.phone}</div>}
                    </td>
                    <td className="px-4 py-4">{roomNo(r.room_id)}</td>
                    <td className="px-4 py-4">{fmtDMY(r.move_in_date)}</td>
                    <td className="px-4 py-4">{fmtDMY(r.move_out_date)}</td>
                    <td className="px-4 py-4 font-medium">{money(r.stay_price)}</td>
                    <td className="px-4 py-4">{payBadge(r)}</td>
                    <td className={`px-4 py-4 font-medium ${st.cls}`}>
                      <span className="inline-flex items-center gap-1.5">
                        <span>{st.icon}</span> {st.label}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(false);
                            setSelected(r);
                          }}
                          className="rounded-xl bg-[#1859d1] px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#1347aa]"
                        >
                          ดูรายละเอียด
                        </button>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => handleDelete(r)}
                            className="rounded-xl bg-[#ef4444] px-3.5 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#dc2626]"
                          >
                            ลบ
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/50 p-4" onClick={closeDetail}>
          <div
            className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-xl font-extrabold text-slate-900">
                {editing ? "แก้ไขข้อมูล" : "รายละเอียด"} · ห้อง {roomNo(selected.room_id)}
              </h3>
              <button type="button" aria-label="ปิด" onClick={closeDetail} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-6 w-6" />
              </button>
            </div>

            {editing ? (
              <div className="space-y-3 text-base">
                <div>
                  <label className="mb-1 block text-sm font-bold text-slate-700">ชื่อผู้เข้าพัก</label>
                  <input
                    className="input h-11 w-full bg-white text-base"
                    value={ef.full_name}
                    onChange={(e) => setEf({ ...ef, full_name: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-[1fr_110px] gap-3">
                  <div>
                    <label className="mb-1 block text-sm font-bold text-slate-700">เบอร์โทร</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      className="input h-11 w-full bg-white text-base"
                      placeholder="08xxxxxxxx"
                      value={ef.phone}
                      onChange={(e) =>
                        setEf({ ...ef, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })
                      }
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-bold text-slate-700">จำนวนคน</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      className="input h-11 w-full bg-white text-base"
                      value={ef.guests_count}
                      onChange={(e) => setEf({ ...ef, guests_count: e.target.value })}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-sm font-bold text-slate-700">Check-in</label>
                    <div className="relative flex h-11 w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-base">
                      <span>{ef.move_in_date ? fmtDMY(ef.move_in_date) : "ว/ด/ป"}</span>
                      <CalendarDays className="h-4 w-4 text-slate-700" />
                      <input
                        type="date"
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                        value={ef.move_in_date}
                        onChange={(e) => setEf({ ...ef, move_in_date: e.target.value })}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-bold text-slate-700">Check-out</label>
                    <div className="relative flex h-11 w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-base">
                      <span>{ef.move_out_date ? fmtDMY(ef.move_out_date) : "ว/ด/ป"}</span>
                      <CalendarDays className="h-4 w-4 text-slate-700" />
                      <input
                        type="date"
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                        value={ef.move_out_date}
                        onChange={(e) => setEf({ ...ef, move_out_date: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
                {editNights > 0 && (
                  <p className="text-sm font-semibold text-indigo-700">รวมพัก {editNights} คืน</p>
                )}
                <div>
                  <label className="mb-1 block text-sm font-bold text-slate-700">ราคา (บาท)</label>
                  <input
                    type="number"
                    min={0}
                    className="input h-11 w-full bg-white text-base"
                    value={ef.stay_price}
                    onChange={(e) => setEf({ ...ef, stay_price: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-bold text-slate-700">หมายเหตุ</label>
                  <textarea
                    rows={2}
                    className="input w-full bg-white py-2 text-base"
                    value={ef.note}
                    onChange={(e) => setEf({ ...ef, note: e.target.value })}
                  />
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={saveEdit}
                    className="h-12 flex-1 rounded-xl bg-indigo-600 text-base font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {saving ? "กำลังบันทึก..." : "บันทึกการแก้ไข"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="h-12 rounded-xl border border-slate-300 bg-white px-5 text-base font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ยกเลิก
                  </button>
                </div>
              </div>
            ) : (
              <>
                <dl className="space-y-2.5 text-base">
                  {[
                    ["ชื่อผู้เข้าพัก", <b key="n">{selected.full_name}</b>],
                    ["เบอร์โทร", selected.phone || "—"],
                    ["จำนวนคน", `${selected.guests_count ?? 1} คน`],
                    ["Check-in", fmtDMY(selected.move_in_date)],
                    ["Check-out", fmtDMY(selected.move_out_date)],
                    ["ราคา", <b key="p" className="text-emerald-700">{money(selected.stay_price)}</b>],
                    ["การชำระเงิน", payBadge(selected)],
                    ...(selected.payment_status === "deposit"
                      ? ([
                          ["ยอดมัดจำ", money(selected.deposit_amount)],
                          [
                            "คงเหลือ",
                            <b key="b" className="text-amber-700">
                              {money(Math.max(Number(selected.stay_price ?? 0) - Number(selected.deposit_amount ?? 0), 0))}
                            </b>,
                          ],
                        ] as [string, React.ReactNode][])
                      : []),
                    ["สถานะ", <b key="s">{STATUS_UI[statusOf(selected)].icon} {STATUS_UI[statusOf(selected)].label}</b>],
                    ["หมายเหตุ", selected.note || "—"],
                  ].map(([k, v]) => (
                    <div key={String(k)} className="flex gap-2">
                      <dt className="w-28 shrink-0 text-slate-500">{k}</dt>
                      <dd className="min-w-0 flex-1">{v}</dd>
                    </div>
                  ))}
                </dl>

                {selected.slip_path ? (
                  <div className="space-y-2">
                    {!slipUrl ? (
                      <button
                        type="button"
                        onClick={() => viewSlip(selected.slip_path!)}
                        className="w-full rounded-xl border border-slate-300 py-3 text-base font-bold text-slate-700 hover:bg-slate-50"
                      >
                        ดูสลีปที่แนบ
                      </button>
                    ) : selected.slip_path.endsWith(".pdf") ? (
                      <a href={slipUrl} target="_blank" rel="noopener noreferrer" className="block w-full rounded-xl border border-slate-300 py-3 text-center text-base font-bold text-indigo-700 hover:bg-slate-50">
                        เปิดไฟล์ PDF สลีป
                      </a>
                    ) : (
                      <img src={slipUrl} alt="สลีปการโอนเงิน" className="max-h-96 w-full rounded-xl border border-slate-200 object-contain" />
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-slate-400">ไม่ได้แนบสลีป</p>
                )}

                <button
                  type="button"
                  onClick={() => startEdit(selected)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-base font-bold text-white hover:bg-indigo-700"
                >
                  <Pencil className="h-4 w-4" /> แก้ไขข้อมูลการเข้าพัก
                </button>

                {selected.is_active && selected.payment_status === "deposit" && (
                  <button
                    type="button"
                    onClick={() => handleMarkPaid(selected)}
                    className="w-full rounded-xl bg-emerald-600 py-3 text-base font-bold text-white hover:bg-emerald-700"
                  >
                    บันทึกว่าชำระครบเต็มจำนวนแล้ว
                  </button>
                )}
                {statusOf(selected) === "staying" && (
                  <button
                    type="button"
                    onClick={() => handleCheckOutNow(selected)}
                    className="w-full rounded-xl bg-slate-800 py-3 text-base font-bold text-white hover:bg-slate-900"
                  >
                    แจ้งออกจากห้องวันนี้
                  </button>
                )}
                {statusOf(selected) === "upcoming" && (
                  <button
                    type="button"
                    onClick={() => handleCancelBooking(selected)}
                    className="w-full rounded-xl bg-rose-600 py-3 text-base font-bold text-white hover:bg-rose-700"
                  >
                    ยกเลิกการจอง
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}