const BACKEND_URL = "http://web-ai-scanner-backend:8001/api";

// Hanya alamat ini yang boleh diteruskan ke backend
const ID = "[0-9a-f-]{36}";
const ALLOWED = {
  GET: new RegExp(`^(inspections|updates|messages(/${ID})?|files/${ID})$`),
  POST: new RegExp(`^(inspections|files|inspections/${ID}/(status|defects)|messages/${ID}(/read)?)$`),
  PATCH: new RegExp(`^inspections/${ID}(/defects/${ID})?$`),
  DELETE: new RegExp(`^inspections/${ID}/defects/${ID}$`),
};

type Context = { params: Promise<{ path: string[] }> };

async function forward(request: Request, { params }: Context, method: keyof typeof ALLOWED) {
  const path = (await params).path.join("/");
  if (!ALLOWED[method].test(path)) {
    return Response.json({ detail: "Not found" }, { status: 404 });
  }

  // Teruskan cookie login dan jenis isi kiriman
  const headers = new Headers();
  for (const name of ["cookie", "content-type", "x-background"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  try {
    const response = await fetch(`${BACKEND_URL}/${path}`, {
      method,
      headers,
      body: method === "POST" || method === "PATCH" ? await request.arrayBuffer() : undefined,
      cache: "no-store",
    });
    return new Response(response.body, {
      status: response.status,
      headers: {
        "content-type": response.headers.get("content-type") ?? "application/json",
        "cache-control": response.headers.get("cache-control") ?? "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return Response.json({ detail: "Backend tidak dapat dihubungi" }, { status: 502 });
  }
}

export async function GET(request: Request, context: Context) {
  return forward(request, context, "GET");
}

export async function POST(request: Request, context: Context) {
  return forward(request, context, "POST");
}

export async function PATCH(request: Request, context: Context) {
  return forward(request, context, "PATCH");
}

export async function DELETE(request: Request, context: Context) {
  return forward(request, context, "DELETE");
}
