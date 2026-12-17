import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useDorm } from "../lib/dorm";

// ตั้งค่าครั้งแรก: เจ้าของกำหนดอีเมล + รหัสผ่านของตัวเอง (ใช้ได้ครั้งเดียว หลังจากนั้นหน้านี้ถูกปิด)
export default function Setup() {
  const nav = useNavigate();
  const { refresh } = useDorm();
  const [exists, setExists] = useState<boolean | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.rpc("dorm_exists").then(({ data }) => setExists(data === true));
  }, []);

  if (exists === null) return <p className="p-10 text-center text-sm text-slate-500">กำลังโหลด...</p>;
  if (exists) return <Navigate to="/login" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return toast.error("รหัสผ่านสองช่องไม่ตรงกัน");
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: pw });
    if (error) { setBusy(false); return toast.error("สร้างบัญชีไม่สำเร็จ: " + error.message); }
    if (!data.session) {
      setBusy(false);
      return toast.error("Supabase ยังเปิด Confirm email อยู่ — ปิดที่ Authentication → Sign In / Providers → Email แล้วลองใหม่", { duration: 9000 });
    }
    const { error: e2 } = await supabase.rpc("create_dorm", { p_name: name });
    if (e2) { setBusy(false); return toast.error(e2.message); }
    await refresh();
    toast.success("ตั้งค่าเรียบร้อย");
    nav("/rooms", { replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
        <h1 className="text-xl font-bold">ตั้งค่าหอพักครั้งแรก</h1>
        <p className="text-sm text-slate-500">
          กำหนดชื่อหอพักและบัญชีเจ้าของ หลังจากนี้ไม่มีใครสมัครเองได้ พนักงานต้องให้เจ้าของสร้างบัญชีให้
        </p>
        <input className="input" required placeholder="ชื่อหอพัก" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" type="email" required placeholder="อีเมลเจ้าของ" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="input" type="password" required minLength={8} placeholder="รหัสผ่านเจ้าของ (อย่างน้อย 8 ตัว)" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        <input className="input" type="password" required minLength={8} placeholder="ยืนยันรหัสผ่าน" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        <button className="btn w-full" disabled={busy}>สร้างหอพัก</button>
      </form>
    </div>
  );
}