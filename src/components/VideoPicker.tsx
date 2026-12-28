'use client';

import React, { useRef, useState } from 'react';
import { Loader2, ScanLine, StepBack, StepForward } from 'lucide-react';
import { btn } from '@/components/ui';
import { grabFrame } from '@/lib/cameras';

const STEP = 0.1;
/** How far around the paused moment to look for a sharper picture, in seconds. */
const NEARBY = 0.6;

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The video did not respond. Try again.')), 5000);
    video.addEventListener('seeked', () => { clearTimeout(timer); resolve(); }, { once: true });
    video.currentTime = time;
  });
}

/** Variance of the Laplacian on a small grey copy: higher means less motion blur. */
function sharpness(video: HTMLVideoElement, canvas: HTMLCanvasElement): number {
  const w = (canvas.width = 480);
  const h = (canvas.height = Math.max(3, Math.round((480 * video.videoHeight) / video.videoWidth)));
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(video, 0, 0, w, h);
  const { data } = context.getImageData(0, 0, w, h);
  const grey = new Float32Array(w * h);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  let sum = 0;
  let squares = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const edge = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
      sum += edge;
      squares += edge * edge;
    }
  }
  const n = (w - 2) * (h - 2);
  return squares / n - (sum / n) ** 2;
}

/** Plays a video from this computer and hands over one picture from it. The video itself is not uploaded. */
export function VideoPicker({ url, name, start, sideLabel, onPick, onUnreadable }: {
  url: string;
  name: string;
  /** Where to continue, so the next side starts at the same moment. */
  start: number;
  sideLabel: string;
  onPick: (picture: File, time: number) => void;
  onUnreadable: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (task: (video: HTMLVideoElement) => Promise<void>) => {
    const video = ref.current;
    if (!video || busy) return;
    setBusy(true);
    setError('');
    video.pause();
    try {
      await task(video);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The picture could not be taken. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const within = (video: HTMLVideoElement, time: number) =>
    Math.max(0, Math.min(time, Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.05) : time));

  const step = (seconds: number) => run((video) => seek(video, within(video, video.currentTime + seconds)));

  const sharpen = () => run(async (video) => {
    const canvas = document.createElement('canvas');
    const from = video.currentTime;
    let best = { time: from, score: sharpness(video, canvas) };
    for (let offset = -NEARBY; offset <= NEARBY + 0.001; offset += STEP) {
      const time = within(video, from + offset);
      await seek(video, time);
      const score = sharpness(video, canvas);
      if (score > best.score) best = { time, score };
    }
    await seek(video, best.time);
  });

  const pick = () => run(async (video) => {
    onPick(await grabFrame(video, `${name.replace(/\.[^.]+$/, '')}-${video.currentTime.toFixed(1)}s`), video.currentTime);
  });

  return (
    <div className="space-y-3">
      <video
        ref={ref}
        src={url}
        controls
        muted
        playsInline
        preload="auto"
        aria-label={`Video ${name}`}
        className="aspect-video w-full rounded-lg bg-black object-contain"
        onLoadedMetadata={(e) => {
          if (!e.currentTarget.videoWidth) return onUnreadable();
          if (start > 0) e.currentTarget.currentTime = start;
        }}
        onLoadedData={() => setReady(true)}
        onError={onUnreadable}
      />
      <p className="text-sm text-ink-2">
        Pause where the {sideLabel} is clearly visible, then analyse that picture.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={pick} disabled={!ready || busy} className={btn.primary}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
          Analyse this picture
        </button>
        <button type="button" onClick={sharpen} disabled={!ready || busy} className={btn.secondary}>Find a sharper one nearby</button>
        <button type="button" onClick={() => step(-STEP)} disabled={!ready || busy} aria-label="Back 0.1 second" title="Back 0.1 second" className={btn.secondary}><StepBack className="h-4 w-4" /></button>
        <button type="button" onClick={() => step(STEP)} disabled={!ready || busy} aria-label="Forward 0.1 second" title="Forward 0.1 second" className={btn.secondary}><StepForward className="h-4 w-4" /></button>
      </div>
      {error && <p role="alert" className="text-sm text-stop">{error}</p>}
    </div>
  );
}
