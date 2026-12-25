import { detectDamage, forward, notFound } from "@/lib/backend";

/** Model AI bisa lama kalau server sedang sibuk. */
const TIMEOUT_MS = 120_000;

type Context = { params: Promise<{ action: string }> };

export async function POST(request: Request, { params }: Context) {
  const { action } = await params;
  if (action === "detect") return detectDamage(request, TIMEOUT_MS);
  return action === "scan" ? forward(request, "ai/scan", TIMEOUT_MS) : notFound();
}
