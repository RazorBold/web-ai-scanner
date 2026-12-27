import { CAMERAS, type CameraId, type CameraInfo, type Conditions } from '@/lib/cameras';
import { SaveError } from '@/lib/inspections';

/* Setelan kamera gate. Hanya admin yang bisa membaca dan mengubahnya; backend memeriksanya lagi. */

export type SetupId = CameraId | `entry_${CameraId}`;

export interface CameraSetup {
  id: SetupId;
  /** Null kalau server video tidak dapat dihubungi. */
  state: CameraInfo['state'] | null;
  last_video: string | null;
  width: number | null;
  height: number | null;
  codec: string | null;
  /** Tanpa username dan password: keduanya tidak pernah dikirim balik ke browser. */
  address: string | null;
  /** False kalau alamatnya diisi langsung di server video. */
  set_here: boolean;
  conditions: Conditions;
  /** outdated: bentuk gambarnya berubah sejak dikalibrasi. */
  calibration: 'none' | 'ok' | 'outdated';
  scene_width_cm: number | null;
  calibrated_at: string | null;
}

export interface Setup {
  /** Server video dapat dihubungi. */
  connected: boolean;
  cameras: CameraSetup[];
}

export const LANES: { label: string; cameras: { id: SetupId; label: string }[] }[] = [
  { label: 'Exit lane', cameras: CAMERAS.map(({ id, label }) => ({ id, label })) },
  { label: 'Entry lane', cameras: CAMERAS.map(({ id, label }) => ({ id: `entry_${id}` as const, label })) },
];

export interface Point { x: number; y: number }

const FAILURE: Record<number, string> = {
  401: 'Your session has ended. Sign in again.',
  403: 'Only an admin can set up cameras.',
  409: 'This address was set on the video server, so it can only be removed there.',
  422: 'Check what you entered. The address starts with rtsp:// and has no spaces. Put the username and password in their own fields.',
  503: 'The CCTV server cannot be reached, so nothing was changed. Try again when it is running.',
};

async function call(path: string, method = 'GET', body?: unknown): Promise<Setup> {
  const res = await fetch(`/api/data/camera-settings${path}`, {
    method,
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  if (!res?.ok) throw new SaveError(res ? (FAILURE[res.status] ?? `The server returned an error (${res.status}).`) : 'The server could not be reached.');
  return res.json();
}

/* Setiap perubahan mengembalikan setelan semua kamera yang terbaru. */
export const fetchSetup = () => call('');
export const saveAddress = (id: SetupId, address: string | null, username = '', password = '') =>
  call(`/${id}/address`, 'POST', { address, username, password });
export const saveConditions = (id: SetupId, conditions: Conditions) => call(`/${id}/conditions`, 'POST', { conditions });
export const saveCalibration = (id: SetupId, line: { start: Point; end: Point; length_cm: number; width: number; height: number }) =>
  call(`/${id}/calibration`, 'POST', line);
export const removeCalibration = (id: SetupId) => call(`/${id}/calibration`, 'DELETE');

/** Satu gambar terbaru. `shot` diganti supaya browser mengambil gambar baru. */
export const pictureUrl = (id: SetupId, conditions: Conditions, shot: number) =>
  `/api/data/camera-settings/${id}/picture?conditions=${conditions}&shot=${shot}`;
