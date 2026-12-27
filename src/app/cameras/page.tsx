'use client';
/* eslint-disable @next/next/no-img-element -- gambar pribadi dari backend; tidak lewat pengoptimal gambar */

import React, { useEffect, useState } from 'react';
import { RefreshCw, VideoOff } from 'lucide-react';
import { ask } from '@/components/Dialog';
import { Box, Chip, Loading, Notice, PageHeader, Tabs, btn, field, type Tone } from '@/components/ui';
import {
  LANES, fetchSetup, pictureUrl, removeCalibration, saveAddress, saveCalibration, saveConditions,
  type CameraSetup, type Point, type Setup,
} from '@/lib/camera-settings';
import { shortTime, type Conditions } from '@/lib/cameras';
import { useSession } from '@/lib/auth';

const REFRESH_MS = 10_000;

const STATE: Record<string, { label: string; tone: Tone }> = {
  live: { label: 'Live', tone: 'ok' },
  unstable: { label: 'Unstable', tone: 'warn' },
  down: { label: 'Down', tone: 'stop' },
  off: { label: 'Not connected', tone: 'idle' },
  unknown: { label: 'Unknown', tone: 'idle' },
};
const CALIBRATION: Record<CameraSetup['calibration'], { label: string; tone: Tone }> = {
  ok: { label: 'Calibrated', tone: 'ok' },
  outdated: { label: 'Needs calibration again', tone: 'warn' },
  none: { label: 'Not calibrated', tone: 'idle' },
};
const CONDITIONS: { id: Conditions; label: string }[] = [
  { id: 'DAYLIGHT', label: 'Daylight' },
  { id: 'GLARE', label: 'Glare' },
  { id: 'RAIN', label: 'Rain' },
  { id: 'NIGHT_IR', label: 'Night IR' },
];
/** Ukuran luar kontainer menurut ISO 668. */
const KNOWN = [
  { label: 'Container width', cm: 244 },
  { label: 'Container height', cm: 259 },
  { label: 'High cube height', cm: 290 },
];
const label = 'mb-1.5 block text-sm font-medium text-ink';
const reason = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

type Run = (change: () => Promise<Setup>, done: string) => Promise<boolean>;

export default function CamerasPage() {
  const session = useSession();
  if (session === undefined) return <Loading label="Loading cameras" />;
  if (!session?.roles.includes('Admin')) return <Notice tone="info">Only an admin can set up cameras.</Notice>;
  return <Cameras />;
}

