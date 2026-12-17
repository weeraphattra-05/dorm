import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CalendarDays,
  Camera,
  CheckCircle2,
  Copy,
  FileText,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useDorm } from "../lib/dorm";
import { fmtDateTime, todayStr } from "../lib/csv";

interface RoomOpt {
  id: string;
  room_no: string;
  rental_type: "monthly" | "daily";
  bed_type: "single" | "double";
  monthly_rent: number;
}

interface ResidentOpt {
  id: string;
  full_name: string;
  room_id: string | null;
  is_active: boolean;
}

interface BillRow {
  id: string;
  room_id: string | null;
  room_no: string;
  resident_name: string | null;
  billing_type: "daily" | "monthly";
  billing_period: string;
  room_charge: number;
  water_prev: number;
  water_curr: number;
  water_rate: number;
  water_total: number;
  elec_prev: number;
  elec_curr: number;
  elec_rate: number;
  elec_total: number;
  other_fee: number;
  total_amount: number;
  note: string | null;
  recorded_by_email: string | null;
  created_at: string;
}

interface ExtraItem {
  id: string;
  label: string;
  amount: string;
}

const fmtDMY = (iso: string | null | undefined) => {
  if (!iso) return "ว/ด/ป";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
};

const toIsoDate = (val: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  if (/^\d{4}-\d{2}$/.test(val)) return `${val}-01`;
  return todayStr();
};

