const KEY = "checkin_draft_v1";
const TTL_MS = 1 * 60 * 60 * 1000;

export interface CheckinDraft {
  room: string;
  name: string;
  phone: string;
  guests: string;
  checkin: string;
  checkout: string;
  price: string;
  payment: "full" | "deposit";
  deposit: string;
  note: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function readDraft(): CheckinDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== "object" || Date.now() - Number(d.savedAt) > TTL_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return {
      room: str(d.room),
      name: str(d.name),
      phone: str(d.phone),
      guests: str(d.guests) || "1",
      checkin: str(d.checkin),
      checkout: str(d.checkout),
      price: str(d.price),
      payment: d.payment === "deposit" ? "deposit" : "full",
      deposit: str(d.deposit),
      note: str(d.note),
    };
  } catch {
    return null;
  }
}

export function writeDraft(d: CheckinDraft): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...d, savedAt: Date.now() }));
  } catch {
    /* โหมดส่วนตัว/พื้นที่เต็ม — ข้ามไป */
  }
}

export function removeDraftText(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ไม่เป็นไร */
  }
}

// ---------- ไฟล์สลีป (IndexedDB) ----------
const DB_NAME = "dorm-draft";
const STORE = "files";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

export async function saveSlipDraft(file: File): Promise<void> {
  try {
    await withStore("readwrite", (s) => s.put({ blob: file, name: file.name, type: file.type, savedAt: Date.now() }, "slip"));
  } catch {
    /* ไม่เป็นไร */
  }
}

export async function loadSlipDraft(): Promise<File | null> {
  try {
    const v = (await withStore("readonly", (s) => s.get("slip"))) as
      | { blob: Blob; name: string; type: string; savedAt: number }
      | undefined;
    if (!v || !v.blob || Date.now() - v.savedAt > TTL_MS) return null;
    return new File([v.blob], v.name || "slip", { type: v.type });
  } catch {
    return null;
  }
}

export async function clearSlipDraft(): Promise<void> {
  try {
    await withStore("readwrite", (s) => s.delete("slip"));
  } catch {
    /* ไม่เป็นไร */
  }
}

export function clearDraft(): void {
  removeDraftText();
  void clearSlipDraft();
}