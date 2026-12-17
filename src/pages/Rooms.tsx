import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Sparkles, CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useDorm } from "../lib/dorm";
import { todayStr } from "../lib/csv";
import { addDays, overlaps } from "../lib/booking";

interface RoomRow {
  id: string;
  room_no: string;
  floor: number | null;
  rental_type: "monthly" | "daily";
  bed_type: "single" | "double";
  monthly_rent: number;
}

interface ResidentRow {
  id: string;
  full_name: string;
  room_id: string | null;
  move_in_date: string | null;
  move_out_date: string | null;
}

type FilterMode = "all" | "vacant" | "occupied" | "monthly" | "daily" | "single" | "double";

const fmtDMY = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
};

export default function Rooms() {
  const { dorm } = useDorm();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [residents, setResidents] = useState<ResidentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [filter, setFilter] = useState<FilterMode>("all");
  const today = todayStr();

  // วันที่ต้องการดู (ปฏิทิน) — ว่าง/เต็มคำนวณจากวันที่นี้ ไม่ใช่แค่วันนี้
  const [viewDate, setViewDate] = useState(searchParams.get("date") || today);
  const [viewEnd, setViewEnd] = useState("");
  const dateInputRef = useRef<HTMLInputElement>(null);
  const rangeEnd = viewEnd && viewEnd > viewDate ? viewEnd : addDays(viewDate, 1);
  const isRange = Boolean(viewEnd && viewEnd > viewDate);

  const load = useCallback(async () => {
    if (!dorm?.id) return;
    setLoading(true);
    const [r, p] = await Promise.all([
      supabase
        .from("rooms")
        .select("id, room_no, floor, rental_type, bed_type, monthly_rent")
        .eq("dorm_id", dorm.id),
      supabase
        .from("residents")
        .select("id, full_name, room_id, move_in_date, move_out_date")
        .eq("dorm_id", dorm.id)
        .eq("is_active", true),
    ]);
    if (r.error) toast.error("โหลดห้องไม่สำเร็จ: " + r.error.message);
    if (p.error) toast.error("โหลดผู้พักไม่สำเร็จ: " + p.error.message);

    const sortedRooms = ((r.data as RoomRow[]) ?? []).sort((a, b) =>
      a.room_no.localeCompare(b.room_no, "th", { numeric: true })
    );
    setRooms(sortedRooms);
    setResidents((p.data as ResidentRow[]) ?? []);
    setLoading(false);
  }, [dorm?.id]);

  useEffect(() => {
    load();
  }, [load]);

  // ห้องเต็ม (แดง) = มีการเข้าพักที่ทับกับวันที่/ช่วงที่เลือก
  const occupantByRoom = useMemo(() => {
    const map = new Map<string, ResidentRow>();
    const sorted = [...residents].sort((a, b) =>
      (a.move_in_date ?? "").localeCompare(b.move_in_date ?? "")
    );
    for (const p of sorted) {
      if (p.room_id && overlaps(p, viewDate, rangeEnd) && !map.has(p.room_id)) {
        map.set(p.room_id, p);
      }
    }
    return map;
  }, [residents, viewDate, rangeEnd]);

  // ห้องว่างแต่มีคนเข้าพักตามมาหลังช่วงที่เลือก → แสดงให้เห็นว่าว่างถึงเมื่อไหร่
  const nextByRoom = useMemo(() => {
    const map = new Map<string, ResidentRow>();
    for (const p of residents) {
      if (!p.room_id || !p.move_in_date || p.move_in_date < rangeEnd) continue;
      const cur = map.get(p.room_id);
      if (!cur || p.move_in_date < (cur.move_in_date ?? "")) map.set(p.room_id, p);
    }
    return map;
  }, [residents, rangeEnd]);

  const occupiedCount = useMemo(
    () => rooms.filter((rm) => occupantByRoom.has(rm.id)).length,
    [rooms, occupantByRoom]
  );
  const vacantCount = rooms.length - occupiedCount;

  const filteredRooms = useMemo(() => {
    return rooms.filter((rm) => {
      const isOccupied = occupantByRoom.has(rm.id);
      if (filter === "vacant") return !isOccupied;
      if (filter === "occupied") return isOccupied;
      if (filter === "daily") return rm.rental_type === "daily";
      if (filter === "monthly") return rm.rental_type === "monthly";
      if (filter === "single") return rm.bed_type === "single";
      if (filter === "double") return rm.bed_type === "double";
      return true;
    });
  }, [rooms, filter, occupantByRoom]);

  const sections = useMemo(() => {
    const isGlass = (rm: RoomRow) =>
      rm.floor === 0 || rm.room_no.startsWith("ก") || rm.room_no.includes("กระจก");

    const floor1 = filteredRooms.filter((rm) => !isGlass(rm) && rm.floor === 1);
    const floor2 = filteredRooms.filter((rm) => !isGlass(rm) && rm.floor === 2);
    const floor3 = filteredRooms.filter((rm) => !isGlass(rm) && rm.floor === 3);
    const glassRooms = filteredRooms.filter((rm) => isGlass(rm));
    const otherRooms = filteredRooms.filter(
      (rm) => !isGlass(rm) && rm.floor !== 1 && rm.floor !== 2 && rm.floor !== 3
    );

    const list = [
      { title: "ชั้น 1", items: floor1 },
      { title: "ชั้น 2", items: floor2 },
      { title: "ชั้น 3", items: floor3 },
      { title: "ห้องกระจก", items: glassRooms },
    ];
    if (otherRooms.length > 0) list.push({ title: "ห้องอื่น ๆ", items: otherRooms });
    return list;
  }, [filteredRooms]);

  const handleSeed42 = async () => {
    if (!dorm?.id) return;
    if (!confirm("สร้างห้องเริ่มต้น 42 ห้อง (ชั้น 1–3 และห้องกระจก ก1–ก4)?")) return;
    setSeeding(true);
    const { data, error } = await supabase.rpc("seed_pakkhawan_rooms", { p_dorm: dorm.id });
    setSeeding(false);
    if (error) return toast.error("สร้างห้องไม่สำเร็จ: " + error.message);
    toast.success(`เพิ่มห้องใหม่ ${data ?? 0} ห้องเรียบร้อย`);
    load();
  };

  const goCheckin = (roomId: string) => {
    const q = new URLSearchParams({ room: roomId, checkin: viewDate });
    if (isRange) q.set("checkout", viewEnd);
    navigate(`/residents?${q.toString()}`);
  };

  if (loading) {
    return <p className="py-12 text-center text-lg text-slate-500">กำลังโหลดผังห้องพัก...</p>;
  }

  const filterButtons: { key: FilterMode; label: string }[] = [
    { key: "all", label: `ทั้งหมด (${rooms.length})` },
    { key: "vacant", label: `ว่าง (${vacantCount})` },
    { key: "occupied", label: `เต็ม (${occupiedCount})` },
    { key: "monthly", label: "รายเดือน" },
    { key: "daily", label: "รายวัน" },
    { key: "single", label: "เตียงเดี่ยว" },
    { key: "double", label: "เตียงคู่" },
  ];

  const dateLabel = isRange ? `${fmtDMY(viewDate)} – ${fmtDMY(viewEnd)}` : fmtDMY(viewDate);

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-wide text-slate-900">ผังห้องพัก</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {rooms.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeed42}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-base font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Sparkles className="h-5 w-5" />
              <span>{seeding ? "กำลังสร้าง..." : "สร้างผัง 42 ห้อง"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(`/residents?checkin=${viewDate}`)}
            className="rounded-xl bg-indigo-600 px-5 py-3 text-base font-bold text-white hover:bg-indigo-700"
          >
            + เช็กอิน / จองห้อง
          </button>
        </div>
      </div>

      {/* เลือกวันที่จากปฏิทิน */}
      <section className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex items-end gap-1.5">
          {!isRange && (
            <button
              type="button"
              aria-label="วันก่อนหน้า"
              onClick={() => setViewDate(addDays(viewDate, -1))}
              className="btn-outline h-11 px-2.5"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          <div className="block text-sm font-bold text-slate-700">
            <span>ดูห้องว่างวันที่</span>
            <div
              onClick={() => dateInputRef.current?.showPicker?.()}
              className="relative mt-1 flex h-11 w-44 cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 text-base font-semibold text-slate-900 hover:border-slate-300"
            >
              <span>{fmtDMY(viewDate)}</span>
              <CalendarDays className="h-5 w-5 text-slate-800" />
              <input
                ref={dateInputRef}
                type="date"
                aria-label="ดูห้องว่างวันที่"
                value={viewDate}
                onChange={(e) => e.target.value && setViewDate(e.target.value)}
                className="sr-only"
              />
            </div>
          </div>
          {!isRange && (
            <button
              type="button"
              aria-label="วันถัดไป"
              onClick={() => setViewDate(addDays(viewDate, 1))}
              className="btn-outline h-11 px-2.5"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => { setViewDate(today); setViewEnd(""); }}
          className="btn-outline h-11 bg-white"
        >
          กลับมาวันนี้
        </button>
      </section>

      {/* การ์ดสรุปห้องว่าง / ห้องเต็ม */}
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white p-5 shadow-sm sm:p-6">
          <h3 className="text-lg font-semibold text-slate-600 sm:text-xl">ห้องว่าง · {dateLabel}</h3>
          <p className="mt-2 text-4xl font-extrabold text-emerald-600 sm:text-5xl">{vacantCount}</p>
        </div>
        <div className="rounded-2xl bg-white p-5 shadow-sm sm:p-6">
          <h3 className="text-lg font-semibold text-slate-600 sm:text-xl">ห้องเต็ม · {dateLabel}</h3>
          <p className="mt-2 text-4xl font-extrabold text-rose-600 sm:text-5xl">{occupiedCount}</p>
        </div>
      </div>

      {/* ตัวกรอง */}
      <div className="flex flex-wrap gap-2">
        {filterButtons.map((btn) => (
          <button
            key={btn.key}
            type="button"
            onClick={() => setFilter(btn.key)}
            className={`rounded-xl px-4 py-2.5 text-base font-bold transition ${
              filter === btn.key
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-700 shadow-sm hover:bg-slate-100"
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>

      {/* ผังห้องแยกตามชั้น */}
      {sections.map((sec) => (
        <section key={sec.title} className="space-y-3">
          <h2 className="text-2xl font-bold text-slate-800">{sec.title}</h2>
          {sec.items.length === 0 ? (
            <p className="rounded-xl bg-white px-4 py-4 text-base text-slate-400 shadow-sm">
              ไม่มีห้องในหมวดหรือตัวกรองนี้
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {sec.items.map((rm) => {
                const occupant = occupantByRoom.get(rm.id);
                const isOccupied = Boolean(occupant);
                const next = !isOccupied ? nextByRoom.get(rm.id) : undefined;

                return (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() => goCheckin(rm.id)}
                    className={`flex min-h-[168px] flex-col items-center justify-center rounded-2xl p-3.5 text-center text-white shadow-sm transition hover:scale-[1.02] active:scale-[0.98] ${
                      isOccupied
                        ? "bg-rose-500 hover:bg-rose-600"
                        : "bg-emerald-500 hover:bg-emerald-600"
                    }`}
                  >
                    <div className="text-3xl font-extrabold">{rm.room_no}</div>
                    <div className="mt-1.5 flex flex-wrap justify-center gap-1 text-xs font-bold">
                      <span className="rounded bg-black/20 px-2 py-0.5">
                        {rm.rental_type === "daily" ? "รายวัน" : "รายเดือน"}
                      </span>
                      <span className="rounded bg-black/20 px-2 py-0.5">
                        {rm.bed_type === "double" ? "เตียงคู่" : "เตียงเดี่ยว"}
                      </span>
                    </div>
                    <div className="mt-2 text-base font-extrabold">
                      {isOccupied ? "เต็ม" : "ว่าง"}
                    </div>
                    {isOccupied && occupant ? (
                      <>
                        <div className="mt-1 line-clamp-1 text-sm font-semibold">
                          {occupant.full_name}
                        </div>
                        <div className="mt-0.5 text-xs text-white/95">
                          {fmtDMY(occupant.move_in_date)} → {fmtDMY(occupant.move_out_date)}
                        </div>
                      </>
                    ) : (
                      <>
                        {rm.monthly_rent > 0 && (
                          <div className="mt-1 text-xs font-semibold text-white/95">
                            ฿{rm.monthly_rent}
                          </div>
                        )}
                        {next && (
                          <div className="mt-1 rounded bg-black/20 px-2 py-0.5 text-xs font-semibold">
                            ว่างถึง {fmtDMY(next.move_in_date)}
                          </div>
                        )}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}