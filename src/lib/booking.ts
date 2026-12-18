// กติกาแบบโรงแรม: พัก 17 → ออก 20 = พัก 3 คืน (17, 18, 19)
// วันที่ 20 (วันออก) ห้องว่างพร้อมรับคนใหม่ — ตรงกับ trigger ในฐานข้อมูล
export interface Stay {
  move_in_date: string | null;
  move_out_date: string | null;
}

export const addDays = (d: string, n: number): string => {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

export const addMonths = (d: string, months: number): string => {
  const [y, m, day] = d.split("-").map(Number);
  if (!y || !m || !day) return d;
  const targetMonthIndex = m - 1 + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDay);
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay)).toISOString().slice(0, 10);
};

export const addOneYearContract = (startDate: string): string => addMonths(startDate, 12);

export const nightsBetween = (a: string, b: string): number =>
  Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

// การเข้าพักนี้ทับช่วง [qs, qe) หรือไม่ (qe = วันออกของช่วงที่ต้องการดู)
export function overlaps(s: Stay, qs: string, qe: string): boolean {
  if (s.move_out_date && s.move_in_date && s.move_out_date <= s.move_in_date) return false; // 0 คืน/ยกเลิก
  const startsBeforeEnd = !s.move_in_date || s.move_in_date < qe;
  const endsAfterStart = !s.move_out_date || s.move_out_date > qs;
  return startsBeforeEnd && endsAfterStart;
}

export const fmtShort = (d: string | null | undefined): string => {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  if (Number.isNaN(dt.getTime())) return "—";
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "2-digit",
  }).format(dt);
};

export const PAYMENT_LABEL = { full: "ชำระเต็มจำนวน", deposit: "มัดจำ" } as const;
export type PaymentStatus = keyof typeof PAYMENT_LABEL;

export const SLIP_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
export const SLIP_MAX_BYTES = 5 * 1024 * 1024