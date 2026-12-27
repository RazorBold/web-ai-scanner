/* eslint-disable @next/next/no-img-element -- foto pribadi dari backend; tidak lewat pengoptimal gambar */
import React from 'react';

/**
 * Shows a photo at its true aspect ratio so %-based overlays (damage boxes,
 * OCR boxes, heat spots) land where they were labelled.
 *
 * - Narrower than `minRatio` (e.g. portrait close-ups): pillarboxed.
 * - Wider than `maxRatio` (e.g. 4.5:1 portal line scans): the stage is capped
 *   and the photo scrolls sideways at full height instead of shrinking.
 *
 * `children` are positioned in % of the photo; `hud` sits on the stage and
 * does not scroll.
 */
export function ImageFrame({
  src,
  alt,
  width,
  height,
  minRatio = 16 / 9,
  maxRatio = Infinity,
  rounded = 'rounded-[10px]',
  hud,
  children,
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  minRatio?: number;
  maxRatio?: number;
  rounded?: string;
  hud?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const ratio = width && height ? width / height : 16 / 9;
  const stage = ratio < minRatio ? minRatio : Math.min(ratio, maxRatio);
  const scrolls = ratio > stage + 0.01;

  const photo = (
		<>
			{src ? (
				<img
					src={src}
					alt={alt}
					decoding='async'
					className='absolute inset-0 w-full h-full object-contain'
					draggable={false}
				/>
			) : (
				<div className='absolute inset-0 flex flex-col items-center justify-center bg-yard text-ink-3'>
					<span className='text-base font-semibold'>No photo uploaded</span>
					<span className='text-xs mt-1'>
						Upload a photo to inspect this side.
					</span>
				</div>
			)}

			{src && children}
		</>
	);

  return (
    <div className={`relative bg-stage overflow-hidden select-none ${rounded}`} style={{ aspectRatio: stage }}>
      {scrolls ? (
        <div className="absolute inset-0 overflow-x-auto overflow-y-hidden">
          <div className="relative h-full" style={{ aspectRatio: ratio }}>
            {photo}
          </div>
        </div>
      ) : (
        <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={{ width: `${(ratio / stage) * 100}%` }}>
          {photo}
        </div>
      )}
      {hud}
      {scrolls && (
        <div className="pointer-events-none absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-stage/80 text-xs text-white z-20">
          Scroll to see the whole container
        </div>
      )}
    </div>
  );
}
