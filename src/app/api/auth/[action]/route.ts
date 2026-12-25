import { forward, notFound } from "@/lib/backend";

type Context = { params: Promise<{ action: string }> };

export async function GET(request: Request, { params }: Context) {
  const { action } = await params;
  return action === "me" ? forward(request, "auth/me") : notFound();
}

export async function POST(request: Request, { params }: Context) {
  const { action } = await params;
  return action === "login" || action === "logout" ? forward(request, `auth/${action}`) : notFound();
}
