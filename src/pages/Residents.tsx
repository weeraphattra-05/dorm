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
    setRooms(
      ((r.data as Room[]) ?? []).sort((a, b) => a.room_no.localeCompare(b.room_no, "th", { numeric: true }))
    );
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
    setPayment("full"); setDeposit(""); setSlip(null); setNote("");
    setRestored(false);
    setTimeout(() => { submittedRef.current = false; }, 0);
  };

  const datesOk = Boolean(checkinDate && checkoutDate && checkoutDate > checkinDate);
  const nights = datesOk ? nightsBetween(checkinDate, checkoutDate) : 0;
  const selectedRoom = useMemo(() => rooms.find((x) => x.id === selectedRoomId), [rooms, selectedRoomId]);

  const computeRoomPrice = useCallback(
    (rm: Room | undefined, nightCount: number) => {
      if (!rm || rm.monthly_rent <= 0) return "";
      if (rm.rental_type === "daily" && nightCount > 0) {
        return String(rm.monthly_rent * nightCount);
      }
      return String(rm.monthly_rent);
    },
    []
  );

  const handleSelectRoom = (id: string) => {
    priceTouchedRef.current = false;
    setSelectedRoomId(id);
    const rm = rooms.find((x) => x.id === id);
    setPrice(computeRoomPrice(rm, nights));
  };

  useEffect(() => {
    const q = searchParams.get("room");
    if (q && rooms.length > 0 && price === "" && !priceTouchedRef.current) {
      const rm = rooms.find((x) => x.id === q);
      if (rm && rm.monthly_rent > 0) setPrice(computeRoomPrice(rm, nights));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms]);

  useEffect(() => {
    if (!selectedRoom || priceTouchedRef.current) return;
    if (selectedRoom.rental_type === "daily" && nights > 0 && selectedRoom.monthly_rent > 0) {
      setPrice(String(selectedRoom.monthly_rent * nights));
    }
  }, [selectedRoom, nights]);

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
    if (!phoneValid) return toast.error("กรุณากรอกเบอร์โทรศัพท์ให้ครบ 10 หลัก");

    const rm = rooms.find((x) => x.id === selectedRoomId);
    const guestLabel = fullName.trim() || `ผู้พักห้อง ${rm?.room_no ?? ""}`;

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
      note: note.trim() || null,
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
                onChange={(e) => setCheckoutDate(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </div>
          </div>
        </div>
        {datesOk && (
          <p className="text-sm text-slate-600">
            พัก {nights} คืน
            {selectedRoom?.rental_type === "daily" && selectedRoom.monthly_rent > 0
              ? ` (฿${selectedRoom.monthly_rent.toLocaleString()} × ${nights} คืน = ฿${(selectedRoom.monthly_rent * nights).toLocaleString()})`
              : ""}
          </p>
        )}

        {/* ห้อง */}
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
              required
              autoComplete="tel-national"
              maxLength={10}
              className={field}
              placeholder="08xxxxxxxx (10 หลัก)"
              value={phone}
              onChange={(e) => setPhone(normalizePhone(e.target.value))}
            />
            {phone.length > 0 && !phoneValid && (
              <p className="mt-1 text-xs font-semibold text-rose-600">
                กรอกเบอร์โทรให้ครบ 10 หลัก (ขาดอีก {10 - phone.length} ตัว)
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

        {/* ราคา + การชำระเงิน */}
        <div>
          <label className={label} htmlFor="price">ราคา (บาท)</label>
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