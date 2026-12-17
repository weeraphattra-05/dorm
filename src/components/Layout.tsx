import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { Menu, X, LogOut } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useDorm } from "../lib/dorm";

const items = [
  { to: "/rooms", label: "🏠 ผังห้องพัก" },
  { to: "/residents", label: "🛏 เช็กอิน" },
  { to: "/guest-history", label: "📋 ประวัติผู้เข้าพัก" },
  { to: "/manage-rooms", label: "⚙️ จัดการห้องพัก" },
  { to: "/billing", label: "🧾 ออกบิล / ปิดยอด" },
  { to: "/staff", label: "👥 พนักงาน" },
  { to: "/activity", label: "📜 ประวัติแก้ไข" },
];

export default function Layout() {
  const { user, signOut } = useAuth();
  const { dorm, options, switchDorm } = useDorm();
  const [openMenu, setOpenMenu] = useState(false);

  return (
    <div className="min-h-screen bg-[#f4f6f9] text-slate-900 md:flex">
      {/* แถบบนสำหรับมือถือ */}
      <header className="sticky top-0 z-20 flex items-center justify-between bg-[#0f172a] px-4 py-3 text-white md:hidden">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setOpenMenu((v) => !v)}
            className="rounded-lg bg-slate-800 p-2 text-white"
            aria-label="เปิดปิดเมนู"
          >
            {openMenu ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
          <div>
            <div className="text-base font-bold leading-tight">{dorm?.name}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={signOut}
          className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-medium text-slate-200"
        >
          ออก
        </button>
      </header>

      {/* SIDEBAR */}
      <aside
        className={`${
          openMenu ? "block" : "hidden"
        } w-full shrink-0 bg-[#0f172a] text-white md:block md:w-64`}
      >
        <div className="hidden border-b border-slate-800 px-6 py-6 md:block">
          <h2 className="text-2xl font-extrabold tracking-wide text-white">ภัควัน แมนชั่น</h2>
        </div>

        <nav className="space-y-1.5 px-3 py-4">
          {items.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setOpenMenu(false)}
              className={({ isActive }) =>
                `block rounded-xl px-4 py-3 text-lg font-semibold transition ${
                  isActive
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden border-t border-slate-800 p-4 md:block">
          <div className="mb-2 truncate text-xs text-slate-400">{user?.email}</div>
          <button
            type="button"
            onClick={signOut}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-base font-medium text-slate-200 hover:bg-slate-700"
          >
            <LogOut className="h-4 w-4" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </aside>

      {/* MAIN */}
      <main className="min-w-0 flex-1 px-4 py-5 md:px-6 md:py-6">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}