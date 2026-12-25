/* Penghubung ke FastAPI. Hanya dipakai route handler, tidak pernah sampai ke browser. */

const BACKEND_URL = "http://web-ai-scanner-backend:8001/api";

/** Sama dengan batas di backend: 15 MB ditambah pembungkus formulir. */
const MAX_BODY = 15 * 1024 * 1024 + 256 * 1024;

const refuse = (status: number, detail: string) => Response.json({ detail }, { status });
export const notFound = () => refuse(404, "Not found");

/** Situs lain, atau aplikasi lain di server yang sama, tidak boleh mengirim perubahan atas nama pengguna. */
function fromElsewhere(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return false; // bukan browser, jadi tidak membawa cookie pengguna
  try {
    return new URL(origin).host !== request.headers.get("host");
  } catch {
    return true;
  }
}

/** Alasan menolak permintaan, atau null kalau aman diteruskan. */
function problem(request: Request): Response | null {
  if (request.method === "GET") return null;
  if (fromElsewhere(request)) return refuse(403, "Permintaan dari situs lain ditolak");
  // Tanpa ukuran, kirimannya bisa tidak ada habisnya
  if (request.headers.has("transfer-encoding")) return refuse(411, "Ukuran kiriman tidak diketahui");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return refuse(413, "Ukuran file maksimal 15 MB");
  return null;
}

const PASS_ON = ["content-type", "cache-control", "content-disposition", "content-security-policy", "retry-after"];

export async function forward(request: Request, path: string, timeoutMs?: number): Promise<Response> {
  const refused = problem(request);
  if (refused) return refused;

  const headers = new Headers();
  for (const name of ["cookie", "content-type", "x-background"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const signals = [request.signal]; // berhenti kalau penggunanya pergi, misalnya menutup video
  if (timeoutMs) signals.push(AbortSignal.timeout(timeoutMs));

  try {
    const response = await fetch(`${BACKEND_URL}/${path}`, {
      method: request.method,
      headers,
      body: request.method === "POST" || request.method === "PATCH" ? await request.arrayBuffer() : undefined,
      cache: "no-store",
      signal: AbortSignal.any(signals),
    });
    const result = new Headers({ "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    for (const name of PASS_ON) {
      const value = response.headers.get(name);
      if (value) result.set(name, value);
    }
    for (const cookie of response.headers.getSetCookie()) result.append("set-cookie", cookie);
    return new Response(response.body, { status: response.status, headers: result });
  } catch {
    return refuse(502, "Backend tidak dapat dihubungi");
  }
}
