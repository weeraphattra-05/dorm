import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Sparkles, Pencil } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useDorm } from "../lib/dorm";

interface Room {
  id: string;
  room_no: string;
  floor: number | null;
  rental_type: "monthly" | "daily";
  bed_type: "single" | "double";
  monthly_rent: number;
}

export default function ManageRooms() {
  const { dorm, isOwner } = useDorm();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [seeding, setSeeding] = useState(false);

  const [rf, setRf] = useState({
    room_no: "",
    floor: "",
    rental_type: "monthly" as "monthly" | "daily",
    bed_type: "single" as "single" | "double",
    rent: "",
  });

  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [ef, setEf] = useState({
    rental_type: "monthly" as "monthly" | "daily",
    bed_type: "single" as "single" | "double",
    rent: "",
  });

  const load = useCallback(async () => {
    if (!dorm) return;
    const { data, error } = await supabase
      .from("rooms")
      .select("*")
      .eq("dorm_id", dorm.id);
    if (error) toast.error("โหลดห้องพักไม่สำเร็จ: " + error.message);
    const sorted = ((data as Room[]) ?? []).sort((a, b) =>
      a.room_no.localeCompare(b.room_no, "th", { numeric: true })
    );
    setRooms(sorted);
  }, [dorm]);

  useEffect(() => {
    load();
  }, [load]);

  const addRoom = async () => {
    if (!dorm || !rf.room_no.trim()) return toast.error("กรุณากรอกเลขห้อง");
    const { error } = await supabase.from("rooms").insert({
      dorm_id: dorm.id,
      room_no: rf.room_no.trim(),
      floor: rf.floor !== "" ? Number(rf.floor) : null,
      rental_type: rf.rental_type,
      bed_type: rf.bed_type,
      monthly_rent: rf.rent ? Number(rf.rent) : 0,
    });
    if (error) {
      return toast.error(error.message.includes("duplicate") ? "มีเลขห้องนี้แล้ว" : error.message);
    }
    toast.success("เพิ่มห้องเรียบร้อย");
    setRf({ room_no: "", floor: "", rental_type: "monthly", bed_type: "single", rent: "" });
    load();
  };

  const openEditRoom = (r: Room) => {
    setEditingRoom(r);
    setEf({
      rental_type: r.rental_type ?? "monthly",
      bed_type: r.bed_type ?? "single",
      rent: r.monthly_rent ? String(r.monthly_rent) : "",
    });
  };

  const saveEditRoom = async () => {
    if (!editingRoom) return;
    const { error } = await supabase
      .from("rooms")
      .update({
        rental_type: ef.rental_type,
        bed_type: ef.bed_type,
        monthly_rent: ef.rent ? Number(ef.rent) : 0,
      })
      .eq("id", editingRoom.id);
    if (error) return toast.error("แก้ไขห้องไม่สำเร็จ: " + error.message);
    toast.success(`บันทึกการแก้ไขห้อง ${editingRoom.room_no} แล้ว`);
    setEditingRoom(null);
    load();
  };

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

  const deleteRoom = async (r: Room) => {
    if (!confirm(`ลบห้อง "${r.room_no}"?`)) return;
    const { error } = await supabase.from("rooms").delete().eq("id", r.id);
    if (error) toast.error(error.message);
    else {
      toast.success(`ลบห้อง ${r.room_no} แล้ว`);
      load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold text-slate-900">จัดการห้องพัก</h1>
        </div>
        {rooms.length === 0 && (
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeed42}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-base font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Sparkles className="h-5 w-5" />
            <span>{seeding ? "กำลังสร้าง..." : "สร้างผัง 42 ห้อง (ภัควัน แมนชั่น)"}</span>
          </button>
        )}
      </div>

      {/* เพิ่มห้องใหม่ */}
      <section className="card space-y-4 p-5">
        <h2 className="text-xl font-bold text-slate-900">เพิ่มห้องพักใหม่</h2>
        <div className="grid gap-3 sm:grid-cols-6">
          <input
            className="input h-12 text-base"
            placeholder="เลขห้อง"
            value={rf.room_no}
            onChange={(e) => setRf({ ...rf, room_no: e.target.value })}
          />
          <input
            className="input h-12 text-base"
            type="number"
            placeholder="ชั้น"
            value={rf.floor}
            onChange={(e) => setRf({ ...rf, floor: e.target.value })}
          />
          <select
            className="input h-12 text-base"
            value={rf.rental_type}
            onChange={(e) => setRf({ ...rf, rental_type: e.target.value as "monthly" | "daily" })}
          >
            <option value="monthly">รายเดือน</option>
            <option value="daily">รายวัน</option>
          </select>
          <select
            className="input h-12 text-base"
            value={rf.bed_type}
            onChange={(e) => setRf({ ...rf, bed_type: e.target.value as "single" | "double" })}
          >
            <option value="single">เตียงเดี่ยว</option>
            <option value="double">เตียงคู่</option>
          </select>
          <input
            className="input h-12 text-base"
            type="number"
            placeholder="ราคา (บาท)"
            value={rf.rent}
            onChange={(e) => setRf({ ...rf, rent: e.target.value })}
          />
          <button type="button" onClick={addRoom} className="btn h-12 text-base font-bold">
            <Plus className="h-5 w-5" /> เพิ่มห้อง
          </button>
        </div>
      </section>

      {/* หน้าต่างแก้ไขห้องที่เลือก (เด้งตรงกลางจอทันที) */}
      {editingRoom && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setEditingRoom(null)}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-2xl border-2 border-indigo-500 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-xl font-extrabold text-indigo-950">
              แก้ไขห้อง {editingRoom.room_no}
            </h2>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-sm font-bold text-slate-700">ประเภทเช่า</label>
                <select
                  className="input h-12 w-full bg-white text-base font-semibold"
                  value={ef.rental_type}
                  onChange={(e) =>
                    setEf({ ...ef, rental_type: e.target.value as "monthly" | "daily" })
                  }
                >
                  <option value="monthly">รายเดือน</option>
                  <option value="daily">รายวัน</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-bold text-slate-700">ประเภทเตียง</label>
                <select
                  className="input h-12 w-full bg-white text-base font-semibold"
                  value={ef.bed_type}
                  onChange={(e) =>
                    setEf({ ...ef, bed_type: e.target.value as "single" | "double" })
                  }
                >
                  <option value="single">เตียงเดี่ยว</option>
                  <option value="double">เตียงคู่</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-bold text-slate-700">ราคา (บาท)</label>
                <input
                  type="number"
                  className="input h-12 w-full bg-white text-base"
                  placeholder="ราคา (บาท)"
                  value={ef.rent}
                  onChange={(e) => setEf({ ...ef, rent: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={saveEditRoom}
                className="btn h-12 flex-1 text-base font-bold"
              >
                บันทึกการแก้ไข
              </button>
              <button
                type="button"
                onClick={() => setEditingRoom(null)}
                className="btn-outline h-12 bg-white px-5 text-base"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ตารางรายการห้องทั้งหมด */}
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <thead>
            <tr className="bg-[#162133] text-base font-bold text-white">
              <th className="px-5 py-4">เลขห้อง</th>
              <th className="px-4 py-4">ชั้น</th>
              <th className="px-4 py-4">ประเภทเช่า</th>
              <th className="px-4 py-4">ประเภทเตียง</th>
              <th className="px-4 py-4">ราคา</th>
              <th className="px-5 py-4">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-base text-slate-800">
            {rooms.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="px-5 py-3.5 font-extrabold text-slate-900">{r.room_no}</td>
                <td className="px-4 py-3.5">{r.floor === 0 ? "ห้องกระจก" : `ชั้น ${r.floor ?? "—"}`}</td>
                <td className="px-4 py-3.5">
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-sm font-semibold">
                    {r.rental_type === "daily" ? "รายวัน" : "รายเดือน"}
                  </span>
                </td>
                <td className="px-4 py-3.5">
                  <span
                    className={`rounded-lg px-2.5 py-1 text-sm font-bold ${
                      r.bed_type === "double"
                        ? "bg-purple-100 text-purple-800"
                        : "bg-sky-100 text-sky-800"
                    }`}
                  >
                    {r.bed_type === "double" ? "เตียงคู่" : "เตียงเดี่ยว"}
                  </span>
                </td>
                <td className="px-4 py-3.5 font-semibold">
                  {r.monthly_rent ? `${Number(r.monthly_rent).toLocaleString()} ฿` : "0 ฿"}
                </td>
                <td className="px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditRoom(r)}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-bold text-white hover:bg-indigo-700"
                    >
                      <Pencil className="h-3.5 w-3.5" /> แก้ไข
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => deleteRoom(r)}
                        className="inline-flex items-center gap-1 rounded-xl bg-rose-500 px-3 py-2 text-sm font-bold text-white hover:bg-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> ลบ
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {rooms.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-500">
                  ยังไม่มีข้อมูลห้องพัก
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}