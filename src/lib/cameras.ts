import { BACKGROUND, SessionEnded } from "@/lib/messages";
import type { ContainerSide } from "@/types/cdd";

/* CCTV gate: status kamera, rekaman, dan gambar yang diambil untuk diperiksa. */

export type CameraId = "rear" | "left" | "right" | "top";

export const CAMERAS: { id: CameraId; side: ContainerSide; label: string }[] = [
  { id: "rear", side: "REAR", label: "Rear end" },
  { id: "left", side: "LEFT", label: "Left side" },
  { id: "right", side: "RIGHT", label: "Right side" },
  { id: "top", side: "TOP", label: "Roof" },
];

/** Panjang satu klip putar ulang. Klip berikutnya dimuat sendiri. */
export const CLIP_SECONDS = 60;

export interface CameraStatus {
  connected: boolean;
  /** Pemindai otomatis sedang berjalan. */
  scanning: boolean;
  cameras: CameraInfo[];
}

export interface CameraInfo {
  id: CameraId;
  online: boolean;
  /** unstable: sempat putus. down: mati padahal terpasang. off: belum pernah dipasang. */
  state: "live" | "unstable" | "down" | "off";
  /** Berapa kali putus dalam 10 menit terakhir. */
  drops: number;
  width: number | null;
  height: number | null;
  /** Kapan terakhir mengirim video, untuk kamera yang mati. */
  last_video: string | null;
  /** Diatur admin di halaman Cameras. Selain DAYLIGHT, gambarnya diolah dulu sebelum dibaca AI. */
  conditions: Conditions;
  /** Null kalau belum dikalibrasi, atau kalibrasinya tidak cocok lagi dengan gambarnya. */
  scene_width_cm: number | null;
}

export type Conditions = "DAYLIGHT" | "GLARE" | "RAIN" | "NIGHT_IR";

/** Akun ini tidak boleh menonton CCTV. */
export class NoCctvAccess extends Error {}

/** Masalah kamera yang masih berlangsung. Hilang sendiri setelah kameranya pulih. */
export interface CameraProblem {
  id: string;
  title: string;
  detail: string;
}

export const shortTime = (value: string) =>
  new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function cameraProblems(status: CameraStatus | null): CameraProblem[] {
  if (!status) return [];
  if (!status.connected) {
    return [{ id: "camera-server", title: "The CCTV server cannot be reached", detail: "Live video and recording are not available." }];
  }
  return status.cameras.filter((c) => c.state === "down").map((c) => ({
    id: `camera-${c.id}`,
    title: `${CAMERAS.find((k) => k.id === c.id)?.label} camera is down`,
    detail: c.last_video ? `No video since ${shortTime(c.last_video)}.` : "No video in the last 24 hours.",
  }));
}

/** Rentang waktu yang ada rekamannya, dalam milidetik. */
export interface Recording {
  start: number;
  end: number;
}

async function get(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`/api/data/cameras${path}`, { cache: "no-store", ...init });
  if (res.status === 401) throw new SessionEnded();
  return res;
}

export const liveUrl = (id: CameraId) => `/api/data/cameras/${id}/live/index.m3u8`;

export async function fetchCameras(): Promise<CameraStatus> {
  const res = await get("", { headers: BACKGROUND });
  if (res.status === 403) throw new NoCctvAccess();
  if (!res.ok) throw new Error(`Status kamera gagal dimuat (${res.status})`);
  return res.json();
}

export async function fetchRecordings(id: CameraId, from: Date, to: Date): Promise<Recording[]> {
  const query = new URLSearchParams({ start: from.toISOString(), end: to.toISOString() });
  const res = await get(`/${id}/recordings?${query}`, { headers: BACKGROUND });
  if (!res.ok) throw new Error(`Daftar rekaman gagal dimuat (${res.status})`);
  const rows = (await res.json()) as { start: string; duration: number }[];
  return rows.map((r) => {
    const start = Date.parse(r.start);
    return { start, end: start + r.duration * 1000 };
  });
}

/** Klip rekaman, atau null kalau kamera itu tidak merekam pada waktu tersebut. */
export async function fetchClip(id: CameraId, start: number, signal: AbortSignal): Promise<Blob | null> {
  const query = new URLSearchParams({ start: new Date(start).toISOString(), duration: String(CLIP_SECONDS) });
  const res = await get(`/${id}/clip?${query}`, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Rekaman gagal dimuat (${res.status})`);
  return res.blob();
}

/** Ambil gambar yang sedang tampil di video, dengan ukuran asli kameranya. */
export function grabFrame(video: HTMLVideoElement, name: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d")!.drawImage(video, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(new File([blob], `${name}.jpg`, { type: "image/jpeg" })) : reject(new Error("Gambar gagal diambil"))),
      "image/jpeg",
      0.92,
    ),
  );
}

/* Gambar dititipkan di sini saat pindah dari halaman CCTV ke halaman pemeriksaan. */

export interface Shots {
  key: number;
  /** Jam kejadian menurut kamera, bukan jam tombol ditekan. */
  takenAt: Date;
  photos: Partial<Record<ContainerSide, File>>;
}

let shots: Shots | null = null;
const listeners = new Set<() => void>();

export const getShots = () => shots;
export const subscribeShots = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export function setShots(next: Omit<Shots, "key"> | null) {
  shots = next && { ...next, key: Date.now() };
  listeners.forEach((listener) => listener());
}
