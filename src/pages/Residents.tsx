import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CalendarDays, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useDorm } from "../lib/dorm";
import { todayStr } from "../lib/csv";
import {
  addDays, fmtShort, nightsBetween, overlaps,
  PAYMENT_LABEL, SLIP_MAX_BYTES, SLIP_TYPES, type PaymentStatus,
} from "../lib/booking";
import {
  clearDraft, clearSlipDraft, loadSlipDraft, readDraft, removeDraftText, saveSlipDraft, writeDraft,
} from "../lib/draft";

interface Room {
  id: string;
  room_no: string;
  rental_type: "monthly" | "daily";
  bed_type: "single" | "double";
  monthly_rent: number;
}

interface Stay {
  id: string;
  room_id: string | null;
  full_name: string;
  move_in_date: string | null;
  move_out_date: string | null;
}

type RateMode = "daily" | "monthly" | "yearly";

const field =
  "h-14 w-full rounded-2xl border border-slate-200 bg-white px-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100";
const label = "mb-1.5 block text-base font-bold text-slate-800";

const fmtDMY = (iso: string | null | undefined) => {
  if (!iso) return "ว/ด/ป";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
};

const normalizePhone = (v: string) => v.replace(/\D/g, "").slice(0, 10);

// เรียง 1/1, 2/1, 3/1, 1/2, 2/2, 3/2 (เลขหลัง / ก่อน แล้วตามด้วยเลขหน้า /)
const compareRoomNo = (a: string, b: string) => {
  const [frontA = "", backA = ""] = a.split("/");
  const [frontB = "", backB = ""] = b.split("/");
  const backCmp = backA.localeCompare(backB, undefined, { numeric: true, sensitivity: "base" });
  if (backCmp !== 0) return backCmp;
  return frontA.localeCompare(frontB, undefined, { numeric: true, sensitivity: "base" });
};

const addMonthsIso = (iso: string, months: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const idx = m - 1 + months;
  const ty = y + Math.floor(idx / 12);
  const tm = ((idx % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ty, tm, Math.min(d, maxDay))).toISOString().slice(0, 10);
};

const diffMonthsApprox = (startIso: string, endIso: string) => {
  const [sy, sm, sd] = startIso.split("-").map(Number);
  const [ey, em, ed] = endIso.split("-").map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return 1;
  let months = (ey - sy) * 12 + (em - sm);
  if (ed < sd) months -= 1;
  return Math.max(1, months);
};

