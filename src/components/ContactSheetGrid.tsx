import React from 'react';
import { Download } from 'lucide-react';
import type { ExtractedFrame } from '../types/video';
import { downloadBlob, formatTimestamp } from '../lib/videoEngine';

interface ContactSheetGridProps {
  frames: ExtractedFrame[];
  columns: number;
  onSelectFrame: (index: number) => void;
}

export const ContactSheetGrid: React.FC<ContactSheetGridProps> = ({
  frames,
  columns,
  onSelectFrame,
}) => {
  if (frames.length === 0) return null;

  const safeCols = Math.max(1, Math.min(columns, frames.length));
  const gapPx = safeCols >= 14 ? 2 : safeCols >= 9 ? 4 : safeCols >= 5 ? 6 : 8;
  const dense = safeCols >= 9;
  const ultraDense = safeCols >= 14;

  // Exact Flexbox width calculation so all `safeCols` items fit flush inside 100% on both mobile & desktop
  const itemFlexBasis = `calc((100% - ${(safeCols - 1) * gapPx}px) / ${safeCols})`;

  return (
    <div
      className="flex flex-wrap w-full"
      style={{ gap: `${gapPx}px` }}
      role="list"
      aria-label="Video frame contact sheet"
    >
      {frames.map((frame, arrayIdx) => {
        const timeText = formatTimestamp(frame.timestamp);
        return (
          <article
            key={frame.index}
            role="listitem"
            style={{
              flex: `0 0 ${itemFlexBasis}`,
              maxWidth: itemFlexBasis,
            }}
            className="frame-tile group relative rounded-[5px] overflow-hidden bg-[#090b0f] ring-1 ring-black/8 dark:ring-white/10 hover:ring-[#175bca] dark:hover:ring-[#82adff] transition-shadow"
          >
            <button
              type="button"
              onClick={() => onSelectFrame(arrayIdx)}
              aria-label={`Inspect frame ${frame.index} at ${timeText}`}
              className="block w-full aspect-video cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#82adff]"
            >
              <img
                src={frame.url}
                alt={`Frame ${frame.index} at ${timeText}`}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-contain block select-none"
              />
            </button>

            {/* Timestamp overlay directly on each thumbnail */}
            <span
              className={`pointer-events-none absolute left-1 bottom-1 max-w-[calc(100%-8px)] rounded-[4px] bg-black/75 text-white font-mono tabular-nums font-medium leading-none truncate ${
                ultraDense
                  ? 'px-1 py-0.5 text-[8px] opacity-0 group-hover:opacity-100 sm:opacity-100 transition-opacity'
                  : dense
                    ? 'px-1 py-0.5 text-[9px]'
                    : 'px-1.5 py-[3px] text-[10px] sm:text-[11px]'
              }`}
            >
              {timeText}
            </span>

            {/* Subtle hover single-frame WebP download */}
            {!dense && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  downloadBlob(frame.blob, frame.fileName);
                }}
                title="Download WebP frame"
                aria-label={`Download frame ${frame.index} as WebP`}
                className="absolute top-1.5 right-1.5 w-7 h-7 rounded-[5px] bg-black/75 text-white hover:bg-[#175bca] inline-flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
};
