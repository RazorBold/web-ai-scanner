import { forward, notFound } from "@/lib/backend";

/** Model AI bisa lama kalau server sedang sibuk. */
const TIMEOUT_MS = 120_000;

type Context = { params: Promise<{ action: string }> };

export async function POST(request: Request, { params }: Context) {
  const { action } = await params;
  return action === "scan" || action === "detect" ? forward(request, `ai/${action}`, TIMEOUT_MS) : notFound();
}
