'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';
import { Maximize2, VideoOff } from 'lucide-react';
import { CameraId, fetchClip, liveUrl } from '@/lib/cameras';

/** Cara halaman mengambil gambar dan mengatur video sebuah kamera. */
export interface PlayerHandle {
  video: HTMLVideoElement;
  /** Jam gambar yang sedang tampil, atau null kalau gambarnya tidak bisa dipercaya. */
  shownAt: () => Date | null;
}
export type Register = (id: CameraId, handle: PlayerHandle | null) => void;

function Frame({ label, badge, message, videoRef, ...events }: {
  label: string;
  badge?: React.ReactNode;
  /** Menutupi video, supaya gambar lama tidak dikira gambar sekarang. */
  message: string | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
} & Pick<React.ComponentProps<'video'>, 'onPlaying' | 'onTimeUpdate' | 'onEnded' | 'onLoadedData'>) {
  const box = useRef<HTMLElement>(null);
  return (
    <figure ref={box} className="relative aspect-video overflow-hidden rounded-[10px] bg-stage">
      <video ref={videoRef} muted playsInline aria-label={`${label} camera`} className="h-full w-full object-contain" {...events} />
      {message && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-stage px-4 text-center text-sm text-white/80">
          <VideoOff className="h-6 w-6" />
          {message}
        </div>
      )}
      <figcaption className="absolute left-2.5 top-2.5 flex items-center gap-2 rounded bg-stage/80 px-2.5 py-1 text-sm font-semibold text-white">
        {label}
        {!message && badge}
      </figcaption>
      <button
        type="button"
        onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen())}
        className="absolute right-2.5 top-2.5 rounded bg-stage/80 p-1.5 text-white hover:bg-stage"
        aria-label={`Full screen, ${label}`}
      >
        <Maximize2 className="h-4 w-4" />
      </button>
    </figure>
  );
}

const RETRY_MS = 3000;
/** Kalau gambar berhenti bergerak selama ini, jangan dianggap live lagi. */
const STALE_MS = 6000;

export function LivePlayer({ id, label, online, register }: { id: CameraId; label: string; online: boolean; register: Register }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const movedAt = useRef(0);
  const [moving, setMoving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !online) return;
    let hls: Hls | null = null;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      if (closed || retry) return;
      setMoving(false);
      retry = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS);
    };

    movedAt.current = Date.now(); // beri waktu untuk mulai
    void import('hls.js')
      .then(({ default: Player }) => {
        if (closed) return;
        if (Player.isSupported()) {
          hls = new Player({ liveSyncDurationCount: 2, liveMaxLatencyDurationCount: 6, backBufferLength: 10 });
          hls.on(Player.Events.ERROR, (_, data) => data.fatal && again());
          hls.loadSource(liveUrl(id));
          hls.attachMedia(video);
        } else {
          video.src = liveUrl(id); // Safari di iPhone memutar HLS sendiri
        }
        video.play().catch(() => {});
      })
      .catch(again);

    register(id, {
      video,
      shownAt: () => (Date.now() - movedAt.current < STALE_MS ? (hls?.playingDate ?? new Date()) : null),
    });
    const watch = setInterval(() => Date.now() - movedAt.current > STALE_MS && again(), 1000);

    return () => {
      closed = true;
      clearTimeout(retry);
      clearInterval(watch);
      register(id, null);
      hls?.destroy();
      video.removeAttribute('src');
      video.load();
      setMoving(false);
    };
  }, [id, online, attempt, register]);

  return (
    <Frame
      label={label}
      videoRef={videoRef}
      message={!online ? 'This camera is not sending video.' : moving ? null : 'Connecting…'}
      badge={<span className="inline-flex items-center gap-1.5 text-xs font-medium"><span className="live-dot h-2 w-2 rounded-full bg-stop text-stop" />Live</span>}
      onTimeUpdate={() => {
        if (!videoRef.current?.currentTime) return;
        movedAt.current = Date.now();
        setMoving(true);
      }}
    />
  );
}

export function ReplayPlayer({ id, label, start, register, onReady, onTime, onEnded }: {
  id: CameraId;
  label: string;
  /** Awal klip, dalam milidetik. */
  start: number;
  register: Register;
  onReady: (video: HTMLVideoElement) => void;
  onTime: (id: CameraId, seconds: number) => void;
  onEnded: (id: CameraId, seconds: number) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [message, setMessage] = useState<string | null>('Loading the recording…');

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const abort = new AbortController();
    let url = '';
    // Jeda singkat supaya mengetik jam tidak memuat klip di setiap ketukan
    const timer = setTimeout(async () => {
      setMessage('Loading the recording…');
      try {
        const blob = await fetchClip(id, start, abort.signal);
        if (abort.signal.aborted) return;
        if (!blob) return setMessage('No recording at this time.');
        url = URL.createObjectURL(blob);
        video.src = url;
      } catch {
        if (!abort.signal.aborted) setMessage('The recording could not be loaded.');
      }
    }, 300);

    return () => {
      abort.abort();
      clearTimeout(timer);
      register(id, null);
      video.removeAttribute('src');
      video.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, start, register]);

  const ready = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setMessage(null);
    register(id, { video, shownAt: () => new Date(start + video.currentTime * 1000) });
    onReady(video);
  }, [id, start, register, onReady]);

  return (
    <Frame
      label={label}
      videoRef={videoRef}
      message={message}
      onLoadedData={ready}
      onTimeUpdate={() => onTime(id, videoRef.current?.currentTime ?? 0)}
      onEnded={() => onEnded(id, videoRef.current?.duration ?? 0)}
    />
  );
}