function Cameras() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [result, setResult] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [lane, setLane] = useState(LANES[0].label);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (busy) return; // jangan menimpa hasil simpan dengan jawaban yang lebih lama
    let here = true;
    const load = () => fetchSetup().then((s) => here && setSetup(s), (e) => here && setResult({ tone: 'error', text: reason(e) }));
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    return () => { here = false; clearInterval(timer); };
  }, [busy]);

  const run: Run = async (change, done) => {
    setBusy(true);
    setResult(null);
    try {
      setSetup(await change());
      setResult({ tone: 'ok', text: done });
      return true;
    } catch (e) {
      setResult({ tone: 'error', text: reason(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Camera setup" description="Connect the gate cameras, match them to the weather, and calibrate damage sizes.">
        <Tabs label="Lane" value={lane} onChange={setLane} items={LANES.map((l) => ({ id: l.label, label: l.label }))} />
      </PageHeader>
      <div className="sticky top-20 z-20 bg-paper empty:hidden">{result && <Notice tone={result.tone}>{result.text}</Notice>}</div>
      {setup && !setup.connected && <Notice tone="warn">The CCTV server cannot be reached. Addresses can be changed once it is running.</Notice>}
      {!setup && !result && <Loading label="Loading cameras" />}
      {setup && (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {LANES.find((l) => l.label === lane)!.cameras.map(({ id, label: name }) => {
            const camera = setup.cameras.find((c) => c.id === id);
            return camera && <CameraCard key={id} camera={camera} name={name} title={`${lane}, ${name.toLowerCase()}`} busy={busy} run={run} />;
          })}
        </div>
      )}
    </div>
  );
}

function CameraCard({ camera, name, title, busy, run }: { camera: CameraSetup; name: string; title: string; busy: boolean; run: Run }) {
  const [open, setOpen] = useState<'address' | 'calibration' | null>(null);
  const [shot, setShot] = useState(1);
  const online = camera.width !== null;
  const state = STATE[camera.state ?? 'unknown'];
  const calibration = CALIBRATION[camera.calibration];
  const toggle = (part: typeof open) => setOpen(open === part ? null : part);

  const removeAddress = async () => {
    if (await ask({ title: `Disconnect the ${title} camera?`, body: 'Live video, recording and automatic scanning stop for this camera. Its calibration is removed too.', confirm: 'Disconnect camera' })) {
      await run(() => saveAddress(camera.id, null), `The ${title} camera is disconnected.`);
    }
  };

  return (
    <Box title={name} action={<><Chip tone={state.tone}>{state.label}</Chip><Chip tone={calibration.tone}>{calibration.label}</Chip></>} bodyClassName="p-4 space-y-4">
      {open === 'calibration'
        ? <Calibrate camera={camera} busy={busy} shot={shot} onRetake={() => setShot((n) => n + 1)} onCancel={() => setOpen(null)}
            onSave={async (line) => { if (await run(() => saveCalibration(camera.id, line), `The ${title} camera is calibrated.`)) setOpen(null); }} />
        : <Picture key={`${camera.id}-${online}`} camera={camera} online={online} shot={shot} alt={`Latest picture from the ${title} camera`} />}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-2">
        <span className="tabular-nums">
          {online ? `${camera.width} × ${camera.height}${camera.codec ? `, ${camera.codec}` : ''}`
            : camera.last_video ? `No video since ${shortTime(camera.last_video)}`
              : camera.address ? 'Connecting. If this stays, check the address, the password and the network.' : 'No address yet'}
        </span>
        {online && open !== 'calibration' && (
          <button type="button" onClick={() => setShot((n) => n + 1)} className={btn.ghost}><RefreshCw className="h-4 w-4" aria-hidden="true" />New picture</button>
        )}
      </div>
      {camera.codec && camera.codec !== 'H264' && (
        <Notice tone="warn">This camera sends {camera.codec}. Many browsers cannot play it, so set the camera to H.264.</Notice>
      )}

      <div>
        <span className={label}>Conditions</span>
        <Tabs label={`Conditions, ${title}`} value={camera.conditions} items={CONDITIONS}
          onChange={(c) => { if (!busy && c !== camera.conditions) void run(() => saveConditions(camera.id, c), `The ${title} camera is set to ${CONDITIONS.find((k) => k.id === c)!.label}.`); }} />
        <p className="mt-1 text-xs text-ink-3">The picture is adjusted this way for the AI only. The saved photo stays as the camera took it.</p>
      </div>

      <div>
        <span className={label}>Address</span>
        <p className="break-all rounded-md bg-yard px-3 py-2 text-sm text-ink-2">{camera.address ?? 'Not set'}</p>
        {camera.address && !camera.set_here && <p className="mt-1 text-xs text-ink-3">Set on the video server. An address saved here replaces it.</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} aria-expanded={open === 'address'} onClick={() => toggle('address')} className={btn.secondary}>{camera.address ? 'Change address' : 'Connect camera'}</button>
        <button type="button" disabled={busy || !online} aria-expanded={open === 'calibration'} onClick={() => toggle('calibration')} className={btn.secondary}>{camera.calibration === 'none' ? 'Calibrate' : 'Calibrate again'}</button>
        {camera.calibration !== 'none' && <button type="button" disabled={busy} onClick={() => run(() => removeCalibration(camera.id), `The calibration of the ${title} camera is removed.`)} className={btn.ghost}>Remove calibration</button>}
        {camera.set_here && <button type="button" disabled={busy} onClick={removeAddress} className={btn.ghost}>Disconnect</button>}
      </div>

      {camera.scene_width_cm !== null && camera.calibrated_at && (
        <p className="text-xs text-ink-3">
          The picture shows {(camera.scene_width_cm / 100).toFixed(2)} m across, measured {shortTime(camera.calibrated_at)}.
          {camera.calibration === 'outdated' && ' The shape of the picture changed since then, so sizes are estimated until you calibrate again.'}
        </p>
      )}
      {open === 'address' && (
        <AddressForm id={camera.id} busy={busy} onSave={async (address, username, password) => {
          if (await run(() => saveAddress(camera.id, address, username, password), `The address of the ${title} camera is saved. The video appears within a few seconds if the camera answers.`)) setOpen(null);
        }} />
      )}
    </Box>
  );
}

function Picture({ camera, online, shot, alt }: { camera: CameraSetup; online: boolean; shot: number; alt: string }) {
  const src = pictureUrl(camera.id, camera.conditions, shot);
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  return (
    <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-[10px] border border-line bg-stage text-sm text-white/80">
      {online && failed !== src && loaded !== src && <span role="status" className="absolute rounded bg-stage/80 px-2.5 py-1">Getting the picture…</span>}
      {online && failed !== src
        ? <img src={src} alt={alt} onLoad={() => setLoaded(src)} onError={() => setFailed(src)} className="h-full w-full object-contain" />
        : <span className="flex flex-col items-center gap-2 px-4 text-center"><VideoOff className="h-6 w-6" aria-hidden="true" />{online ? 'The picture could not be loaded.' : 'No picture'}</span>}
    </div>
  );
}

function AddressForm({ id, busy, onSave }: { id: string; busy: boolean; onSave: (address: string, username: string, password: string) => void }) {
  const [address, setAddress] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  return (
    <form autoComplete="off" className="space-y-3 border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); onSave(address.trim(), username, password); }}>
      <div>
        <label htmlFor={`${id}-address`} className={label}>Camera address (RTSP)</label>
        <input id={`${id}-address`} required spellCheck={false} autoCapitalize="none" maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} aria-describedby={`${id}-address-hint`} className={field} />
        <p id={`${id}-address-hint`} className="mt-1 text-xs text-ink-3">Starts with rtsp:// and comes from whoever manages the CCTV. The server must be able to reach it.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-username`} className={label}>Username</label>
          <input id={`${id}-username`} autoCapitalize="none" spellCheck={false} maxLength={100} value={username} onChange={(e) => setUsername(e.target.value)} className={field} />
        </div>
        <div>
          <label htmlFor={`${id}-password`} className={label}>Password</label>
          <input id={`${id}-password`} type="password" autoComplete="new-password" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
        </div>
      </div>
      <p className="text-xs text-ink-3">Use a camera account that can only watch. The password is kept on the server and never shown again.</p>
      <button type="submit" disabled={busy || !address.trim() || (password !== '' && username === '')} className={btn.primary}>Save address</button>
    </form>
  );
}

/** Dua titik di gambar yang jarak aslinya diketahui. Dari situ dihitung berapa cm lebar yang terlihat. */
function Calibrate({ camera, busy, shot, onRetake, onCancel, onSave }: {
  camera: CameraSetup;
  busy: boolean;
  shot: number;
  onRetake: () => void;
  onCancel: () => void;
  onSave: (line: { start: Point; end: Point; length_cm: number; width: number; height: number }) => void;
}) {
  const [points, setPoints] = useState<Point[]>([]);
  const [length, setLength] = useState('');
  const [size, setSize] = useState<{ src: string; width: number; height: number } | null>(null);
  const src = pictureUrl(camera.id, 'DAYLIGHT', shot);
  const [failed, setFailed] = useState<string | null>(null);
  const loaded = size?.src === src;
  const cm = Number(length);
  const [start, end] = points;

  const mark = (e: React.MouseEvent<HTMLElement>) => {
    if (!loaded) return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = (value: number) => Math.min(100, Math.max(0, value * 100));
    const point = { x: at((e.clientX - box.left) / box.width), y: at((e.clientY - box.top) / box.height) };
    setPoints(points.length === 1 ? [points[0], point] : [point]);
  };

  return (
    <div className="space-y-3">
      <div onClick={mark} className="relative cursor-crosshair select-none overflow-hidden rounded-[10px] border border-line bg-stage">
        <img src={src} alt="Picture to measure on" draggable={false} onError={() => setFailed(src)}
          onLoad={(e) => { setPoints([]); setSize({ src, width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight }); }} className="block min-h-32 w-full" />
        {start && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            {end && <line x1={`${start.x}%`} y1={`${start.y}%`} x2={`${end.x}%`} y2={`${end.y}%`} stroke="#fff" strokeWidth={5} />}
            {end && <line x1={`${start.x}%`} y1={`${start.y}%`} x2={`${end.x}%`} y2={`${end.y}%`} stroke="#e4002b" strokeWidth={2.5} />}
            {points.map((p, i) => <circle key={i} cx={`${p.x}%`} cy={`${p.y}%`} r={6} fill="#e4002b" stroke="#fff" strokeWidth={2} />)}
          </svg>
        )}
      </div>
      {/* Di bawah gambar, supaya gambarnya tidak bergeser saat petunjuknya berganti */}
      <p className="text-sm text-ink-2">
        {failed === src ? 'The picture could not be loaded. Take a new one.'
          : !loaded ? 'Loading the picture…'
            : points.length === 0 ? 'Click one end of something whose real length you know, such as the side edge of a container.'
              : points.length === 1 ? 'Now click the other end.'
                : 'Enter the real length of the line. Click the picture to draw it again.'}
      </p>
      <div>
        <label htmlFor={`${camera.id}-length`} className={label}>Real length, cm</label>
        <div className="flex flex-wrap gap-2">
          <input id={`${camera.id}-length`} type="number" min={5} max={2000} step="any" value={length} onChange={(e) => setLength(e.target.value)} className={`${field} max-w-32`} />
          {KNOWN.map((k) => <button key={k.cm} type="button" onClick={() => setLength(String(k.cm))} className={btn.ghost}>{k.label}, {k.cm}</button>)}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !loaded || !end || !(cm >= 5 && cm <= 2000)} onClick={() => size && onSave({ start, end, length_cm: cm, width: size.width, height: size.height })} className={btn.primary}>Save calibration</button>
        <button type="button" onClick={onRetake} className={btn.secondary}>New picture</button>
        <button type="button" onClick={onCancel} className={btn.ghost}>Cancel</button>
      </div>
      <p className="text-xs text-ink-3">Measure on the container surface. Sizes further away or closer by are less exact.</p>
    </div>
  );
}
