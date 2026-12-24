const BACKEND_URL = "http://web-ai-scanner-backend:8001/api/auth";

type Context = { params: Promise<{ action: string }> };

async function forward(request: Request, action: string) {
  const headers = new Headers();
  for (const name of ["cookie", "content-type"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  try {
    const response = await fetch(`${BACKEND_URL}/${action}`, {
      method: request.method,
      headers,
      body: request.method === "POST" ? await request.text() : undefined,
      cache: "no-store",
    });
    const result = new Headers({
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    for (const cookie of response.headers.getSetCookie()) {
      result.append("set-cookie", cookie);
    }
    return new Response(await response.text(), {
      status: response.status,
      headers: result,
    });
  } catch {
    return Response.json({ detail: "Backend tidak dapat dihubungi" }, { status: 502 });
  }
}

const notFound = () => Response.json({ detail: "Not found" }, { status: 404 });

export async function GET(request: Request, { params }: Context) {
  const { action } = await params;
  return action === "me" ? forward(request, action) : notFound();
}

export async function POST(request: Request, { params }: Context) {
  const { action } = await params;
  return action === "login" || action === "logout" ? forward(request, action) : notFound();
}
