import React, { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import type { ExtractedFrame } from '../types/video';
import { downloadBlob, formatFileSize, formatTimestamp } from '../lib/videoEngine';

interface FrameLightboxProps {
  frames: ExtractedFrame[];
  activeIndex: number | null;
  onChangeIndex: (idx: number) => void;
  onClose: () => void;
}

export const FrameLightbox: React.FC<FrameLightboxProps> = ({
  frames,
  activeIndex,
  onChangeIndex,
  onClose,
}) => {
  const frame =
    activeIndex !== null && activeIndex >= 0 && activeIndex < frames.length
      ? frames[activeIndex]
      : null;

  useEffect(() => {
    if (!frame || activeIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && activeIndex > 0) {
        e.preventDefault();
        onChangeIndex(activeIndex - 1);
      } else if (e.key === 'ArrowRight' && activeIndex < frames.length - 1) {
        e.preventDefault();
        onChangeIndex(activeIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [frame, activeIndex, frames.length, onChangeIndex, onClose]);

  if (!frame || activeIndex === null) return null;

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex < frames.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Frame ${frame.index} preview`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 backdrop-blur-xs p-3 sm:p-5"
    >
      <div className="w-full max-w-[1040px] max-h-[94vh] flex flex-col rounded-[14px] border border-[#dce1e9] dark:border-[#2d333e] bg-white dark:bg-[#171a20] text-[#161b25] dark:text-[#f1f3f6] p-3 sm:p-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3 pb-3">
          <div className="text-xs sm:text-sm font-mono tabular-nums flex flex-wrap items-center gap-x-2">
            <span className="font-semibold">
              Frame {frame.index} / {frames.length}
            </span>
            <span className="text-[#697386] dark:text-[#98a2b3]" aria-hidden="true">·</span>
            <span className="text-[#175bca] dark:text-[#82adff] font-semibold">
              {formatTimestamp(frame.timestamp)}
            </span>
            <span className="text-[#697386] dark:text-[#98a2b3]" aria-hidden="true">·</span>
            <span className="text-[#697386] dark:text-[#98a2b3]">
              {frame.width} × {frame.height} · {formatFileSize(frame.sizeBytes)}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close frame preview"
            className="w-9 h-9 rounded-[8px] border border-[#dce1e9] dark:border-[#2d333e] hover:bg-[#f1f3f7] dark:hover:bg-[#232832] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="relative flex-1 min-h-0 flex items-center justify-center bg-[#080a0d] rounded-[10px] overflow-hidden">
          <img
            src={frame.url}
            alt={`Frame ${frame.index} at ${formatTimestamp(frame.timestamp)}`}
            className="block max-w-full max-h-[70vh] object-contain"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={() => hasPrev && onChangeIndex(activeIndex - 1)}
              className="inline-flex items-center gap-1 min-h-[40px] px-3.5 py-2 rounded-[9px] text-sm font-semibold border border-[#dce1e9] dark:border-[#2d333e] hover:bg-[#f1f3f7] dark:hover:bg-[#232832] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={!hasNext}
              onClick={() => hasNext && onChangeIndex(activeIndex + 1)}
              className="inline-flex items-center gap-1 min-h-[40px] px-3.5 py-2 rounded-[9px] text-sm font-semibold border border-[#dce1e9] dark:border-[#2d333e] hover:bg-[#f1f3f7] dark:hover:bg-[#232832] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => downloadBlob(frame.blob, frame.fileName)}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-[9px] text-sm font-semibold bg-[#175bca] text-white hover:bg-[#144eb0] dark:bg-[#82adff] dark:text-[#101b30] dark:hover:bg-[#99bdff] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Download WebP</span>
          </button>
        </div>
      </div>
    </div>
  );
};
