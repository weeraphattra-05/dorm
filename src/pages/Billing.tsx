import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Camera,
  CheckCircle2,
  Copy,
  FileText,
  Lock,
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
  if (/^\d{4}-\d{2}$/.test(iso)) {
    const [y, m] = iso.split("-");
    return `${m}/${y}`;
  }
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
};

export default function Billing() {
  const { dorm } = useDorm();
  const [rooms, setRooms] = useState<RoomOpt[]>([]);
  const [residents, setResidents] = useState<ResidentOpt[]>([]);
  const [bills, setBills] = useState<BillRow[]>([]);
  const [selectedMonth, setSelectedMonth] = useState(todayStr().slice(0, 7));
  const [typeFilter, setTypeFilter] = useState<"all" | "daily" | "monthly">("all");
  const [saving, setSaving] = useState(false);
  const [readingMeter, setReadingMeter] = useState<"elec" | "water" | null>(null);

  const elecImgRef = useRef<HTMLInputElement>(null);
  const waterImgRef = useRef<HTMLInputElement>(null);

  const [docMode, setDocMode] = useState<"invoice" | "receipt">("invoice");
  const [historyPrintBill, setHistoryPrintBill] = useState<BillRow | null>(null);
  // สถานะว่าบิลปัจจุบันถูกบันทึกลง DB แล้วหรือยัง (ข้อ 8.5)
  const [isCurrentSaved, setIsCurrentSaved] = useState(false);

  // ฟอร์มออกบิล
  const [roomId, setRoomId] = useState("");
  const [billingType, setBillingType] = useState<"monthly" | "daily">("monthly");
  const [periodMonth, setPeriodMonth] = useState(todayStr().slice(0, 7)); // สำหรับรายเดือน
  const [periodDate, setPeriodDate] = useState(todayStr()); // สำหรับรายวัน
  const [dueDate, setDueDate] = useState("");
  const [residentName, setResidentName] = useState("");
  const [roomCharge, setRoomCharge] = useState("0");

  // รายวัน
  const [dailyElecPrice, setDailyElecPrice] = useState("0");
  const [dailyWaterPrice, setDailyWaterPrice] = useState("0");

  // รายเดือน: ค่าไฟ
  const [elecMode, setElecMode] = useState<"meter" | "flat">("meter");
  const [elecPrev, setElecPrev] = useState("0");
  const [elecCurr, setElecCurr] = useState("0");
  const [elecRate, setElecRate] = useState("8");
  const [elecFlatFee, setElecFlatFee] = useState("0");

  // รายเดือน: ค่าน้ำ
  const [waterMode, setWaterMode] = useState<"meter" | "flat">("meter");
  const [waterPrev, setWaterPrev] = useState("0");
  const [waterCurr, setWaterCurr] = useState("0");
  const [waterRate, setWaterRate] = useState("18");
  const [waterFlatFee, setWaterFlatFee] = useState("100");

  const [extraItems, setExtraItems] = useState<ExtraItem[]>([]);
  const [note, setNote] = useState("");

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
      const backCompare = backA.localeCompare(backB, undefined, { numeric: true, sensitivity: "base" });
      if (backCompare !== 0) return backCompare;
      return frontA.localeCompare(frontB, undefined, { numeric: true, sensitivity: "base" });
    });

    setRooms(sortedRooms);
    setResidents((p.data as ResidentOpt[]) ?? []);
    setBills((b.data as BillRow[]) ?? []);
  }, [dorm?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // เมื่อมีการแก้ไขฟอร์ม ให้เปลี่ยนสถานะเป็น "ยังไม่บันทึก"
  const markDirty = () => {
    if (historyPrintBill) setHistoryPrintBill(null);
    if (isCurrentSaved) setIsCurrentSaved(false);
  };

  const onSelectRoom = (id: string) => {
    setHistoryPrintBill(null);
    setIsCurrentSaved(false);
    setRoomId(id);
    const rm = rooms.find((x) => x.id === id);
    if (!rm) return;
    setBillingType(rm.rental_type);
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

  // ส่งรูปมิเตอร์ให้ AI อ่าน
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
        toast.error(
          "อ่านเลขมิเตอร์จากรูปไม่สำเร็จ (ตรวจสอบรูปหรือการตั้งค่า GEMINI_API_KEY ใน Supabase Edge Function)"
        );
        return;
      }

      markDirty();
      if (target === "elec") setElecCurr(rawVal);
      else setWaterCurr(rawVal);

      toast.success(`อ่านเลข${target === "elec" ? "มิเตอร์ไฟ" : "มิเตอร์น้ำ"}ได้: ${rawVal}`);
    } catch {
      toast.error("เกิดข้อผิดพลาดระหว่างอ่านรูปมิเตอร์ กรุณากรอกตัวเลขเอง");
    } finally {
      setReadingMeter(null);
    }
  };

  const addExtraItem = () => {
    markDirty();
    setExtraItems((prev) => [...prev, { id: crypto.randomUUID(), label: "", amount: "" }]);
  };

  const updateExtraItem = (id: string, field: "label" | "amount", value: string) => {
    markDirty();
    setExtraItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const removeExtraItem = (id: string) => {
    markDirty();
    setExtraItems((prev) => prev.filter((item) => item.id !== id));
  };

  const selectedRoom = rooms.find((x) => x.id === roomId);
  const isDaily = billingType === "daily";
  const periodValue = isDaily ? periodDate : periodMonth;

  // เช็กว่าห้องที่เลือกมีผู้เช็คอิน (active resident) อยู่ในระบบหรือไม่ (ข้อ 8.6)
  const hasActiveCheckin = useMemo(() => {
    if (!roomId) return false;
    return residents.some((r) => r.room_id === roomId && r.is_active);
  }, [residents, roomId]);

  const canPrintCurrent = Boolean(historyPrintBill) || (isCurrentSaved && hasActiveCheckin);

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

  const extraTotal = extraItems.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const grandTotal = Number(roomCharge || 0) + waterTotal + elecTotal + extraTotal;

  const handleCreateBill = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!dorm?.id) return;
    if (!selectedRoom) {
      toast.error("กรุณาเลือกห้องพักก่อนบันทึกบิล");
      return;
    }

    const extraSummary = extraItems
      .filter((x) => x.label.trim() || Number(x.amount) > 0)
      .map((x) => `${x.label || "อื่นๆ"} ฿${Number(x.amount || 0).toLocaleString()}`)
      .join(", ");

    const combinedNote = [
      isDaily ? "บิลรายวัน" : "",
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
      billing_period: periodValue || todayStr(),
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

    // ข้อ 8.4: ไม่ล้างข้อมูลหลังบันทึก เพื่อให้พิมพ์ PDF ต่อได้ทันทีและข้อมูลไม่หาย
    setIsCurrentSaved(true);
    toast.success(`บันทึกบิลห้อง ${selectedRoom.room_no} ยอด ฿${grandTotal.toLocaleString()} แล้ว`);
    loadData();
  };

  const handlePrintClick = () => {
    if (!historyPrintBill && !hasActiveCheckin) {
      toast.error("ห้องนี้ยังไม่ผ่านการเช็คอินในระบบ ไม่สามารถพิมพ์บิลได้");
      return;
    }
    if (!historyPrintBill && !isCurrentSaved) {
      toast.error("กรุณากด 'บันทึกบิลเข้าสู่ระบบ' ก่อนพิมพ์ / บันทึก PDF");
      return;
    }
    window.print();
  };

  const copyBillText = () => {
    const rNo = historyPrintBill ? historyPrintBill.room_no : selectedRoom?.room_no || "-";
    const rName = historyPrintBill ? historyPrintBill.resident_name : residentName;
    const pText = historyPrintBill ? fmtDMY(historyPrintBill.billing_period) : fmtDMY(periodValue);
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
          (historyPrintBill.water_prev === 0 && historyPrintBill.water_curr === 0 && historyPrintBill.water_total > 0),
        elecPrev: historyPrintBill.elec_prev,
        elecCurr: historyPrintBill.elec_curr,
        elecRate: historyPrintBill.elec_rate,
        elecTotal: Number(historyPrintBill.elec_total || 0),
        isElecFlat:
          historyPrintBill.billing_type === "daily" ||
          (historyPrintBill.elec_prev === 0 && historyPrintBill.elec_curr === 0 && historyPrintBill.elec_total > 0),
        extraItems:
          Number(historyPrintBill.other_fee || 0) > 0
            ? [{ id: "hist", label: "ค่าใช้จ่ายอื่นๆ", amount: String(historyPrintBill.other_fee) }]
            : [],
        totalAmount: Number(historyPrintBill.total_amount || 0),
        note: historyPrintBill.note || "",
        dateStr: fmtDateTime(historyPrintBill.created_at),
      }
    : {
        roomNo: selectedRoom?.room_no || "—",
        residentName,
        billingType,
        period: fmtDMY(periodValue),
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
      };

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-3xl font-extrabold text-slate-900">ออกบิล</h1>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <form onSubmit={handleCreateBill} className="space-y-5 lg:col-span-7">
          {/* การ์ด 1: เลือกห้องก่อน */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">1. ข้อมูลห้องพัก</h2>
              <div className="flex rounded-lg bg-slate-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    markDirty();
                    setBillingType("monthly");
                  }}
                  className={`rounded-md px-3 py-1 transition ${
                    billingType === "monthly" ? "bg-white text-indigo-600 shadow-sm" : "text-slate-600"
                  }`}
                >
                  รายเดือน
                </button>
                <button
                  type="button"
                  onClick={() => {
                    markDirty();
                    setBillingType("daily");
                  }}
                  className={`rounded-md px-3 py-1 transition ${
                    billingType === "daily" ? "bg-white text-indigo-600 shadow-sm" : "text-slate-600"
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
                {roomId && !hasActiveCheckin && (
                  <p className="mt-1 text-xs font-semibold text-rose-600">
                    ⚠ ห้องนี้ยังไม่มีผู้เช็คอินในระบบ (ไม่สามารถพิมพ์บิลได้จนกว่าจะเช็คอิน)
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">ชื่อผู้เช่า</label>
                <input
                  className="input h-11"
                  placeholder="ชื่อ-นามสกุลผู้พัก"
                  value={residentName}
                  onChange={(e) => {
                    markDirty();
                    setResidentName(e.target.value);
                  }}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">
                  {isDaily ? "วันที่เข้าพัก *" : "ประจำเดือน *"}
                </label>
                {isDaily ? (
                  <input
                    type="date"
                    className="input h-11 bg-white font-semibold"
                    value={periodDate}
                    onChange={(e) => {
                      markDirty();
                      setPeriodDate(e.target.value);
                    }}
                    required
                  />
                ) : (
                  <input
                    type="month"
                    className="input h-11 bg-white font-semibold"
                    value={periodMonth}
                    onChange={(e) => {
                      markDirty();
                      setPeriodMonth(e.target.value);
                    }}
                    required
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">ค่าเช่าห้อง (บาท)</label>
                <input
                  type="number"
                  className="input h-11 font-bold text-slate-900"
                  value={roomCharge}
                  onChange={(e) => {
                    markDirty();
                    setRoomCharge(e.target.value);
                  }}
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
                      onClick={() => {
                        markDirty();
                        setElecMode("meter");
                      }}
                      className={`rounded-md px-2.5 py-1 transition ${
                        elecMode === "meter" ? "bg-white text-amber-800 shadow-sm" : "text-amber-900/70"
                      }`}
                    >
                      ตามมิเตอร์
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        markDirty();
                        setElecMode("flat");
                      }}
                      className={`rounded-md px-2.5 py-1 transition ${
                        elecMode === "flat" ? "bg-white text-amber-800 shadow-sm" : "text-amber-900/70"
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
              <input
                type="number"
                min={0}
                step="any"
                className="input h-11 bg-white font-bold"
                placeholder="ค่าไฟฟ้า (บาท)"
                value={dailyElecPrice}
                onChange={(e) => {
                  markDirty();
                  setDailyElecPrice(e.target.value);
                }}
              />
            ) : elecMode === "meter" ? (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">เลขครั้งก่อน</label>
                  <input
                    type="number"
                    className="input h-11 bg-white"
                    value={elecPrev}
                    onChange={(e) => {
                      markDirty();
                      setElecPrev(e.target.value);
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">เลขครั้งนี้</label>
                  <input
                    type="number"
                    className="input h-11 bg-white font-bold"
                    value={elecCurr}
                    onChange={(e) => {
                      markDirty();
                      setElecCurr(e.target.value);
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">หน่วยละ (บาท)</label>
                  <input
                    type="number"
                    className="input h-11 bg-white"
                    value={elecRate}
                    onChange={(e) => {
                      markDirty();
                      setElecRate(e.target.value);
                    }}
                  />
                </div>
              </div>
            ) : (
              <input
                type="number"
                min={0}
                step="any"
                className="input h-11 bg-white font-bold"
                placeholder="ยอดค่าไฟเหมาจ่าย (บาท)"
                value={elecFlatFee}
                onChange={(e) => {
                  markDirty();
                  setElecFlatFee(e.target.value);
                }}
              />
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
                      onClick={() => {
                        markDirty();
                        setWaterMode("meter");
                      }}
                      className={`rounded-md px-2.5 py-1 transition ${
                        waterMode === "meter" ? "bg-white text-sky-700 shadow-sm" : "text-sky-800/70"
                      }`}
                    >
                      ตามมิเตอร์
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        markDirty();
                        setWaterMode("flat");
                      }}
                      className={`rounded-md px-2.5 py-1 transition ${
                        waterMode === "flat" ? "bg-white text-sky-700 shadow-sm" : "text-sky-800/70"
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
              <input
                type="number"
                min={0}
                step="any"
                className="input h-11 bg-white font-bold"
                placeholder="ค่าน้ำประปา (บาท)"
                value={dailyWaterPrice}
                onChange={(e) => {
                  markDirty();
                  setDailyWaterPrice(e.target.value);
                }}
              />
            ) : waterMode === "meter" ? (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">เลขครั้งก่อน</label>
                  <input
                    type="number"
                    className="input h-11 bg-white"
                    value={waterPrev}
                    onChange={(e) => {
                      markDirty();
                      setWaterPrev(e.target.value);
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">เลขครั้งนี้</label>
                  <input
                    type="number"
                    className="input h-11 bg-white font-bold"
                    value={waterCurr}
                    onChange={(e) => {
                      markDirty();
                      setWaterCurr(e.target.value);
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">หน่วยละ (บาท)</label>
                  <input
                    type="number"
                    className="input h-11 bg-white"
                    value={waterRate}
                    onChange={(e) => {
                      markDirty();
                      setWaterRate(e.target.value);
                    }}
                  />
                </div>
              </div>
            ) : (
              <input
                type="number"
                className="input h-11 bg-white font-bold"
                value={waterFlatFee}
                onChange={(e) => {
                  markDirty();
                  setWaterFlatFee(e.target.value);
                }}
              />
            )}
          </div>

          {/* การ์ด 4: ค่าใช้จ่ายอื่นๆ */}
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
              <input
                className="input h-10 text-sm"
                placeholder="ชำระภายในวันที่ (ไม่บังคับ)"
                value={dueDate}
                onChange={(e) => {
                  markDirty();
                  setDueDate(e.target.value);
                }}
              />
              <input
                className="input h-10 text-sm"
                placeholder="หมายเหตุบนบิล"
                value={note}
                onChange={(e) => {
                  markDirty();
                  setNote(e.target.value);
                }}
              />
            </div>

            <input
              className="input h-10 text-sm bg-slate-50"
              placeholder="ช่องทางโอนเงิน / พร้อมเพย์ (จำไว้ให้อัตโนมัติ)"
              value={bankInfo}
              onChange={(e) => handleBankInfoChange(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 p-4 text-white shadow-md">
            <div>
              <div className="text-xs text-slate-400">ยอดรวมสุทธิ</div>
              <div className="text-2xl font-extrabold text-emerald-400">
                ฿{grandTotal.toLocaleString()}
              </div>
            </div>
            <button
              type="submit"
              disabled={saving || !roomId}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-extrabold text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving ? "กำลังบันทึก..." : isCurrentSaved ? "บันทึกแล้ว (กดบันทึกซ้ำได้)" : "บันทึกบิลเข้าสู่ระบบ"}
            </button>
          </div>
        </form>

        {/* ฝั่งขวา: LIVE PREVIEW */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
            <div className="grid w-full grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setDocMode("invoice")}
                className={`rounded-lg py-2 text-sm font-bold transition ${
                  docMode === "invoice" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600"
                }`}
              >
                ใบแจ้งค่าเช่า
              </button>
              <button
                type="button"
                onClick={() => setDocMode("receipt")}
                className={`rounded-lg py-2 text-sm font-bold transition ${
                  docMode === "receipt" ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600"
                }`}
              >
                ใบเสร็จรับเงิน
              </button>
            </div>
          </div>

          <div id="printable-bill" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-md text-slate-900">
            <div className="flex items-start justify-between border-b-2 border-slate-800 pb-4">
              <div>
                <div className="text-lg font-extrabold">{(dorm as { name?: string })?.name || "หอพัก"}</div>
                <span className="mt-1 inline-block rounded bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700">
                  {docMode === "invoice" ? "ใบแจ้งค่าเช่า / INVOICE" : "ใบเสร็จรับเงิน / RECEIPT"}
                </span>
              </div>
              <div className="text-right">
                <div className="text-xl font-extrabold">ห้อง {preview.roomNo}</div>
                <div className="text-xs font-semibold text-slate-600">
                  งวด: {preview.period} ({preview.billingType === "daily" ? "รายวัน" : "รายเดือน"})
                </div>
                <div className="text-[11px] text-slate-400">{preview.dateStr}</div>
              </div>
            </div>

            <div className="my-3 text-xs text-slate-700">
              <span className="text-slate-500">ผู้เช่า: </span>
              <span className="font-bold">{preview.residentName || "—"}</span>
            </div>

            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                  <th className="py-2 pl-2 text-left">รายการ</th>
                  <th className="py-2 pr-2 text-right">จำนวนเงิน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2 pl-2">ค่าเช่าห้อง</td>
                  <td className="py-2 pr-2 text-right font-bold">{preview.roomCharge.toLocaleString()}</td>
                </tr>
                <tr>
                  <td className="py-2 pl-2">ค่าไฟฟ้า</td>
                  <td className="py-2 pr-2 text-right font-bold">{preview.elecTotal.toLocaleString()}</td>
                </tr>
                <tr>
                  <td className="py-2 pl-2">ค่าน้ำประปา</td>
                  <td className="py-2 pr-2 text-right font-bold">{preview.waterTotal.toLocaleString()}</td>
                </tr>
                {preview.extraItems.map(
                  (item) =>
                    (item.label || Number(item.amount) > 0) && (
                      <tr key={item.id}>
                        <td className="py-2 pl-2">{item.label || "อื่นๆ"}</td>
                        <td className="py-2 pr-2 text-right font-bold">{Number(item.amount || 0).toLocaleString()}</td>
                      </tr>
                    )
                )}
              </tbody>
            </table>

            <div className="mt-3 flex items-center justify-between border-t-2 border-slate-800 pt-3">
              <span className="text-sm font-extrabold">ยอดรวมสุทธิ</span>
              <span className="text-2xl font-extrabold text-indigo-700">
                ฿{preview.totalAmount.toLocaleString()}
              </span>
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
              onClick={handlePrintClick}
              disabled={!canPrintCurrent}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed"
            >
              {canPrintCurrent ? <Printer className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              พิมพ์ / บันทึก PDF
            </button>
          </div>
          {!canPrintCurrent && (
            <p className="text-center text-xs font-semibold text-amber-700">
              {!hasActiveCheckin && roomId
                ? "ต้องเช็คอินห้องนี้ในระบบก่อนจึงจะพิมพ์บิลได้"
                : "กรุณากด 'บันทึกบิลเข้าสู่ระบบ' ก่อนกดพิมพ์ PDF"}
            </p>
          )}
        </div>
      </div>

      {/* สรุปยอดและประวัติบิล */}
      <div className="space-y-5 border-t border-slate-200 pt-8 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-2xl font-extrabold text-slate-900">สรุปยอดและประวัติบิล</h2>
          <div className="flex gap-2">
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
            <div className="mt-1 text-3xl font-extrabold">{monthBills.length} ใบ</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:col-span-2">
            <div className="text-xs font-bold text-slate-500">ยอดรวมรายได้บิลทั้งหมด</div>
            <div className="mt-1 text-3xl font-extrabold text-emerald-600">
              ฿{totalSales.toLocaleString()}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead>
              <tr className="bg-slate-900 text-xs font-bold text-white">
                <th className="px-4 py-3">งวด/วันที่</th>
                <th className="px-4 py-3">ห้อง</th>
                <th className="px-4 py-3">ผู้เช่า</th>
                <th className="px-4 py-3 text-right">ยอดรวม</th>
                <th className="px-4 py-3 text-center">เปิดบิล</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthBills.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">{fmtDMY(b.billing_period)}</td>
                  <td className="px-4 py-3 font-bold">{b.room_no}</td>
                  <td className="px-4 py-3">{b.resident_name || "—"}</td>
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
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-bold hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <FileText className="h-3.5 w-3.5" /> เปิดบิล
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}