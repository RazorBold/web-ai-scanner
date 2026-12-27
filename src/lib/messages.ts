import { SaveError } from "@/lib/inspections";

/* Pesan petugas dan supervisor, serta ringkasan perubahan untuk pembaruan otomatis. */

export interface Contact {
  id: string;
  display_name: string;
  role_code: "SUPERVISOR" | "OPERATOR";
  last_body: string | null;
  last_at: string | null;
  last_mine: boolean | null;
  last_read: boolean | null;
  /** Jenis file kalau pesan terakhirnya berisi lampiran. */
  last_file: string | null;
  last_deleted: boolean | null;
  unread: number;
}

export interface Message {
  id: string;
  mine: boolean;
  /** Kosong kalau pesannya sudah dihapus pengirimnya. */
  body: string;
  deleted: boolean;
  created_at: string;
  read_at: string | null;
  inspection_id: string | null;
  container_number: string | null;
  attachment: Attachment | null;
  /** Pesan yang dibalas. Isinya dipotong. */
  reply_to: { id: string; mine: boolean; deleted: boolean; body: string; media_type: string | null } | null;
}

/** Yang ikut pesan: scan yang dibicarakan dan pesan yang dibalas. */
export interface About {
  inspectionId: string | null;
  replyToId: string | null;
}

export interface Attachment {
  id: string;
  name: string;
  media_type: string;
  size: number;
  /** Hanya untuk gambar. */
  width: number | null;
  height: number | null;
  /** false: isi pesannya hanya nama file. */
  has_caption: boolean;
}

export interface Updates {
  /** Nilainya berganti setiap ada scan yang ditambah atau diubah. */
  scans: string;
  /** Nilainya berganti setiap ada tarif baru. */
  rates: string | null;
  /** Nilainya berganti setiap ada pesan baru, dibaca, atau dihapus. */
  messages: string;
  unread: number;
  /** Jumlah alert yang sudah dibaca akun ini, di perangkat mana pun. */
  read_alerts: number;
  latest: { id: string; sender_id: string; sender_name: string; body: string; created_at: string } | null;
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

const failure = (status: number) => {
  switch (status) {
    case 0: return "The server could not be reached.";
    case 401: return "Your session has ended. Sign in again.";
    case 404: return "The scan or the message you are replying to was not found.";
    case 403: return "You cannot send messages to this person.";
    case 413: return "The file is larger than 15 MB.";
    case 415: return "This file type is not accepted, or the file is damaged. Documents with macros are refused too.";
    case 429: return "You are sending too fast. Wait a minute.";
    default: return `The server returned an error (${status}).`;
  }
};

export async function sendMessage(contactId: string, body: string, about: About) {
  const res = await fetch(`/api/data/messages/${contactId}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ body, inspection_id: about.inspectionId, reply_to_id: about.replyToId }),
  }).catch(() => null);
  if (!res?.ok) throw new SaveError(failure(res?.status ?? 0));
}

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const PHOTO_TYPES = ".jpg,.jpeg,.png,.webp";
export const DOCUMENT_TYPES = ".pdf,.docx,.xlsx,.pptx,.txt,.csv";

/** Alasan file ini tidak bisa dikirim, atau null. Backend tetap memeriksa isinya sendiri. */
export function fileProblem(file: File): string | null {
  const suffix = file.name.includes(".") ? `.${file.name.split(".").pop()!.toLowerCase()}` : "";
  if (!`${PHOTO_TYPES},${DOCUMENT_TYPES}`.split(",").includes(suffix)) {
    return `${file.name} was not added. You can send JPG, PNG, WEBP, PDF, DOCX, XLSX, PPTX, TXT and CSV.`;
  }
  if (file.size > MAX_FILE_BYTES) return `${file.name} was not added. The limit is 15 MB per file.`;
  if (file.size === 0) return `${file.name} was not added. The file is empty.`;
  return null;
}

export const attachmentUrl = (id: string) => `/api/data/messages/files/${id}`;

/** Memakai XMLHttpRequest karena fetch tidak bisa melaporkan berapa persen yang sudah terkirim. */
export function sendFile(contactId: string, file: File, caption: string, about: About, onProgress: (percent: number) => void): Promise<void> {
  const form = new FormData();
  form.append("file", file, file.name);
  form.append("caption", caption);
  if (about.inspectionId) form.append("inspection_id", about.inspectionId);
  if (about.replyToId) form.append("reply_to_id", about.replyToId);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/data/messages/${contactId}/files`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status === 201 ? resolve() : reject(new SaveError(failure(xhr.status))));
    xhr.onerror = () => reject(new SaveError(failure(0)));
    xhr.send(form);
  });
}

/** Menghapus pesan sendiri, untuk pengirim dan penerima. */
export async function deleteMessage(id: string) {
  const res = await fetch(`/api/data/messages/${id}`, { method: "DELETE" }).catch(() => null);
  if (!res?.ok) throw new SaveError(res?.status === 404 ? "The message was not found." : failure(res?.status ?? 0));
}

export const markRead = (contactId: string) => fetch(`/api/data/messages/${contactId}/read`, { method: "POST", headers: BACKGROUND });
