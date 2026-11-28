/** localStorage that never throws (blocked storage, private mode): falls back to memory. */
const mem = new Map<string, string>();
export const store = {
  get(k: string): string | null {
    try { return localStorage.getItem(k); } catch { return mem.get(k) ?? null; }
  },
  set(k: string, v: string): void {
    mem.set(k, v);
    try { localStorage.setItem(k, v); } catch { /* ignore */ }
  },
};
