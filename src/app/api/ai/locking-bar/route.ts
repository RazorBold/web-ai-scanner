import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL = "http://web-ai-scanner-backend:8001";

export async function POST(request: NextRequest) {
    try {
        const formData = await request.formData();
        const file = formData.get("file");

        if (!(file instanceof File)) {
            return NextResponse.json(
                { detail: "File gambar wajib dikirim" },
                { status: 400 },
            );
        }

        const backendForm = new FormData();
        backendForm.append("file", file, file.name);

        const response = await fetch(`${BACKEND_URL}/api/ai/locking-bar`, {
            method: "POST",
            body: backendForm,
            signal: AbortSignal.timeout(120_000),
        });

        const result = await response.text();

        return new NextResponse(result, {
            status: response.status,
            headers: {
                "Content-Type":
                    response.headers.get("content-type") ??
                    "application/json",
            },
        });
    } catch (error) {
        console.error("Locking bar proxy error:", error);

        return NextResponse.json(
            { detail: "Gagal menghubungi backend cek tiang pintu" },
            { status: 502 },
        );
    }
}
