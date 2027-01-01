/* Penghubung ke FastAPI. Hanya dipakai route handler, tidak pernah sampai ke browser. */

/** Nama container di server. Untuk mencoba dari laptop, isi BACKEND_URL di .env.local. */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://web-ai-scanner-backend:8001/api";

/** Damage-API untuk karat, penyok, lubang, dan goresan. */
const DAMAGE_API_URL = process.env.DAMAGE_API_URL ?? "http://damage-api:4446";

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

export const forward = (request: Request, path: string, timeoutMs?: number) =>
  send(request, `${BACKEND_URL}/${path}`, "Backend", timeoutMs);

/**
 * Deteksi karat, penyok, lubang, dan goresan. Damage-API butuh sisi, model, dan sudut kontainer, yang tidak diteruskan
 * /api/ai/detect di backend, jadi dipanggil langsung. Hak akses tetap ditanyakan ke backend.
 */
export async function detectDamage(request: Request, timeoutMs: number): Promise<Response> {
  const refused = problem(request);
  if (refused) return refused;
  let me: Response;
  try {
    me = await fetch(`${BACKEND_URL}/auth/me`, {
      headers: { cookie: request.headers.get("cookie") ?? "" }, cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return refuse(502, "Backend tidak dapat dihubungi");
  }
  if (!me.ok) return refuse(me.status, "Belum login");
  const { grants } = (await me.json()) as { grants: { role_code: string }[] };
  if (!grants.some((g) => g.role_code === "SUPERVISOR" || g.role_code === "OPERATOR")) return refuse(403, "Akun ini tidak boleh melakukan scan");
  return send(request, `${DAMAGE_API_URL}/detect`, "Damage-API", timeoutMs, false);
}

async function send(request: Request, url: string, service: string, timeoutMs?: number, withCookie = true): Promise<Response> {
  const refused = problem(request);
  if (refused) return refused;

  const headers = new Headers();
  for (const name of ["cookie", "content-type", "x-background"]) {
    const value = request.headers.get(name);
    if (value && (withCookie || name !== "cookie")) headers.set(name, value);
  }
  const signals = [request.signal]; // berhenti kalau penggunanya pergi, misalnya menutup video
  if (timeoutMs) signals.push(AbortSignal.timeout(timeoutMs));

  try {
    const response = await fetch(url, {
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
    return refuse(502, `${service} tidak dapat dihubungi`);
  }
}
