import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";

export default function Login() {
  const { user, loading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [needSetup, setNeedSetup] = useState(false);

  // ถ้ายังไม่มีหอพักในระบบ แสดงลิงก์ตั้งค่าครั้งแรก
  useEffect(() => {
    supabase.rpc("dorm_exists").then(({ data }) => setNeedSetup(data === false));
  }, []);

  if (!loading && user) return <Navigate to="/rooms" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      toast.error(
        error.message === "Failed to fetch"
          ? "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (ตรวจ VITE_SUPABASE_URL ในไฟล์ .env)"
          : "อีเมลหรือรหัสผ่านไม่ถูกต้อง"
      );
    }
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
        <div className="text-center">
          <div className="text-4xl">🏠</div>
          <h1 className="mt-2 text-xl font-bold">ระบบหอพัก</h1>
          <p className="text-sm text-slate-500">เข้าสู่ระบบ</p>
        </div>
        <input className="input" type="email" required placeholder="อีเมล" autoComplete="username"
          value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="input" type="password" required placeholder="รหัสผ่าน" autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="btn w-full" disabled={busy}>เข้าสู่ระบบ</button>
        <p className="text-center text-xs text-slate-500">ไม่มีบัญชี? ให้เจ้าของหอพักสร้างบัญชีให้</p>
        {needSetup && (
          <Link to="/setup" className="btn-outline w-full">ตั้งค่าหอพักครั้งแรก (เจ้าของ)</Link>
        )}
      </form>
    </div>
  );
}