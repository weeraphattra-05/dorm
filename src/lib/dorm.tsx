import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import { useAuth } from "./auth";

export interface Dorm { id: string; name: string }
export type Role = "owner" | "staff";
interface Option { dorm: Dorm; role: Role }

interface DormCtx {
  dorm: Dorm | null;
  role: Role | null;
  options: Option[];
  loading: boolean;
  isOwner: boolean;
  switchDorm: (id: string) => void;
  refresh: () => Promise<void>;
}
const Ctx = createContext<DormCtx>({
  dorm: null, role: null, options: [], loading: true, isOwner: false,
  switchDorm: () => {}, refresh: async () => {},
});
const KEY = "dorm_active_id";

export function DormProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [options, setOptions] = useState<Option[]>([]);
  const [activeId, setActiveId] = useState<string | null>(() => {
    try { return localStorage.getItem(KEY); } catch { return null; }
  });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user) { setOptions([]); setLoading(false); return; }
    const fetchMembers = () =>
      supabase.from("dorm_members").select("role, dorms(id, name)").eq("user_id", user.id);
    let { data } = await fetchMembers();
    if (!data || data.length === 0) {
      // พนักงานล็อกอินครั้งแรก: รับสิทธิ์ตามที่เจ้าของเพิ่มไว้
      const { data: claimed } = await supabase.rpc("claim_membership");
      if (claimed) ({ data } = await fetchMembers());
    }
    const list: Option[] = (data ?? [])
      .map((m: any) => ({ role: m.role as Role, dorm: (Array.isArray(m.dorms) ? m.dorms[0] : m.dorms) as Dorm }))
      .filter((o) => o.dorm);
    setOptions(list);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    setLoading(true);
    refresh();
  }, [authLoading, refresh]);

  const current = options.find((o) => o.dorm.id === activeId) ?? options[0] ?? null;

  const switchDorm = (id: string) => {
    setActiveId(id);
    try { localStorage.setItem(KEY, id); } catch { /* ไม่เป็นไร */ }
  };

  return (
    <Ctx.Provider
      value={{
        dorm: current?.dorm ?? null,
        role: current?.role ?? null,
        options,
        loading: loading || authLoading,
        isOwner: current?.role === "owner",
        switchDorm,
        refresh,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useDorm = () => useContext(Ctx);
