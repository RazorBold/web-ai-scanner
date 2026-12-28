'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { ImageFrame } from '@/components/ImageFrame';
import { LivePlayer, PlayerHandle, ReplayPlayer } from '@/components/CameraPlayer';
import { SIDES } from '@/lib/damage-review';
import type { ContainerSide } from '@/types/cdd';
import { CAMERAS, CLIP_SECONDS, CameraId, CameraInfo, CameraStatus, Recording, fetchRecordings, grabFrame, setShots, shortTime } from '@/lib/cameras';
import { Box, Chip, ContainerMark, Empty, Notice, PageHeader, RiskChip, StatusTag, Tabs, btn, field, panel, table, type Tone } from '@/components/ui';

const SIDE_LABEL = { LEFT: 'Left side', TOP: 'Roof', RIGHT: 'Right side', REAR: 'Rear end' };
const RECORDINGS_MS = 30_000;
const DAY_MS = 86_400_000;
/** Putar ulang dari sebuah scan dimulai sedikit sebelum gambarnya diambil. */
const LEAD_MS = 5000;

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0);
/** Rekaman beberapa detik terakhir belum selesai ditulis. */
const notAfterNow = (time: number) => Math.min(time, Date.now() - LEAD_MS);
const clock = (time: number) => new Date(time).toLocaleTimeString('en-GB');
/** Bentuk yang dipakai input tanggal dan jam, menurut jam setempat. */
const inputValue = (time: number) => new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 19);

export default function CctvPage() {
  return (
    <Suspense fallback={null}>
      <FromUrl />
    </Suspense>
  );
}

/** `?at=` membuka putar ulang pada jam sebuah scan. */
function FromUrl() {
  const at = Date.parse(useSearchParams().get('at') ?? '');
  return <Cctv key={at} at={Number.isNaN(at) ? null : at} />;
}