export default function Residents() {
  const { dorm } = useDorm();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [stays, setStays] = useState<Stay[]>([]);
  const [busy, setBusy] = useState(false);

  const [draft] = useState(() => readDraft());
  const roomParam = searchParams.get("room");
  const hasContent = (d: { name: string; phone: string; note: string; deposit: string; checkout: string; room: string } | null) =>
    Boolean(d && (d.name || d.phone || d.note || d.deposit || d.checkout || d.room));
  const [restored, setRestored] = useState(() => hasContent(draft));
  const submittedRef = useRef(false);
  const priceTouchedRef = useRef(false);

  const [selectedRoomId, setSelectedRoomId] = useState(roomParam ?? draft?.room ?? "");
  const [fullName, setFullName] = useState(draft?.name ?? "");
  const [phone, setPhone] = useState(() => normalizePhone(draft?.phone ?? ""));
  const [guests, setGuests] = useState(draft?.guests || "1");
  const [checkinDate, setCheckinDate] = useState(searchParams.get("checkin") || draft?.checkin || todayStr());
  const [checkoutDate, setCheckoutDate] = useState(searchParams.get("checkout") || draft?.checkout || "");

  const [rateMode, setRateMode] = useState<RateMode>("monthly");
  const [monthsCount, setMonthsCount] = useState("1");
  const [yearsCount, setYearsCount] = useState("1");

  const [price, setPrice] = useState(roomParam && draft && roomParam !== draft.room ? "" : draft?.price ?? "");
  const [payment, setPayment] = useState<PaymentStatus>(draft?.payment ?? "full");
  const [deposit, setDeposit] = useState(draft?.deposit ?? "");
  const [slip, setSlip] = useState<File | null>(null);
  const [slipPreview, setSlipPreview] = useState<string | null>(null);
  const [slipLoaded, setSlipLoaded] = useState(false);
  const [note, setNote] = useState(draft?.note ?? "");

  const load = useCallback(async () => {
    if (!dorm) return;
    const [r, p] = await Promise.all([
      supabase.from("rooms").select("id, room_no, rental_type, bed_type, monthly_rent").eq("dorm_id", dorm.id),
      supabase
        .from("residents")
        .select("id, room_id, full_name, move_in_date, move_out_date")
        .eq("dorm_id", dorm.id)
        .eq("is_active", true),
    ]);
    setRooms(((r.data as Room[]) ?? []).sort((a, b) => compareRoomNo(a.room_no, b.room_no)));
    setStays((p.data as Stay[]) ?? []);
  }, [dorm]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    let alive = true;
    loadSlipDraft().then((f) => {
      if (!alive) return;
      if (f) { setSlip(f); setRestored(true); }
      setSlipLoaded(true);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (submittedRef.current) return;
    const d = { room: selectedRoomId, name: fullName, phone, guests, checkin: checkinDate, checkout: checkoutDate, price, payment, deposit, note };
    if (hasContent(d)) writeDraft(d);
    else removeDraftText();
  }, [selectedRoomId, fullName, phone, guests, checkinDate, checkoutDate, price, payment, deposit, note]);

  useEffect(() => {
    if (!slipLoaded || submittedRef.current) return;
    if (slip) void saveSlipDraft(slip);
    else void clearSlipDraft();
  }, [slip, slipLoaded]);

  const resetForm = () => {
    submittedRef.current = true;
    priceTouchedRef.current = false;
    clearDraft();
    setSelectedRoomId(""); setFullName(""); setPhone(""); setGuests("1");
    setCheckinDate(todayStr()); setCheckoutDate(""); setPrice("");
    setRateMode("monthly"); setMonthsCount("1"); setYearsCount("1");
    setPayment("full"); setDeposit(""); setSlip(null); setNote("");
    setRestored(false);
    setTimeout(() => { submittedRef.current = false; }, 0);
  };

  const datesOk = Boolean(checkinDate && checkoutDate && checkoutDate > checkinDate);
  const nights = datesOk ? nightsBetween(checkinDate, checkoutDate) : 0;
  const selectedRoom = useMemo(() => rooms.find((x) => x.id === selectedRoomId), [rooms, selectedRoomId]);

  const effectiveMonths = useMemo(() => {
    if (rateMode === "yearly") return Math.max(1, Number(yearsCount) || 1) * 12;
    if (rateMode === "monthly") {
      const manual = Math.max(1, Number(monthsCount) || 1);
      if (datesOk && nights >= 28) return Math.max(manual, diffMonthsApprox(checkinDate, checkoutDate));
      return manual;
    }
    return 0;
  }, [rateMode, yearsCount, monthsCount, datesOk, nights, checkinDate, checkoutDate]);

  const computedPrice = useMemo(() => {
    if (!selectedRoom || selectedRoom.monthly_rent <= 0) return null;
    if (rateMode === "daily") {
      return nights > 0 ? selectedRoom.monthly_rent * nights : selectedRoom.monthly_rent;
    }
    return selectedRoom.monthly_rent * effectiveMonths;
  }, [selectedRoom, rateMode, nights, effectiveMonths]);

  const handleSelectRoom = (id: string) => {
    priceTouchedRef.current = false;
    setSelectedRoomId(id);
    const rm = rooms.find((x) => x.id === id);
    if (!rm) return;
    const nextMode: RateMode = rm.rental_type === "daily" ? "daily" : "monthly";
    setRateMode(nextMode);
    if (rm.monthly_rent > 0) {
      if (nextMode === "daily") {
        setPrice(String(nights > 0 ? rm.monthly_rent * nights : rm.monthly_rent));
      } else {
        setPrice(String(rm.monthly_rent * Math.max(1, Number(monthsCount) || 1)));
      }
    } else {
      setPrice("");
    }
  };

  // อัปเดตราคาอัตโนมัติเฉพาะตอนที่ผู้ใช้ยังไม่แก้ราคาเอง
  useEffect(() => {
    if (priceTouchedRef.current || computedPrice === null) return;
    setPrice(String(computedPrice));
  }, [computedPrice]);

  const applyContractMonths = (months: number) => {
    priceTouchedRef.current = false;
    if (months >= 12 && months % 12 === 0) {
      setRateMode("yearly");
      setYearsCount(String(months / 12));
    } else {
      setRateMode("monthly");
      setMonthsCount(String(months));
    }
    if (checkinDate) {
      setCheckoutDate(addMonthsIso(checkinDate, months));
    }
  };

  useEffect(() => {
    if (!slip || !slip.type.startsWith("image/")) { setSlipPreview(null); return; }
    const url = URL.createObjectURL(slip);
    setSlipPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [slip]);

  const busyRoom = useCallback(
    (roomId: string) =>
      datesOk ? stays.find((s) => s.room_id === roomId && overlaps(s, checkinDate, checkoutDate)) : undefined,
    [datesOk, stays, checkinDate, checkoutDate]
  );
  const conflict = selectedRoomId ? busyRoom(selectedRoomId) : undefined;

  const phoneValid = phone.length === 10;
  const guestsNum = Number(guests);
  const canSubmit =
    !busy &&
    Boolean(selectedRoomId) &&
    datesOk &&
    !conflict &&
    phoneValid &&
    Number.isInteger(guestsNum) &&
    guestsNum >= 1;

  const onCheckin = (v: string) => {
    setCheckinDate(v);
    if (checkoutDate && v && checkoutDate <= v) setCheckoutDate("");
  };

  const onPickSlip = (file: File | null) => {
    if (!file) return setSlip(null);
    if (!SLIP_TYPES[file.type]) {
      toast.error("แนบได้เฉพาะรูปภาพ (JPG/PNG/WebP) หรือ PDF");
      return;
    }
    if (file.size > SLIP_MAX_BYTES) {
      toast.error("ไฟล์ใหญ่เกิน 5 MB");
      return;
    }
    setSlip(file);
  };

  const handleCheckInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!dorm) return;
    if (!checkinDate || !checkoutDate) return toast.error("กรุณาระบุวันที่เข้าและวันที่ออกให้ครบ");
    if (checkoutDate <= checkinDate) return toast.error("วันที่ออกต้องหลังวันที่เข้า");
    if (!selectedRoomId) return toast.error("กรุณาเลือกห้องพัก");
    if (conflict) return toast.error("ห้องนี้ไม่ว่างในช่วงวันที่เลือก");
    if (!phoneValid) return toast.error("กรุณากรอกเบอร์โทรศัพท์ให้ครบพอดี 10 หลัก");

    const rm = rooms.find((x) => x.id === selectedRoomId);
    const guestLabel = fullName.trim() || `ผู้พักห้อง ${rm?.room_no ?? ""}`;
    const modeNote =
      rateMode === "daily"
        ? `คิดราคา: รายวัน (${nights} คืน)`
        : rateMode === "yearly"
          ? `คิดราคา: รายปี (${Math.max(1, Number(yearsCount) || 1)} ปี / ${effectiveMonths} เดือน)`
          : `คิดราคา: รายเดือน (${effectiveMonths} เดือน)`;

    setBusy(true);

    let slipPath: string | null = null;
    if (slip) {
      slipPath = `${dorm.id}/${crypto.randomUUID()}.${SLIP_TYPES[slip.type]}`;
      const up = await supabase.storage.from("slips").upload(slipPath, slip, {
        contentType: slip.type,
        upsert: false,
      });
      if (up.error) {
        setBusy(false);
        return toast.error("อัปโหลดสลิปไม่สำเร็จ: " + up.error.message);
      }
    }

    const { error } = await supabase.from("residents").insert({
      dorm_id: dorm.id,
      full_name: guestLabel,
      phone,
      guests_count: guestsNum,
      room_id: selectedRoomId,
      move_in_date: checkinDate,
      move_out_date: checkoutDate,
      stay_price: price ? Number(price) : 0,
      payment_status: payment,
      deposit_amount: payment === "deposit" && deposit ? Number(deposit) : null,
      slip_path: slipPath,
      note: [modeNote, note.trim()].filter(Boolean).join(" | ") || null,
    });
    setBusy(false);

    if (error) {
      if (slipPath) await supabase.storage.from("slips").remove([slipPath]);
      return toast.error("บันทึกไม่สำเร็จ: " + error.message);
    }

    submittedRef.current = true;
    clearDraft();
    toast.success(`บันทึกห้อง ${rm?.room_no ?? ""} เรียบร้อย (${fmtShort(checkinDate)} → ${fmtShort(checkoutDate)})`);
    navigate(`/rooms?date=${checkinDate}`);
  };

  const balance =
    payment === "deposit" && price && deposit ? Math.max(Number(price) - Number(deposit), 0) : null;

  return (
    <div className="py-2">
      <form
        onSubmit={handleCheckInSubmit}
        className="mx-auto max-w-2xl space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
      >
        <h1 className="text-2xl font-extrabold text-slate-900">ข้อมูลการเข้าพัก</h1>

        {restored && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-800">
            <span>กู้คืนข้อมูลที่กรอกค้างไว้ให้แล้ว</span>
            <button
              type="button"
              onClick={() => { if (confirm("ล้างข้อมูลที่กรอกไว้ทั้งหมด?")) resetForm(); }}
              className="rounded-lg bg-white px-3 py-1.5 text-sky-800 shadow-sm hover:bg-sky-100"
            >
              ล้างฟอร์ม
            </button>
          </div>
        )}

        {/* วันที่ (บังคับ) */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="checkin">
              วันที่เข้า (Check-in) <span className="text-rose-600">*</span>
            </label>
            <div className={`relative flex items-center justify-between ${field}`}>
              <span className={checkinDate ? "text-slate-900" : "text-slate-400"}>
                {checkinDate ? fmtDMY(checkinDate) : "ว/ด/ป"}
              </span>
              <CalendarDays className="h-5 w-5 text-slate-800" />
              <input
                id="checkin"
                type="date"
                required
                value={checkinDate}
                onChange={(e) => onCheckin(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </div>
          </div>

          <div>
            <label className={label} htmlFor="checkout">
              วันที่ออก (Check-out) <span className="text-rose-600">*</span>
            </label>
            <div className={`relative flex items-center justify-between ${field}`}>
              <span className={checkoutDate ? "text-slate-900" : "text-slate-400"}>
                {checkoutDate ? fmtDMY(checkoutDate) : "ว/ด/ป"}
              </span>
              <CalendarDays className="h-5 w-5 text-slate-800" />
              <input
                id="checkout"
                type="date"
                required
                min={checkinDate ? addDays(checkinDate, 1) : undefined}
                value={checkoutDate}
                onChange={(e) => {
                  priceTouchedRef.current = false;
                  setCheckoutDate(e.target.value);
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </div>
          </div>
        </div>

        {/* ปุ่มลัดสัญญารายเดือน / รายปี */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-500">สัญญาเร็ว:</span>
          {[1, 3, 6, 12].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => applyContractMonths(m)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700"
            >
              {m === 12 ? "1 ปี (12 เดือน)" : `${m} เดือน`}
            </button>
          ))}
          {datesOk && <span className="ml-auto text-sm text-slate-600">พัก {nights} คืน</span>}
        </div>

        {/* ห้อง (เรียง 1/1, 2/1, 3/1, 1/2, 2/2, 3/2) */}
        <div>
          <label className={label} htmlFor="room">
            ห้องพัก <span className="text-rose-600">*</span>
          </label>
          <select
            id="room"
            className={`${field} font-semibold`}
            value={selectedRoomId}
            onChange={(e) => handleSelectRoom(e.target.value)}
            required
          >
            <option value="">— เลือกห้อง —</option>
            {rooms.map((r) => {
              const taken = busyRoom(r.id);
              return (
                <option key={r.id} value={r.id} disabled={Boolean(taken) && r.id !== selectedRoomId}>
                  {r.room_no} ({r.rental_type === "daily" ? "รายวัน" : "รายเดือน"} ·{" "}
                  {r.bed_type === "double" ? "เตียงคู่" : "เตียงเดี่ยว"})
                  {taken ? " — ไม่ว่างในช่วงนี้" : ""}
                </option>
              );
            })}
          </select>
          {conflict && (
            <p className="mt-2 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
              ห้องนี้ไม่ว่าง: {conflict.full_name} พัก {fmtShort(conflict.move_in_date)} →{" "}
              {fmtShort(conflict.move_out_date)} กรุณาเลือกห้องอื่นหรือเปลี่ยนวันที่
            </p>
          )}
        </div>

        {/* ผู้เข้าพัก */}
        <div>
          <label className={label} htmlFor="name">ชื่อผู้เข้าพัก</label>
          <input
            id="name"
            type="text"
            className={field}
            placeholder="กรอกชื่อผู้พัก"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <div>
            <label className={label} htmlFor="phone">
              เบอร์โทร <span className="text-rose-600">*</span>
            </label>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              pattern="\d{10}"
              minLength={10}
              maxLength={10}
              required
              autoComplete="tel-national"
              className={field}
              placeholder="08xxxxxxxx (พอดี 10 หลัก)"
              value={phone}
              onChange={(e) => setPhone(normalizePhone(e.target.value))}
            />
            {phone.length > 0 && !phoneValid && (
              <p className="mt-1 text-xs font-semibold text-rose-600">
                ต้องกรอกให้ครบพอดี 10 หลัก (ขาดอีก {10 - phone.length} ตัว)
              </p>
            )}
          </div>
          <div>
            <label className={label} htmlFor="guests">จำนวนคน</label>
            <input
              id="guests"
              type="number"
              min={1}
              max={20}
              step={1}
              className={field}
              value={guests}
              onChange={(e) => setGuests(e.target.value)}
            />
          </div>
        </div>

        {/* โหมดคิดราคา + ราคา (คำนวณอัตโนมัติ แต่แก้เองได้) */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-slate-800">รูปแบบการคิดค่าห้อง</span>
            <div className="flex rounded-xl bg-slate-200/70 p-1 text-xs font-bold">
              {(["daily", "monthly", "yearly"] as RateMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    priceTouchedRef.current = false;
                    setRateMode(m);
                  }}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    rateMode === m ? "bg-white text-blue-700 shadow-sm" : "text-slate-600"
                  }`}
                >
                  {m === "daily" ? "รายวัน" : m === "monthly" ? "รายเดือน" : "รายปี"}
                </button>
              ))}
            </div>
          </div>

          {rateMode === "monthly" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">จำนวนเดือนที่คูณ</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  className={field}
                  value={monthsCount}
                  onChange={(e) => {
                    priceTouchedRef.current = false;
                    setMonthsCount(e.target.value);
                  }}
                />
              </div>
              <div className="flex items-end pb-2 text-xs text-slate-600">
                {selectedRoom
                  ? `ฐานค่าห้อง ฿${selectedRoom.monthly_rent.toLocaleString()} × ${effectiveMonths} เดือน`
                  : "เลือกห้องเพื่อดูฐานค่าห้อง"}
              </div>
            </div>
          )}

          {rateMode === "yearly" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">จำนวนปีที่คูณ</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  className={field}
                  value={yearsCount}
                  onChange={(e) => {
                    priceTouchedRef.current = false;
                    setYearsCount(e.target.value);
                  }}
                />
              </div>
              <div className="flex items-end pb-2 text-xs text-slate-600">
                {selectedRoom
                  ? `ฐานค่าห้อง ฿${selectedRoom.monthly_rent.toLocaleString()} × ${effectiveMonths} เดือน (${Math.max(1, Number(yearsCount) || 1)} ปี)`
                  : "เลือกห้องเพื่อดูฐานค่าห้อง"}
              </div>
            </div>
          )}

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-base font-bold text-slate-800" htmlFor="price">
                ราคา (บาท)
              </label>
              {computedPrice !== null && (
                <button
                  type="button"
                  onClick={() => {
                    priceTouchedRef.current = false;
                    setPrice(String(computedPrice));
                  }}
                  className="text-xs font-bold text-blue-600 hover:underline"
                >
                  คำนวณอัตโนมัติใหม่ (฿{computedPrice.toLocaleString()})
                </button>
              )}
            </div>
            <input
              id="price"
              type="number"
              min={0}
              className={field}
              placeholder="ราคา"
              value={price}
              onChange={(e) => {
                priceTouchedRef.current = true;
                setPrice(e.target.value);
              }}
            />
          </div>
        </div>

        <fieldset>
          <legend className={label}>การชำระเงิน</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(PAYMENT_LABEL) as PaymentStatus[]).map((k) => (
              <label
                key={k}
                className={`flex h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 px-4 text-lg font-bold transition ${
                  payment === k
                    ? k === "full"
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-amber-500 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  className="h-5 w-5 accent-indigo-600"
                  checked={payment === k}
                  onChange={() => setPayment(k)}
                />
                {PAYMENT_LABEL[k]}
              </label>
            ))}
          </div>
          {payment === "deposit" && (
            <div className="mt-3 space-y-1.5">
              <input
                type="number"
                min={0}
                className={field}
                placeholder="ยอดมัดจำที่โอนแล้ว (บาท)"
                aria-label="ยอดมัดจำ"
                value={deposit}
                onChange={(e) => setDeposit(e.target.value)}
              />
              {balance !== null && (
                <p className="text-sm font-semibold text-amber-800">
                  ยอดคงเหลือที่ต้องชำระ: {balance.toLocaleString()} ฿
                </p>
              )}
            </div>
          )}
        </fieldset>

        {/* แนบสลิป */}
        <div>
          <span className={label}>แนบสลิปการโอนเงิน (ไม่บังคับ)</span>
          {!slip ? (
            <label className="flex h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 text-base font-semibold text-slate-600 hover:bg-slate-100">
              <Paperclip className="h-5 w-5" /> เลือกรูปสลิป / PDF (ไม่เกิน 5 MB)
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="sr-only"
                onChange={(e) => {
                  onPickSlip(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </label>
          ) : (
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
              {slipPreview ? (
                <img src={slipPreview} alt="ตัวอย่างสลิป" className="h-20 w-20 rounded-xl object-cover" />
              ) : (
                <span className="flex h-20 w-20 items-center justify-center rounded-xl bg-white text-sm font-bold text-slate-500">
                  PDF
                </span>
              )}
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-700">{slip.name}</span>
              <button
                type="button"
                aria-label="เอาสลิปออก"
                onClick={() => setSlip(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>

        <div>
          <label className={label} htmlFor="note">หมายเหตุ</label>
          <textarea
            id="note"
            rows={3}
            className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
            placeholder="หมายเหตุเพิ่มเติม"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <button
          type="submit"
          disabled={!canSubmit}
          className="h-14 w-full rounded-2xl bg-[#1142aa] text-lg font-bold text-white shadow-sm transition hover:bg-[#0d3385] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "กำลังบันทึก..." : "ยืนยัน Check-in"}
        </button>
      </form>
    </div>
  );
}