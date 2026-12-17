import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configured = Boolean(url && key);
export const supabase = createClient(url || "http://localhost:54321", key || "missing-key");

// client แยกสำหรับสร้างบัญชีพนักงาน (ไม่เก็บ session จึงไม่ทำให้เจ้าของหลุดจากระบบ)
export const makeTempClient = () =>
  createClient(url || "http://localhost:54321", key || "missing-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "tmp-staff-create" },
  });