function Cctv({ at }: { at: number | null }) {
  const router = useRouter();
  const { cameras: status, inspections, setActiveInspectionId, setActiveSide, activeViewMode, setActiveViewMode } = useScanner();
  const scans = inspections.filter((i) => i.source === 'Gate CCTV').slice(0, 10);

  const [mode, setMode] = useState<'live' | 'replay'>(at === null ? 'live' : 'replay');
  const [start, setStart] = useState(() => (at ?? Date.now() - CLIP_SECONDS * 1000) - LEAD_MS);
  const [taking, setTaking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const players = useRef(new Map<CameraId, PlayerHandle>());

  const register = useCallback((id: CameraId, handle: PlayerHandle | null) => {
    if (handle) players.current.set(id, handle);
    else players.current.delete(id);
  }, []);

  const replay = (time: number) => {
    setStart(time - LEAD_MS);
    setMode('replay');
    setProblem(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const takePictures = async () => {
    setTaking(true);
    setProblem(null);
    try {
      // Semua gambar diambil dulu bersamaan, baru diproses
      const shots = CAMERAS.flatMap(({ id, side }) => {
        const player = players.current.get(id);
        const time = player?.shownAt();
        if (!player || !time || !player.video.videoWidth) return [];
        return [{ side, time, file: grabFrame(player.video, `cctv-${id}`) }];
      });
      if (shots.length === 0) {
        setProblem('No camera is showing a picture right now.');
        return;
      }
      const files = await Promise.all(shots.map((s) => s.file));
      setShots({ takenAt: shots[0].time, photos: Object.fromEntries(shots.map((s, i) => [s.side, files[i]])) });
      router.push('/scan');
    } catch {
      setProblem('The pictures could not be taken. Try again.');
    } finally {
      setTaking(false);
    }
  };

  const [rates, setRates] = useState<Partial<Record<CameraId, number | null>>>({});
  const onFrameRate = useCallback((id: CameraId, rate: number | null) => setRates((prev) => ({ ...prev, [id]: rate })), []);

  const inspect = (side: ContainerSide) => {
    setActiveSide(side);
    if (activeViewMode === 'quad') setActiveViewMode('markers'); // tampilan empat sisi tidak menonjolkan satu sisi
    router.push('/inspection');
  };

  return (
    <div className="space-y-5">
      <PageHeader title="CCTV" description="Watch the gate, take pictures for an inspection, or replay what was recorded.">
        {status?.connected && (
          <>
            <Tabs
              label="Video"
              value={mode}
              onChange={(m) => { setMode(m); setProblem(null); }}
              items={[{ id: 'live', label: 'Live' }, { id: 'replay', label: 'Replay' }]}
            />
            <button type="button" onClick={takePictures} disabled={taking} className={btn.primary}>
              <Camera className="h-4 w-4" />
              Take pictures
            </button>
          </>
        )}
      </PageHeader>

      {status?.connected && (
        <p className="text-sm text-ink-2">
          {status.scanning
            ? 'Automatic scanning is on. Containers that pass are checked and saved by themselves, then wait for a supervisor.'
            : 'Automatic scanning is off. Use Take pictures when a container passes.'}
        </p>
      )}
      {problem && <Notice tone="error">{problem}</Notice>}

      {status === null && <div className={`${panel} px-6 py-14 text-center text-sm text-ink-2`}>Looking for the cameras…</div>}
      {status && !status.connected && (
        <Empty title="The gate CCTV is not connected" action={<Link href="/scan" className={btn.primary}>Upload photos</Link>}>
          The video appears here by itself once it is. Until then, add container photos by hand.
        </Empty>
      )}
      {status?.connected && mode === 'live' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {CAMERAS.map((c) => {
            const camera = status.cameras.find((s) => s.id === c.id);
            const rate = rates[c.id];
            return (
              <div key={c.id} className="space-y-2">
                <LivePlayer id={c.id} label={c.label} camera={camera} register={register} onFrameRate={onFrameRate} />
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
                  <span className="text-ink-2 tabular-nums">
                    {camera?.online && camera.width
                      ? `${camera.width} × ${camera.height}, ${rate ? `${Math.round(rate)} fps` : 'measuring frame rate'}`
                      : 'No signal'}
                    {camera?.state === 'unstable' && (
                      <span className="block text-signal-700">
                        {camera.online
                          ? `Lost the video ${camera.drops === 1 ? 'once' : `${camera.drops} times`} in the last 10 minutes`
                          : 'The video just stopped'}
                      </span>
                    )}
                  </span>
                  <button type="button" onClick={() => inspect(c.side)} className={btn.ghost}>
                    View this angle in the inspection
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {status?.connected && mode === 'replay' && <Replay start={start} setStart={(time) => { setStart(time); setProblem(null); }} register={register} />}

      {status && <CameraTable status={status} rates={mode === 'live' ? rates : {}} />}

      {scans.length > 0 && <h2 className="font-display text-xl font-semibold text-ink pt-2">Scans from the CCTV</h2>}
      {scans.map((scan) => (
        <section key={scan.id} className={`${panel} p-4 space-y-3 fade-in`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <ContainerMark id={scan.containerId} size="md" />
              <span className="text-sm text-ink-2">{scan.stage}, {scan.gateName}, {scan.surveyDate}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <RiskChip risk={scan.riskLevel} />
              <StatusTag status={scan.status} />
              {status?.connected && (
                <button type="button" onClick={() => replay(Date.parse(scan.surveyedAt))} className={btn.secondary}>Replay</button>
              )}
              <button type="button" onClick={() => { setActiveInspectionId(scan.id); router.push('/inspection'); }} className={btn.secondary}>Open scan</button>
            </div>
          </div>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            {SIDES.filter((side) => scan.captures[side].imageUrl).map((side) => (
              <figure key={side} className="min-w-0 space-y-1">
                <ImageFrame src={scan.captures[side].imageUrl} alt={SIDE_LABEL[side]} maxRatio={16 / 9} width={scan.captures[side].width} height={scan.captures[side].height} />
                <figcaption className="text-sm text-ink-3">{SIDE_LABEL[side]}, {scan.captures[side].defects.length} {scan.captures[side].defects.length === 1 ? 'finding' : 'findings'}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

const STATE: Record<CameraInfo['state'], { label: string; tone: Tone }> = {
  live: { label: 'Live', tone: 'ok' },
  unstable: { label: 'Unstable', tone: 'warn' },
  down: { label: 'Down', tone: 'stop' },
  off: { label: 'Not connected yet', tone: 'idle' },
};

/** Keadaan setiap kamera. Alamat dan kalibrasinya diatur admin di halaman Camera setup. */
function CameraTable({ status, rates }: { status: CameraStatus; rates: Partial<Record<CameraId, number | null>> }) {
  return (
    <Box title="Cameras" bodyClassName="p-0">
      <div className={table.wrap}>
        <table className={table.base}>
          <thead className={table.head}>
            <tr>
              <th>Location</th>
              <th>Connection</th>
              <th>Resolution</th>
              <th>Frame rate</th>
              <th>Lost video, last 10 minutes</th>
              <th>Last video</th>
              <th>Calibration</th>
            </tr>
          </thead>
          <tbody className={table.body}>
            {CAMERAS.map(({ id, label }) => {
              const camera = status.cameras.find((c) => c.id === id);
              const state = status.connected && camera ? STATE[camera.state] : { label: 'Unknown', tone: 'idle' as Tone };
              const rate = rates[id];
              return (
                <tr key={id} className="whitespace-nowrap">
                  <td className="font-semibold">{label}</td>
                  <td><Chip tone={state.tone}>{state.label}</Chip></td>
                  <td className="tabular-nums">{camera?.online && camera.width ? `${camera.width} × ${camera.height}` : <Unknown />}</td>
                  <td className="tabular-nums">{camera?.online && rate ? `${Math.round(rate)} fps` : <Unknown />}</td>
                  <td className="tabular-nums">{camera && status.connected && camera.state !== 'off' ? camera.drops : <Unknown />}</td>
                  <td>{camera?.online ? 'Now' : camera?.last_video ? shortTime(camera.last_video) : <Unknown />}</td>
                  <td>{camera?.scene_width_cm ? <Chip tone="ok">Calibrated</Chip> : <span className="text-ink-3">Not calibrated</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-4 py-3 text-sm text-ink-3">
        An admin connects and calibrates the cameras in Camera setup. Without calibration, damage sizes are estimated from
        the container type.
      </p>
    </Box>
  );
}

const Unknown = () => <span className="text-ink-3">Unknown</span>;

function Replay({ start, setStart, register }: {
  start: number;
  setStart: (time: number) => void;
  register: (id: CameraId, handle: PlayerHandle | null) => void;
}) {
  const [playing, setPlaying] = useState(true);
  const [position, setPosition] = useState(0);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const videos = useRef(new Map<CameraId, HTMLVideoElement>());
  const now = useRef({ playing: true, position: 0 });
  const day = startOfDay(start);

  useEffect(() => {
    let closed = false;
    const load = async () => {
      const found = await Promise.all(
        CAMERAS.map((c) => fetchRecordings(c.id, new Date(day), new Date(day + DAY_MS)).catch(() => [])),
      );
      if (!closed) setRecordings(found.flat());
    };
    void load();
    const timer = setInterval(load, RECORDINGS_MS);
    return () => {
      closed = true;
      clearInterval(timer);
    };
  }, [day]);

  const track = useCallback((id: CameraId, handle: PlayerHandle | null) => {
    if (handle) videos.current.set(id, handle.video);
    else videos.current.delete(id);
    register(id, handle);
  }, [register]);

  // Kamera yang selesai dimuat belakangan menyusul ke posisi yang sama
  const ready = useCallback((video: HTMLVideoElement) => {
    video.currentTime = Math.min(now.current.position, video.duration);
    if (now.current.playing) video.play().catch(() => {});
  }, []);

  /** Satu kamera menjadi patokan waktu untuk semuanya. */
  const leads = (id: CameraId) => CAMERAS.find((c) => videos.current.has(c.id))?.id === id;

  const go = (time: number) => {
    const offset = (time - start) / 1000;
    if (offset >= 0 && [...videos.current.values()].some((v) => offset < v.duration)) {
      now.current.position = offset;
      setPosition(offset);
      videos.current.forEach((v) => {
        v.currentTime = Math.min(offset, v.duration);
        if (now.current.playing) v.play().catch(() => {});
      });
      return;
    }
    now.current.position = 0;
    setPosition(0);
    setStart(notAfterNow(time));
  };

  const toggle = () => {
    const next = !playing;
    now.current.playing = next;
    setPlaying(next);
    videos.current.forEach((v) => (next ? v.play().catch(() => {}) : v.pause()));
  };

  const shown = start + position * 1000;
  const percent = (time: number) => ((time - day) / DAY_MS) * 100;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {CAMERAS.map((c) => (
          <ReplayPlayer
            key={c.id}
            id={c.id}
            label={c.label}
            start={start}
            register={track}
            onReady={ready}
            onTime={(id, seconds) => {
              if (!leads(id)) return;
              now.current.position = seconds;
              setPosition(seconds);
            }}
            onEnded={(id, seconds) => {
              // Lanjut ke klip berikutnya, kecuali sudah sampai saat ini
              if (leads(id) && now.current.playing && start + seconds * 1000 <= notAfterNow(Infinity)) go(start + seconds * 1000);
            }}
          />
        ))}
      </div>

      <div className={`${panel} p-4 space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => go(shown - 10_000)} className={btn.secondary}><RotateCcw className="h-4 w-4" />10 seconds</button>
          <button type="button" onClick={toggle} className={btn.primary}>
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" onClick={() => go(shown + 10_000)} className={btn.secondary}>10 seconds<RotateCw className="h-4 w-4" /></button>
          <output className="ml-2 font-display text-2xl font-semibold tabular-nums text-ink" aria-label="Time shown">{clock(shown)}</output>
          <label className="flex items-center gap-2 whitespace-nowrap text-sm text-ink-2 sm:ml-auto">
            Go to
            <input
              type="datetime-local"
              step={1}
              key={start}
              defaultValue={inputValue(start)}
              onChange={(e) => {
                const time = Date.parse(e.target.value);
                if (!Number.isNaN(time)) go(time);
              }}
              className={field}
            />
          </label>
        </div>

        <button
          type="button"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            go(day + ((e.clientX - box.left) / box.width) * DAY_MS);
          }}
          className="relative block h-8 w-full overflow-hidden rounded bg-yard"
          aria-label="Recorded times on this day. Click to jump to a time."
        >
          {recordings.map((r, i) => (
            <span key={i} className="absolute inset-y-0 bg-harbor/50" style={{ left: `${percent(r.start)}%`, width: `max(2px, ${percent(r.end) - percent(r.start)}%)` }} />
          ))}
          <span className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: `${percent(shown)}%` }} />
        </button>
        <div className="flex justify-between text-xs text-ink-3" aria-hidden>
          {['00:00', '06:00', '12:00', '18:00', '24:00'].map((t) => <span key={t}>{t}</span>)}
        </div>
        <p className="text-sm text-ink-3">
          {recordings.length ? 'The coloured parts of the bar were recorded.' : 'Nothing was recorded on this day.'}
        </p>
      </div>
    </div>
  );
}
