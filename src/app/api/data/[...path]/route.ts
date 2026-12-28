import { forward, notFound } from "@/lib/backend";

// Hanya alamat ini yang boleh diteruskan ke backend
const ID = "[0-9a-f-]{36}";
const CAMERA = "cameras(/(rear|left|right|top)/(recordings|clip|live/[A-Za-z0-9_]+\\.(m3u8|mp4)))?";
const SETTINGS = "camera-settings/(entry_)?(rear|left|right|top)";
const ALLOWED: Record<string, RegExp> = {
  GET: new RegExp(`^(${CAMERA}|camera-settings|${SETTINGS}/picture|inspections|updates|alerts|rates|accounts|messages(/${ID}|/files/${ID})?|files/${ID})$`),
  POST: new RegExp(`^(${SETTINGS}/(address|conditions|calibration)|inspections|files|alerts|rates|accounts(/${ID}/(status|password))?|inspections/${ID}/(status|defects)|messages/${ID}(/read|/files)?)$`),
  PATCH: new RegExp(`^inspections/${ID}(/defects/${ID})?$`),
  DELETE: new RegExp(`^(${SETTINGS}/calibration|inspections|inspections/${ID}/defects|messages)/${ID}$`),
};

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: Request, { params }: Context) {
  const path = (await params).path.join("/");
  if (!ALLOWED[request.method]?.test(path)) return notFound();
  // Hanya CCTV yang memakai pilihan di alamat, misalnya waktu rekaman
  const search = /^camera(s|-settings)\//.test(path) ? new URL(request.url).search : "";
  return forward(request, `${path}${search}`);
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
