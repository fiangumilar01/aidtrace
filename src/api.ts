export type Session = { token: string; role: "admin" | "penerima" | "publik"; wallet: string; recipientId: string | null };
let token: string | null = null;
export const setToken = (t: string | null) => { token = t; };
export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: method ?? (body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error("Server belum jalan? Cek terminal npm run server."); }
  let json: any;
  try { json = await res.json(); } catch { throw new Error("Server AI belum jalan? Cek terminal npm run server."); }
  if (!res.ok) throw Object.assign(new Error(json.error ?? "Terjadi kesalahan."), { fields: json.fields });
  return json;
}
export const rupiah = (n: number) => "Rp " + n.toLocaleString("id-ID");
export async function sha256File(f: File) {
  const buf = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