export default function Billing() {
  const { dorm } = useDorm();
  const [rooms, setRooms] = useState<RoomOpt[]>([]);
  const [, setResidents] = useState<ResidentOpt[]>([]);
  const [bills, setBills] = useState<BillRow[]>([]);
  const [selectedMonth, setSelectedMonth] = useState(todayStr().slice(0, 7));
  const [typeFilter, setTypeFilter] = useState<"all" | "daily" | "monthly">("all");
  const [saving, setSaving] = useState(false);
  const [readingMeter, setReadingMeter] = useState<"elec" | "water" | null>(null);

  const periodDateRef = useRef<HTMLInputElement>(null);
  const elecImgRef = useRef<HTMLInputElement>(null);
  const waterImgRef = useRef<HTMLInputElement>(null);

  // โหมดเอกสารในตัวอย่างบิล (ใบแจ้งค่าเช่า vs ใบเสร็จรับเงิน)
  const [docMode, setDocMode] = useState<"invoice" | "receipt">("invoice");
  // บิลที่เลือกพิมพ์ย้อนหลังจากตารางด้านล่าง
  const [historyPrintBill, setHistoryPrintBill] = useState<BillRow | null>(null);

  // ฟอร์มออกบิล & จดมิเตอร์
  const [roomId, setRoomId] = useState("");
  const [billingType, setBillingType] = useState<"monthly" | "daily">("monthly");
  const [period, setPeriod] = useState(todayStr());
  const [dueDate, setDueDate] = useState("");
  const [residentName, setResidentName] = useState("");
  const [roomCharge, setRoomCharge] = useState("0");

  // รายวัน: กรอกราคาค่าน้ำ-ค่าไฟได้โดยตรง
  const [dailyElecPrice, setDailyElecPrice] = useState("0");
  const [dailyWaterPrice, setDailyWaterPrice] = useState("0");

  // รายเดือน: ค่าไฟ (รองรับทั้งตามมิเตอร์และเหมาจ่าย)
  const [elecMode, setElecMode] = useState<"meter" | "flat">("meter");
  const [elecPrev, setElecPrev] = useState("0");
  const [elecCurr, setElecCurr] = useState("0");
  const [elecRate, setElecRate] = useState("8");
  const [elecFlatFee, setElecFlatFee] = useState("0");

  // รายเดือน: ค่าน้ำ (รองรับทั้งตามมิเตอร์และเหมาจ่าย)
  const [waterMode, setWaterMode] = useState<"meter" | "flat">("meter");
  const [waterPrev, setWaterPrev] = useState("0");
  const [waterCurr, setWaterCurr] = useState("0");
  const [waterRate, setWaterRate] = useState("18");
  const [waterFlatFee, setWaterFlatFee] = useState("100");

  // ค่าใช้จ่ายอื่นๆ
  const [extraItems, setExtraItems] = useState<ExtraItem[]>([]);
  const [note, setNote] = useState("");

  // ช่องทางชำระเงิน (จำไว้ใน localStorage ของเครื่องให้อัตโนมัติ)
  const [bankInfo, setBankInfo] = useState(() => {
    return localStorage.getItem("dorm_bank_info") || "";
  });

  const handleBankInfoChange = (val: string) => {
    setBankInfo(val);
    localStorage.setItem("dorm_bank_info", val);
  };

  const loadData = useCallback(async () => {
    if (!dorm?.id) return;
    const [r, p, b] = await Promise.all([
      supabase
        .from("rooms")
        .select("id, room_no, rental_type, bed_type, monthly_rent")
        .eq("dorm_id", dorm.id),
      supabase
        .from("residents")
        .select("id, full_name, room_id, is_active")
        .eq("dorm_id", dorm.id)
        .eq("is_active", true),
      supabase
        .from("utility_bills")
        .select("*")
        .eq("dorm_id", dorm.id)
        .order("created_at", { ascending: false })
        .limit(2000),
    ]);

    const sortedRooms = ((r.data as RoomOpt[]) ?? []).sort((a, b) => {
      const [frontA = "", backA = ""] = a.room_no.split("/");
      const [frontB = "", backB = ""] = b.room_no.split("/");

      const backCompare = backA.localeCompare(backB, undefined, {
        numeric: true,
        sensitivity: "base",
      });
      if (backCompare !== 0) return backCompare;

      return frontA.localeCompare(frontB, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    });

    setRooms(sortedRooms);
    setResidents((p.data as ResidentOpt[]) ?? []);
    setBills((b.data as BillRow[]) ?? []);
  }, [dorm?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // เลือกห้องแล้วดึงข้อมูลอัตโนมัติ (ไม่กรอกชื่อผู้เช่าอัตโนมัติ)
  const onSelectRoom = (id: string) => {
    setHistoryPrintBill(null);
    setRoomId(id);
    const rm = rooms.find((x) => x.id === id);
    if (!rm) return;
    setBillingType(rm.rental_type);
    setPeriod(todayStr());
    setRoomCharge(String(rm.monthly_rent || 0));

    const lastBill = bills.find((x) => x.room_id === id || x.room_no === rm.room_no);
    if (lastBill) {
      setWaterPrev(String(lastBill.water_curr));
      setWaterCurr(String(lastBill.water_curr));
      setElecPrev(String(lastBill.elec_curr));
      setElecCurr(String(lastBill.elec_curr));
    } else {
      setWaterPrev("0");
      setWaterCurr("0");
      setElecPrev("0");
      setElecCurr("0");
    }
  };

  // ส่งรูปมิเตอร์ให้ AI อ่านตัวเลข
  const handleReadMeterImage = async (file: File | null, target: "elec" | "water") => {
    if (!file) return;
    setReadingMeter(target);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? "").split(",")[1] ?? "");
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const { data, error } = await supabase.functions.invoke("read-meter", {
        body: {
          imageBase64: base64,
          mimeType: file.type,
          meterType: target === "elec" ? "electric" : "water",
        },
      });

      const rawVal = String(data?.reading ?? data?.value ?? "").replace(/[^\d.]/g, "");
      if (error || !rawVal) {
        toast.error("อ่านเลขมิเตอร์จากรูปไม่สำเร็จ กรุณาลองรูปที่ชัดขึ้นหรือกรอกเอง");
        return;
      }

      if (target === "elec") setElecCurr(rawVal);
      else setWaterCurr(rawVal);

      toast.success(`อ่านเลข${target === "elec" ? "มิเตอร์ไฟ" : "มิเตอร์น้ำ"}ได้: ${rawVal}`);
    } catch {
      toast.error("เกิดข้อผิดพลาดระหว่างอ่านรูปมิเตอร์");
    } finally {
      setReadingMeter(null);
    }
  };

  // จัดการรายการค่าใช้จ่ายเพิ่มเติม
  const addExtraItem = () => {
    setHistoryPrintBill(null);
    setExtraItems((prev) => [
      ...prev,
      { id: crypto.randomUUID(), label: "", amount: "" },
    ]);
  };

  const updateExtraItem = (id: string, field: "label" | "amount", value: string) => {
    setHistoryPrintBill(null);
    setExtraItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const removeExtraItem = (id: string) => {
    setHistoryPrintBill(null);
    setExtraItems((prev) => prev.filter((item) => item.id !== id));
  };

  // คำนวณยอดทั้งหมดแบบ Real-time
  const selectedRoom = rooms.find((x) => x.id === roomId);
  const isDaily = billingType === "daily";

  const waterUnits =
    !isDaily && waterMode === "meter"
      ? Math.max(0, Number(waterCurr || 0) - Number(waterPrev || 0))
      : 0;
  const waterTotal = isDaily
    ? Math.max(0, Number(dailyWaterPrice || 0))
    : waterMode === "meter"
      ? waterUnits * Number(waterRate || 0)
      : Number(waterFlatFee || 0);

  const elecUnits =
    !isDaily && elecMode === "meter"
      ? Math.max(0, Number(elecCurr || 0) - Number(elecPrev || 0))
      : 0;
  const elecTotal = isDaily
    ? Math.max(0, Number(dailyElecPrice || 0))
    : elecMode === "meter"
      ? elecUnits * Number(elecRate || 0)
      : Number(elecFlatFee || 0);

  const extraTotal = extraItems.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  const grandTotal =
    Number(roomCharge || 0) + waterTotal + elecTotal + extraTotal;

  // บันทึกบิลลง Supabase
  const handleCreateBill = async (e?: FormEvent, shouldPrint = false) => {
    if (e) e.preventDefault();
    if (!dorm?.id) return;
    if (!selectedRoom) return toast.error("กรุณาเลือกห้องก่อนบันทึก");

    const extraSummary = extraItems
      .filter((x) => x.label.trim() || Number(x.amount) > 0)
      .map((x) => `${x.label || "อื่นๆ"} ฿${Number(x.amount || 0).toLocaleString()}`)
      .join(", ");

    const combinedNote = [
      isDaily ? "บิลรายวัน (กรอกค่าน้ำ-ค่าไฟเป็นราคา)" : "",
      !isDaily && elecMode === "flat" ? "ค่าไฟเหมาจ่าย" : "",
      !isDaily && waterMode === "flat" ? "ค่าน้ำเหมาจ่าย" : "",
      extraSummary ? `เพิ่มเติม: ${extraSummary}` : "",
      dueDate ? `ชำระภายใน: ${dueDate}` : "",
      note.trim(),
    ]
      .filter(Boolean)
      .join(" | ");

    setSaving(true);
    const { error } = await supabase.from("utility_bills").insert({
      dorm_id: dorm.id,
      room_id: selectedRoom.id,
      room_no: selectedRoom.room_no,
      resident_name: residentName.trim() || null,
      billing_type: billingType,
      billing_period: period.trim() || todayStr(),
      room_charge: Number(roomCharge || 0),
      water_prev: !isDaily && waterMode === "meter" ? Number(waterPrev || 0) : 0,
      water_curr: !isDaily && waterMode === "meter" ? Number(waterCurr || 0) : 0,
      water_rate: isDaily ? 0 : waterMode === "meter" ? Number(waterRate || 0) : Number(waterFlatFee || 0),
      water_total: waterTotal,
      elec_prev: !isDaily && elecMode === "meter" ? Number(elecPrev || 0) : 0,
      elec_curr: !isDaily && elecMode === "meter" ? Number(elecCurr || 0) : 0,
      elec_rate: isDaily ? 0 : elecMode === "meter" ? Number(elecRate || 0) : Number(elecFlatFee || 0),
      elec_total: elecTotal,
      other_fee: extraTotal,
      total_amount: grandTotal,
      note: combinedNote || null,
    });
    setSaving(false);

    if (error) return toast.error("ออกบิลไม่สำเร็จ: " + error.message);

    toast.success(
      `บันทึกบิลห้อง ${selectedRoom.room_no} ยอด ฿${grandTotal.toLocaleString()} แล้ว`
    );
    loadData();

    if (shouldPrint) {
      setTimeout(() => window.print(), 150);
    }
  };

  // คัดลอกข้อความสรุปบิลส่งให้ผู้เช่าใน LINE
  const copyBillText = () => {
    const rNo = historyPrintBill ? historyPrintBill.room_no : selectedRoom?.room_no || "-";
    const rName = historyPrintBill ? historyPrintBill.resident_name : residentName;
    const pText = historyPrintBill
      ? fmtDMY(historyPrintBill.billing_period)
      : fmtDMY(period);
    const rChg = historyPrintBill ? historyPrintBill.room_charge : Number(roomCharge || 0);
    const wTot = historyPrintBill ? historyPrintBill.water_total : waterTotal;
    const eTot = historyPrintBill ? historyPrintBill.elec_total : elecTotal;
    const oFee = historyPrintBill ? historyPrintBill.other_fee : extraTotal;
    const tot = historyPrintBill ? historyPrintBill.total_amount : grandTotal;

    const lines = [
      `📄 ${docMode === "invoice" ? "ใบแจ้งค่าเช่า" : "ใบเสร็จรับเงิน"} ห้อง ${rNo}`,
      rName ? `ผู้เช่า: ${rName}` : "",
      `ประจำงวด: ${pText}`,
      `--------------------`,
      `• ค่าห้อง: ฿${Number(rChg).toLocaleString()}`,
      `• ค่าน้ำ: ฿${Number(wTot).toLocaleString()}`,
      `• ค่าไฟ: ฿${Number(eTot).toLocaleString()}`,
      Number(oFee) > 0 ? `• อื่นๆ: ฿${Number(oFee).toLocaleString()}` : "",
      `--------------------`,
      `💰 ยอดรวมสุทธิ: ฿${Number(tot).toLocaleString()} บาท`,
      dueDate && !historyPrintBill ? `📅 กรุณาชำระภายใน: ${dueDate}` : "",
      bankInfo ? `🏦 ช่องทางชำระ: ${bankInfo}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    navigator.clipboard.writeText(lines);
    toast.success("คัดลอกข้อความบิลแล้ว นำไปวางส่งใน LINE ได้เลย");
  };

  // สรุปยอดตามเดือนที่เลือก
  const monthBills = useMemo(() => {
    return bills.filter((b) => {
      const matchMonth = !selectedMonth || b.billing_period.startsWith(selectedMonth);
      const matchType = typeFilter === "all" || b.billing_type === typeFilter;
      return matchMonth && matchType;
    });
  }, [bills, selectedMonth, typeFilter]);

  const totalSales = useMemo(
    () => monthBills.reduce((sum, b) => sum + Number(b.total_amount || 0), 0),
    [monthBills]
  );

  const staffSummary = useMemo(() => {
    const map = new Map<string, { email: string; count: number; total: number }>();
    for (const b of monthBills) {
      const key = b.recorded_by_email || "ไม่ระบุผู้บันทึก";
      const cur = map.get(key) ?? { email: key, count: 0, total: 0 };
      cur.count += 1;
      cur.total += Number(b.total_amount || 0);
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [monthBills]);

  // ข้อมูลที่จะแสดงในกล่องตัวอย่างบิลด้านขวา
  const preview = historyPrintBill
    ? {
        roomNo: historyPrintBill.room_no,
        residentName: historyPrintBill.resident_name || "",
        billingType: historyPrintBill.billing_type,
        period: fmtDMY(historyPrintBill.billing_period),
        roomCharge: Number(historyPrintBill.room_charge || 0),
        waterPrev: historyPrintBill.water_prev,
        waterCurr: historyPrintBill.water_curr,
        waterRate: historyPrintBill.water_rate,
        waterTotal: Number(historyPrintBill.water_total || 0),
        isWaterFlat:
          historyPrintBill.billing_type === "daily" ||
          (historyPrintBill.water_prev === 0 &&
            historyPrintBill.water_curr === 0 &&
            historyPrintBill.water_total > 0),
        elecPrev: historyPrintBill.elec_prev,
        elecCurr: historyPrintBill.elec_curr,
        elecRate: historyPrintBill.elec_rate,
        elecTotal: Number(historyPrintBill.elec_total || 0),
        isElecFlat:
          historyPrintBill.billing_type === "daily" ||
          (historyPrintBill.elec_prev === 0 &&
            historyPrintBill.elec_curr === 0 &&
            historyPrintBill.elec_total > 0),
        extraItems:
          Number(historyPrintBill.other_fee || 0) > 0
            ? [
                {
                  id: "hist",
                  label: "ค่าใช้จ่ายอื่นๆ",
                  amount: String(historyPrintBill.other_fee),
                },
              ]
            : [],
        totalAmount: Number(historyPrintBill.total_amount || 0),
        note: historyPrintBill.note || "",
        dateStr: fmtDateTime(historyPrintBill.created_at),
        staff: historyPrintBill.recorded_by_email || "",
      }
    : {
        roomNo: selectedRoom?.room_no || "—",
        residentName,
        billingType,
        period: fmtDMY(period),
        roomCharge: Number(roomCharge || 0),
        waterPrev: Number(waterPrev || 0),
        waterCurr: Number(waterCurr || 0),
        waterRate: Number(waterRate || 0),
        waterTotal,
        isWaterFlat: isDaily || waterMode === "flat",
        elecPrev: Number(elecPrev || 0),
        elecCurr: Number(elecCurr || 0),
        elecRate: Number(elecRate || 0),
        elecTotal,
        isElecFlat: isDaily || elecMode === "flat",
        extraItems,
        totalAmount: grandTotal,
        note,
        dateStr: fmtDateTime(new Date().toISOString()),
        staff: "",
      };

  return (
    <div className="space-y-10">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900">ออกบิล</h1>
      </div>

      {/* =========================================================
          ส่วนที่ 1: SPLIT SCREEN (ซ้าย: กรอกข้อมูล / ขวา: ตัวอย่างบิลจริง)
         ========================================================= */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* ฝั่งซ้าย: ฟอร์มกรอกข้อมูล (7 คอลัมน์) */}
        <form
          onSubmit={(e) => handleCreateBill(e, false)}
          onChange={() => {
            if (historyPrintBill) setHistoryPrintBill(null);
          }}
          className="space-y-5 lg:col-span-7"
        >
          {/* การ์ด 1: ข้อมูลห้องและผู้เช่า */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">1. ข้อมูลห้องพัก</h2>
              <div className="flex rounded-lg bg-slate-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setBillingType("monthly")}
                  className={`rounded-md px-3 py-1 transition ${
                    billingType === "monthly"
                      ? "bg-white text-indigo-600 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  รายเดือน
                </button>
                <button
                  type="button"
                  onClick={() => setBillingType("daily")}
                  className={`rounded-md px-3 py-1 transition ${
                    billingType === "daily"
                      ? "bg-white text-indigo-600 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  รายวัน
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">เลือกห้อง *</label>
                <select
                  className="input h-11 bg-slate-50 font-semibold"
                  value={roomId}
                  onChange={(e) => onSelectRoom(e.target.value)}
                  required
                >
                  <option value="">— เลือกห้อง —</option>
                  {rooms.map((rm) => (
                    <option key={rm.id} value={rm.id}>
                      ห้อง {rm.room_no} ({rm.rental_type === "daily" ? "รายวัน" : "รายเดือน"})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">ชื่อผู้เช่า</label>
                <input
                  className="input h-11"
                  placeholder="ชื่อ-นามสกุลผู้พัก"
                  value={residentName}
                  onChange={(e) => setResidentName(e.target.value)}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">
                  {billingType === "daily" ? "วันที่เข้าพัก *" : "ประจำเดือน *"}
                </label>
                <div
                  onClick={() => periodDateRef.current?.showPicker?.()}
                  className="relative flex h-11 w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-900 hover:border-slate-300"
                >
                  <span>{fmtDMY(period)}</span>
                  <CalendarDays className="h-5 w-5 text-slate-800" />
                  <input
                    ref={periodDateRef}
                    type="date"
                    aria-label={billingType === "daily" ? "วันที่เข้าพัก" : "ประจำเดือน"}
                    value={toIsoDate(period)}
                    onChange={(e) => e.target.value && setPeriod(e.target.value)}
                    className="sr-only"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">
                  ค่าเช่าห้อง (บาท)
                </label>
                <input
                  type="number"
                  className="input h-11 font-bold text-slate-900"
                  value={roomCharge}
                  onChange={(e) => setRoomCharge(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* การ์ด 2: ค่าไฟฟ้า */}
          <div className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h2 className="text-base font-bold text-amber-950">2. ค่าไฟฟ้า</h2>
                {!isDaily && (
                  <div className="flex rounded-lg bg-amber-100/80 p-0.5 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setElecMode("meter")}
                      className={`rounded-md px-2.5 py-1 transition ${
                        elecMode === "meter"
                          ? "bg-white text-amber-800 shadow-sm"
                          : "text-amber-900/70"
                      }`}
                    >
                      ตามมิเตอร์
                    </button>
                    <button
                      type="button"
                      onClick={() => setElecMode("flat")}
                      className={`rounded-md px-2.5 py-1 transition ${
                        elecMode === "flat"
                          ? "bg-white text-amber-800 shadow-sm"
                          : "text-amber-900/70"
                      }`}
                    >
                      เหมาจ่าย
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!isDaily && elecMode === "meter" && (
                  <>
                    <button
                      type="button"
                      disabled={readingMeter === "elec"}
                      onClick={() => elecImgRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {readingMeter === "elec" ? "AI กำลังอ่าน..." : "ใส่รูปให้ AI อ่าน"}
                    </button>
                    <input
                      ref={elecImgRef}
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        void handleReadMeterImage(e.target.files?.[0] ?? null, "elec");
                        e.target.value = "";
                      }}
                    />
                  </>
                )}
                <span className="rounded-full bg-amber-100 px-3 py-0.5 text-xs font-extrabold text-amber-800">
                  {isDaily
                    ? `฿${elecTotal.toLocaleString()}`
                    : elecMode === "meter"
                      ? `ใช้ไป ${elecUnits} หน่วย = ฿${elecTotal.toLocaleString()}`
                      : `เหมาจ่าย ฿${elecTotal.toLocaleString()}`}
                </span>
              </div>
            </div>

            {isDaily ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  ค่าไฟฟ้า (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  className="input h-11 bg-white font-bold"
                  placeholder="0"
                  value={dailyElecPrice}
                  onChange={(e) => setDailyElecPrice(e.target.value)}
                />
              </div>
            ) : elecMode === "meter" ? (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    เลขครั้งก่อน
                  </label>
                  <input
                    type="number"
                    className="input h-11 bg-white"
                    value={elecPrev}
                    onChange={(e) => setElecPrev(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    เลขครั้งนี้
                  </label>
                  <input
                    type="number"
                    className="input h-11 bg-white font-bold"
                    value={elecCurr}
                    onChange={(e) => setElecCurr(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    หน่วยละ (บาท)
                  </label>
                  <input
                    type="number"
                    className="input h-11 bg-white"
                    value={elecRate}
                    onChange={(e) => setElecRate(e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  ยอดค่าไฟเหมาจ่าย (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  className="input h-11 bg-white font-bold"
                  value={elecFlatFee}
                  onChange={(e) => setElecFlatFee(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* การ์ด 3: ค่าน้ำประปา */}
          <div className="rounded-2xl border border-sky-200/80 bg-sky-50/40 p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h2 className="text-base font-bold text-sky-950">3. ค่าน้ำประปา</h2>
                {!isDaily && (
                  <div className="flex rounded-lg bg-sky-100/80 p-0.5 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setWaterMode("meter")}
                      className={`rounded-md px-2.5 py-1 transition ${
                        waterMode === "meter"
                          ? "bg-white text-sky-700 shadow-sm"
                          : "text-sky-800/70"
                      }`}
                    >
                      ตามมิเตอร์
                    </button>
                    <button
                      type="button"
                      onClick={() => setWaterMode("flat")}
                      className={`rounded-md px-2.5 py-1 transition ${
                        waterMode === "flat"
                          ? "bg-white text-sky-700 shadow-sm"
                          : "text-sky-800/70"
                      }`}
                    >
                      เหมาจ่าย
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!isDaily && waterMode === "meter" && (
                  <>
                    <button
                      type="button"
                      disabled={readingMeter === "water"}
                      onClick={() => waterImgRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {readingMeter === "water" ? "AI กำลังอ่าน..." : "ใส่รูปให้ AI อ่าน"}
                    </button>
                    <input
                      ref={waterImgRef}
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        void handleReadMeterImage(e.target.files?.[0] ?? null, "water");
                        e.target.value = "";
                      }}
                    />
                  </>
                )}
                <span className="rounded-full bg-sky-100 px-3 py-0.5 text-xs font-extrabold text-sky-800">
                  {isDaily
                    ? `฿${waterTotal.toLocaleString()}`
                    : waterMode === "meter"
                      ? `ใช้ไป ${waterUnits} หน่วย = ฿${waterTotal.toLocaleString()}`
                      : `เหมาจ่าย ฿${waterTotal.toLocaleString()}`}
                </span>
              </div>
            </div>

            {isDaily ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  ค่าน้ำประปา (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  className="input h-11 bg-white font-bold"
                  placeholder="0"
                  value={dailyWaterPrice}
                  onChange={(e) => setDailyWaterPrice(e.target.value)}
                />
              </div>
            ) : waterMode === "meter" ? (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    เลขครั้งก่อน
                  </label>
                  <input
                    type="number"
                    className="input h-11 bg-white"
                    value={waterPrev}
                    onChange={(e) => setWaterPrev(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    เลขครั้งนี้
                  </label>
                  <input
                    type="number"
                    className="input h-11 bg-white font-bold"
                    value={waterCurr}
                    onChange={(e) => setWaterCurr(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    หน่วยละ (บาท)
                  </label>
                  <input
                    type="number"
                    className="input h-11 bg-white"
                    value={waterRate}
                    onChange={(e) => setWaterRate(e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  ยอดค่าน้ำเหมาจ่าย (บาท)
                </label>
                <input
                  type="number"
                  className="input h-11 bg-white font-bold"
                  value={waterFlatFee}
                  onChange={(e) => setWaterFlatFee(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* การ์ด 4: ค่าใช้จ่ายอื่นๆ & ช่องทางชำระเงิน */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">4. ค่าใช้จ่ายอื่นๆ & หมายเหตุ</h2>
              <button
                type="button"
                onClick={addExtraItem}
                className="flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-600 hover:bg-indigo-100"
              >
                <Plus className="h-3.5 w-3.5" /> เพิ่มรายการ
              </button>
            </div>

            {extraItems.length > 0 && (
              <div className="space-y-2">
                {extraItems.map((item) => (
                  <div key={item.id} className="flex items-center gap-2">
                    <input
                      className="input h-10 flex-1 text-sm"
                      placeholder="เช่น ค่าอินเทอร์เน็ต, ค่าจอดรถ"
                      value={item.label}
                      onChange={(e) => updateExtraItem(item.id, "label", e.target.value)}
                    />
                    <input
                      type="number"
                      className="input h-10 w-28 text-right text-sm font-semibold"
                      placeholder="จำนวนเงิน"
                      value={item.amount}
                      onChange={(e) => updateExtraItem(item.id, "amount", e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => removeExtraItem(item.id)}
                      className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  ชำระภายในวันที่ (ไม่บังคับ)
                </label>
                <input
                  className="input h-10 text-sm"
                  placeholder="เช่น วันที่ 5 ของเดือน"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  หมายเหตุบนบิล
                </label>
                <input
                  className="input h-10 text-sm"
                  placeholder="ข้อความเพิ่มเติม..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                ช่องทางโอนเงิน / พร้อมเพย์ (จำไว้ให้อัตโนมัติ)
              </label>
              <input
                className="input h-10 text-sm bg-slate-50"
                placeholder="เช่น กสิกรไทย 123-4-56789-0 ชื่อบัญชี หอพัก..."
                value={bankInfo}
                onChange={(e) => handleBankInfoChange(e.target.value)}
              />
            </div>
          </div>

          {/* ปุ่มบันทึกหลัก */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 p-4 text-white shadow-md">
            <div>
              <div className="text-xs text-slate-400">ยอดรวมสุทธิ</div>
              <div className="text-2xl font-extrabold text-emerald-400">
                ฿{grandTotal.toLocaleString()}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-extrabold text-white hover:bg-emerald-600 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? "กำลังบันทึก..." : "บันทึกบิลเข้าสู่ระบบ"}
              </button>
            </div>
          </div>
        </form>

        {/* ฝั่งขวา: LIVE PREVIEW ตัวอย่างบิลจริง (5 คอลัมน์) */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
            <div className="grid w-full grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setDocMode("invoice")}
                className={`rounded-lg py-2 text-sm font-bold transition ${
                  docMode === "invoice"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                ใบแจ้งค่าเช่า
              </button>
              <button
                type="button"
                onClick={() => setDocMode("receipt")}
                className={`rounded-lg py-2 text-sm font-bold transition ${
                  docMode === "receipt"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                ใบเสร็จรับเงิน
              </button>
            </div>
          </div>

          {historyPrintBill && (
            <div className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 border border-amber-200">
              <span>กำลังแสดงบิลย้อนหลังของห้อง {historyPrintBill.room_no}</span>
              <button
                type="button"
                onClick={() => setHistoryPrintBill(null)}
                className="underline hover:text-amber-950"
              >
                กลับไปบิลปัจจุบัน
              </button>
            </div>
          )}

          <div
            id="printable-bill"
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-md text-slate-900"
          >
            <div className="flex items-start justify-between border-b-2 border-slate-800 pb-4">
              <div>
                <div className="text-lg font-extrabold text-slate-900">
                  {(dorm as { name?: string })?.name || "หอพัก / อพาร์ตเมนต์"}
                </div>
                <span
                  className={`mt-1 inline-block rounded px-2 py-0.5 text-xs font-bold ${
                    docMode === "invoice"
                      ? "bg-indigo-50 text-indigo-700"
                      : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {docMode === "invoice" ? "ใบแจ้งค่าเช่า / INVOICE" : "ใบเสร็จรับเงิน / RECEIPT"}
                </span>
              </div>
              <div className="text-right">
                <div className="text-xl font-extrabold text-slate-900">
                  ห้อง {preview.roomNo}
                </div>
                <div className="text-xs font-semibold text-slate-600">
                  งวด: {preview.period} ({preview.billingType === "daily" ? "รายวัน" : "รายเดือน"})
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">{preview.dateStr}</div>
              </div>
            </div>

            <div className="my-3 flex justify-between text-xs text-slate-700">
              <div>
                <span className="text-slate-500">ผู้เช่า: </span>
                <span className="font-bold">{preview.residentName || "—"}</span>
              </div>
              {dueDate && !historyPrintBill && docMode === "invoice" && (
                <div className="text-rose-600 font-semibold">ชำระภายใน: {dueDate}</div>
              )}
            </div>

            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50/70 text-xs font-bold text-slate-600">
                  <th className="py-2 pl-2 text-left">รายการ</th>
                  <th className="py-2 text-right">รายละเอียด</th>
                  <th className="py-2 pr-2 text-right">จำนวนเงิน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2.5 pl-2 font-semibold">ค่าเช่าห้อง</td>
                  <td className="py-2.5 text-right text-xs text-slate-500">
                    {preview.billingType === "daily" ? "รายวัน" : "รายเดือน"}
                  </td>
                  <td className="py-2.5 pr-2 text-right font-bold">
                    {preview.roomCharge.toLocaleString()}
                  </td>
                </tr>

                <tr>
                  <td className="py-2.5 pl-2 font-semibold">ค่าไฟฟ้า</td>
                  <td className="py-2.5 text-right text-xs text-slate-500">
                    {preview.billingType === "daily"
                      ? "รายวัน"
                      : preview.isElecFlat
                        ? "เหมาจ่าย"
                        : `${preview.elecPrev}→${preview.elecCurr} (${Math.max(
                            0,
                            preview.elecCurr - preview.elecPrev
                          )} หน่วย × ฿${preview.elecRate})`}
                  </td>
                  <td className="py-2.5 pr-2 text-right font-bold">
                    {preview.elecTotal.toLocaleString()}
                  </td>
                </tr>

                <tr>
                  <td className="py-2.5 pl-2 font-semibold">ค่าน้ำประปา</td>
                  <td className="py-2.5 text-right text-xs text-slate-500">
                    {preview.billingType === "daily"
                      ? "รายวัน"
                      : preview.isWaterFlat
                        ? "เหมาจ่าย"
                        : `${preview.waterPrev}→${preview.waterCurr} (${Math.max(
                            0,
                            preview.waterCurr - preview.waterPrev
                          )} หน่วย × ฿${preview.waterRate})`}
                  </td>
                  <td className="py-2.5 pr-2 text-right font-bold">
                    {preview.waterTotal.toLocaleString()}
                  </td>
                </tr>

                {preview.extraItems.map(
                  (item) =>
                    (item.label || Number(item.amount) > 0) && (
                      <tr key={item.id}>
                        <td className="py-2.5 pl-2 font-semibold">{item.label || "อื่นๆ"}</td>
                        <td className="py-2.5 text-right text-xs text-slate-500">เพิ่มเติม</td>
                        <td className="py-2.5 pr-2 text-right font-bold">
                          {Number(item.amount || 0).toLocaleString()}
                        </td>
                      </tr>
                    )
                )}
              </tbody>
            </table>

            <div className="mt-3 flex items-center justify-between border-t-2 border-slate-800 pt-3">
              <span className="text-sm font-extrabold text-slate-800">ยอดรวมสุทธิ</span>
              <span className="text-2xl font-extrabold text-indigo-700">
                ฿{preview.totalAmount.toLocaleString()}
              </span>
            </div>

            {bankInfo && (
              <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-700 border border-slate-100">
                <div className="font-bold text-slate-800 mb-0.5">ช่องทางชำระเงิน:</div>
                <div className="whitespace-pre-line">{bankInfo}</div>
              </div>
            )}

            {preview.note && (
              <div className="mt-2 text-xs text-slate-500">
                <span className="font-semibold">หมายเหตุ:</span> {preview.note}
              </div>
            )}

            <div className="mt-6 grid grid-cols-2 gap-6 pt-4 text-center text-xs text-slate-500">
              <div>
                <div className="border-b border-dotted border-slate-400 pb-6" />
                <div className="mt-1.5">ผู้จัดทำบิล</div>
              </div>
              <div>
                <div className="border-b border-dotted border-slate-400 pb-6" />
                <div className="mt-1.5">
                  {docMode === "invoice" ? "ผู้รับใบแจ้งหนี้" : "ผู้รับเงิน / ผู้เช่า"}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 print:hidden">
            <button
              type="button"
              onClick={copyBillText}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              <Copy className="h-4 w-4 text-indigo-600" />
              คัดลอกส่ง LINE
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              <Printer className="h-4 w-4" />
              พิมพ์ / บันทึก PDF
            </button>
          </div>
        </div>
      </div>

      {/* =========================================================
          ส่วนที่ 2: สรุปยอดขายรายเดือน & ประวัติบิลย้อนหลัง
         ========================================================= */}
      <div className="space-y-5 border-t border-slate-200 pt-8 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-extrabold text-slate-900">สรุปยอดและประวัติบิล</h2>
            <p className="text-sm text-slate-500">
              ดูยอดขายรายเดือน แยกตามพนักงาน หรือกดพิมพ์บิลย้อนหลังได้
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              className="input h-10 bg-white text-sm font-semibold"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
            />
            <select
              className="input h-10 bg-white text-sm font-semibold"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as "all" | "daily" | "monthly")}
            >
              <option value="all">ทุกประเภท</option>
              <option value="monthly">รายเดือน</option>
              <option value="daily">รายวัน</option>
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-bold text-slate-500">จำนวนบิลที่ออก</div>
            <div className="mt-1 text-3xl font-extrabold text-slate-900">
              {monthBills.length} <span className="text-sm font-normal text-slate-500">ใบ</span>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:col-span-2">
            <div className="text-xs font-bold text-slate-500">ยอดรวมบิลทั้งหมด</div>
            <div className="mt-1 text-3xl font-extrabold text-emerald-600">
              ฿{totalSales.toLocaleString()}
            </div>
          </div>
        </div>

        {staffSummary.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 text-xs font-bold text-slate-500">ยอดแยกตามผู้บันทึก</div>
            <div className="flex flex-wrap gap-2">
              {staffSummary.map((s) => (
                <span
                  key={s.email}
                  className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  {s.email}: <b>{s.count}</b> บิล (฿{s.total.toLocaleString()})
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="bg-slate-900 text-xs font-bold text-white">
                <th className="px-4 py-3">งวด/วันที่</th>
                <th className="px-4 py-3">ห้อง</th>
                <th className="px-4 py-3">ผู้เช่า</th>
                <th className="px-4 py-3">ประเภท</th>
                <th className="px-4 py-3 text-right">ค่าห้อง</th>
                <th className="px-4 py-3 text-right">ค่าน้ำ</th>
                <th className="px-4 py-3 text-right">ค่าไฟ</th>
                <th className="px-4 py-3 text-right">ยอดรวม</th>
                <th className="px-4 py-3 text-center">ดู/พิมพ์</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthBills.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-400">
                    ไม่มีรายการบิลในช่วงที่เลือก
                  </td>
                </tr>
              ) : (
                monthBills.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">{fmtDMY(b.billing_period)}</td>
                    <td className="px-4 py-3 font-bold">{b.room_no}</td>
                    <td className="px-4 py-3">{b.resident_name || "—"}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-bold ${
                          b.billing_type === "daily"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-indigo-100 text-indigo-800"
                        }`}
                      >
                        {b.billing_type === "daily" ? "รายวัน" : "รายเดือน"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">{Number(b.room_charge).toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">{Number(b.water_total).toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">{Number(b.elec_total).toLocaleString()}</td>
                    <td className="px-4 py-3 text-right font-extrabold text-emerald-700">
                      ฿{Number(b.total_amount).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryPrintBill(b);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                      >
                        <FileText className="h-3.5 w-3.5" /> เปิดบิล
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}