import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { useDorm } from "./lib/dorm";
import { configured } from "./lib/supabase";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Setup from "./pages/Setup";
import Rooms from "./pages/Rooms";
import Residents from "./pages/Residents";
import GuestHistory from "./pages/GuestHistory";
import ManageRooms from "./pages/ManageRooms";
import Billing from "./pages/Billing";
import Staff from "./pages/Staff";
import Activity from "./pages/Activity";

const Loading = () => <p className="p-10 text-center text-sm text-slate-500">กำลังโหลด...</p>;

function NoAccess() {
  const { user, signOut } = useAuth();
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm space-y-3 p-6 text-center">
        <p className="font-semibold">บัญชีนี้ยังไม่มีสิทธิ์เข้าหอพัก</p>
        <p className="text-sm text-slate-500">{user?.email}<br />ให้เจ้าของหอพักเพิ่มอีเมลนี้ในหน้า “พนักงาน”</p>
        <button className="btn-outline" onClick={signOut}>ออกจากระบบ</button>
      </div>
    </div>
  );
}

function Protected() {
  const { user, loading } = useAuth();
  const { dorm, loading: dormLoading } = useDorm();
  const loc = useLocation();
  if (loading || dormLoading) return <Loading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!dorm) return <NoAccess />;
  return <Layout />;
}

export default function App() {
  if (!configured) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <h1 className="text-xl font-bold">ยังไม่ได้ตั้งค่า Supabase</h1>
        <p className="mt-2 text-sm text-slate-600">
          คัดลอก <code>.env.example</code> เป็น <code>.env</code> แล้วใส่ VITE_SUPABASE_URL และ
          VITE_SUPABASE_ANON_KEY จากนั้นรีสตาร์ท <code>npm run dev</code>
        </p>
      </div>
    );
  }
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/setup" element={<Setup />} />
      <Route element={<Protected />}>
        <Route index element={<Navigate to="/rooms" replace />} />
        <Route path="/rooms" element={<Rooms />} />
        <Route path="/residents" element={<Residents />} />
        <Route path="/guest-history" element={<GuestHistory />} />
        <Route path="/manage-rooms" element={<ManageRooms />} />
        <Route path="/billing" element={<Billing />} />
        <Route path="/staff" element={<Staff />} />
        <Route path="/activity" element={<Activity />} />
      </Route>
      <Route path="*" element={<Navigate to="/rooms" replace />} />
    </Routes>
  );
}