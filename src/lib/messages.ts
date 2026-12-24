import { SaveError } from "@/lib/inspections";

/* Pesan petugas dan supervisor, serta ringkasan perubahan untuk pembaruan otomatis. */

export interface Contact {
  id: string;
  display_name: string;
  role_code: "SUPERVISOR" | "OPERATOR";
  last_body: string | null;
  last_at: string | null;
  last_mine: boolean | null;
  unread: number;
}

export interface Message {
  id: string;
  mine: boolean;
  body: string;
  created_at: string;
  read_at: string | null;
  inspection_id: string | null;
  container_number: string | null;
}

export interface Updates {
  /** Nilainya berganti setiap ada scan yang ditambah atau diubah. */
  scans: string;
  /** Nilainya berganti setiap ada pesan baru atau pesan dibaca. */
  messages: string;
  unread: number;
  latest: { id: string; sender_id: string; sender_name: string; body: string } | null;
}

/** Login sudah berakhir, jadi pembaruan otomatis harus berhenti. */
export class SessionEnded extends Error {}

/** Penanda untuk backend: permintaan otomatis, tidak memperpanjang masa login. */
export const BACKGROUND = { "x-background": "1" };

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api/data/${path}`, { cache: "no-store", headers: BACKGROUND });
  if (res.status === 401) throw new SessionEnded();
  if (!res.ok) throw new Error(`Gagal memuat ${path} (${res.status})`);
  return res.json();
}

export const fetchUpdates = () => get<Updates>("updates");
export const fetchContacts = () => get<Contact[]>("messages");
export const fetchConversation = (contactId: string) => get<Message[]>(`messages/${contactId}`);

export async function sendMessage(contactId: string, body: string, inspectionId: string | null) {
  const res = await fetch(`/api/data/messages/${contactId}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ body, inspection_id: inspectionId }),
  }).catch(() => null);
  if (!res) throw new SaveError("The server could not be reached.");
  if (res.status === 401) throw new SaveError("Your session has ended. Sign in again.");
  if (!res.ok) throw new SaveError(`The server returned an error (${res.status}).`);
}

export const markRead = (contactId: string) => fetch(`/api/data/messages/${contactId}/read`, { method: "POST", headers: BACKGROUND });
