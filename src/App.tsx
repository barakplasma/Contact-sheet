import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Film, Loader2, Moon, Square, Sun, Upload } from 'lucide-react';
import { ContactSheetGrid } from './components/ContactSheetGrid';
import { FrameLightbox } from './components/FrameLightbox';
import type { ExtractedFrame, VideoMeta } from './types/video';
import {
  buildWebPContactSheets,
  downloadBlob,
  extractEveryFrameWebP,
  formatTimestamp,
  generateSampleVideoFile,
} from './lib/videoEngine';

function getInitialColumns(): number {
  if (typeof window === 'undefined') return 5;
  return window.innerWidth < 640 ? 3 : 5;
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('dark')
      : false,
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [videoMeta, setVideoMeta] = useState<VideoMeta | null>(null);
  const [frames, setFrames] = useState<ExtractedFrame[]>([]);
  const [columns, setColumns] = useState<number>(getInitialColumns);

  const [running, setRunning] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const framesRef = useRef<ExtractedFrame[]>([]);
  const dragDepth = useRef(0);

  useEffect(() => {
    framesRef.current = frames;
  }, [frames]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      for (const f of framesRef.current) URL.revokeObjectURL(f.url);
    };
  }, []);

  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('contact-sheet-theme', next ? 'dark' : 'light');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const revokeFrames = useCallback(() => {
    setLightboxIndex(null);
    setFrames((prev) => {
      for (const f of prev) URL.revokeObjectURL(f.url);
      return [];
    });
  }, []);

  // Immediately starts extracting every frame as WebP as soon as a file is provided
  const startFromFile = useCallback(
    async (file: File) => {
      abortRef.current?.abort();
      revokeFrames();

      setSelectedFile(file);
      setVideoMeta({
        fileName: file.name,
        fileSize: file.size,
        duration: null,
        width: null,
        height: null,
        estimatedFrames: null,
      });
      setErrorText(null);
      setExportStatus(null);
      setProgress(null);
      setStatusText('Opening video…');
      setRunning(true);

      const controller = new AbortController();
      abortRef.current = controller;

      let pendingBatch: ExtractedFrame[] = [];
      let flushTimer: number | null = null;

      const flushPending = () => {
        if (flushTimer !== null) {
          window.clearTimeout(flushTimer);
          flushTimer = null;
        }
        if (pendingBatch.length > 0) {
          const chunk = pendingBatch;
          pendingBatch = [];
          setFrames((prev) => [...prev, ...chunk]);
        }
      };

      try {
        const result = await extractEveryFrameWebP(
          file,
          {
            onMeta: (meta) => setVideoMeta(meta),
            onFrame: (frame) => {
              pendingBatch.push(frame);
              if (pendingBatch.length >= 6) {
                flushPending();
              } else if (flushTimer === null) {
                flushTimer = window.setTimeout(flushPending, 36);
              }
            },
            onProgress: (p) => {
              setProgress(p.progress);
              const totalPart = p.estimatedTotal ? ` / ${p.estimatedTotal.toLocaleString()}` : '';
              setStatusText(
                `${p.extractedCount.toLocaleString()}${totalPart} frames · ${formatTimestamp(p.currentTimestamp)}`,
              );
            },
          },
          controller.signal,
        );

        flushPending();

        if (result.cancelled) {
          setStatusText(`${result.totalExtracted.toLocaleString()} frames`);
        } else if (result.totalExtracted === 0) {
          setErrorText('No decodable video frames found.');
          setStatusText(null);
        } else {
          setStatusText(`${result.totalExtracted.toLocaleString()} frames`);
        }
      } catch (err) {
        flushPending();
        if (!controller.signal.aborted) {
          setErrorText(err instanceof Error ? err.message : String(err));
          setStatusText(null);
        }
      } finally {
        if (flushTimer !== null) window.clearTimeout(flushTimer);
        if (abortRef.current === controller) {
          abortRef.current = null;
          setRunning(false);
          setProgress(null);
        }
      }
    },
    [revokeFrames],
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void startFromFile(file);
    e.target.value = '';
  };

  const handleLoadSample = async () => {
    if (loadingSample) return;
    setLoadingSample(true);
    setErrorText(null);
    try {
      const sample = await generateSampleVideoFile();
      await startFromFile(sample);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingSample(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleDownloadWebP = async () => {
    if (!frames.length || !selectedFile || exporting || running) return;
    setExporting(true);
    setExportStatus('Building WebP…');
    try {
      const result = await buildWebPContactSheets(
        frames,
        Math.min(columns, frames.length),
        selectedFile.name,
        darkMode,
        (msg) => setExportStatus(msg),
      );
      for (const item of result.blobs) {
        downloadBlob(item.blob, item.fileName);
      }
      setExportStatus(
        result.blobs.length > 1
          ? `Saved ${result.blobs.length} WebP sheets`
          : 'Saved WebP',
      );
      window.setTimeout(() => setExportStatus(null), 3000);
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  // Global drag-and-drop so dropping a video anywhere starts immediately
  const onDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void startFromFile(file);
  };

  const maxSliderCols = Math.max(1, Math.min(frames.length, 20));
  const effectiveCols = Math.min(columns, maxSliderCols);
  const hasWorkspace = selectedFile !== null || frames.length > 0;

  return (
    <div
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="min-h-screen flex flex-col bg-[#f6f7f9] dark:bg-[#101216] text-[#161b25] dark:text-[#f1f3f6] transition-colors"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,.mp4,.mov,.mkv,.webm,.m4v,.avi,.ts,.mts"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Choose video file"
      />

      {/* Full-viewport subtle drop highlight when dragging a video over an active sheet */}
      {dragOver && hasWorkspace && (
        <div className="pointer-events-none fixed inset-0 z-40 bg-[#175bca]/10 dark:bg-[#82adff]/12 border-2 border-dashed border-[#175bca] dark:border-[#82adff] flex items-center justify-center">
          <div className="px-5 py-3 rounded-[12px] bg-white dark:bg-[#171a20] border border-[#dce1e9] dark:border-[#2d333e] shadow-lg text-sm font-semibold">
            Drop video to generate contact sheet
          </div>
        </div>
      )}

      {/* Minimal Top Bar */}
      <header className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            if (hasWorkspace && !running) {
              revokeFrames();
              setSelectedFile(null);
              setVideoMeta(null);
              setStatusText(null);
              setErrorText(null);
            }
          }}
          className="inline-flex items-center gap-2 text-[18px] font-bold tracking-[-0.03em] text-[#161b25] dark:text-[#f1f3f6] whitespace-nowrap shrink-0"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            className="text-[#175bca] dark:text-[#82adff] shrink-0"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
          </svg>
          <span className="font-display">Contact Sheet</span>
        </a>

        <div className="flex items-center gap-2 shrink-0">
          {hasWorkspace && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-[9px] text-sm font-semibold border border-[#dce1e9] dark:border-[#2d333e] bg-white dark:bg-[#171a20] hover:bg-[#f1f3f7] dark:hover:bg-[#222730] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open video
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="w-9 h-9 rounded-[9px] border border-[#dce1e9] dark:border-[#2d333e] bg-white dark:bg-[#171a20] hover:bg-[#f1f3f7] dark:hover:bg-[#222730] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            {darkMode ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* Main Surface */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 pb-10 flex flex-col">
        {!hasWorkspace ? (
          /* Clean, focused landing dropzone — starts immediately upon selection */
          <div className="flex-1 flex flex-col items-center justify-center py-10 sm:py-16">
            <div className="w-full max-w-[600px]">
              <h1 className="font-display text-[clamp(28px,5vw,42px)] font-extrabold leading-[1.1] tracking-[-0.035em] text-center [text-wrap:balance]">
                Every frame, one WebP sheet.
              </h1>
              <p className="mt-3 text-center text-[15px] text-[#646e80] dark:text-[#9ba4b4]">
                Drop a video to decode every frame with timestamp overlays. Local in your browser.
              </p>

              <div
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`mt-7 rounded-[18px] border-[1.5px] border-dashed p-10 sm:p-12 text-center flex flex-col items-center justify-center gap-3 cursor-pointer transition-colors ${
                  dragOver
                    ? 'bg-[#e9f0ff] dark:bg-[#1b2942] border-[#175bca] dark:border-[#82adff]'
                    : 'bg-white dark:bg-[#171a20] border-[#d3dae4] dark:border-[#2d333e] hover:border-[#175bca] dark:hover:border-[#82adff]'
                }`}
              >
                <div className="w-12 h-12 rounded-[12px] bg-[#edf3ff] dark:bg-[#1e2c44] text-[#175bca] dark:text-[#82adff] flex items-center justify-center">
                  <Upload className="w-6 h-6 stroke-[1.8]" aria-hidden="true" />
                </div>

                <div className="text-[16px] font-semibold">Drop a video here</div>
                <div className="text-xs text-[#697386] dark:text-[#98a2b3]">
                  MP4 · MOV · WebM · MKV — starts immediately
                </div>

                <span className="mt-2 inline-flex items-center justify-center min-h-[44px] px-6 py-2.5 rounded-[10px] text-sm font-semibold bg-[#175bca] text-white hover:bg-[#144eb0] dark:bg-[#82adff] dark:text-[#101b30] transition-colors">
                  Choose video
                </span>
              </div>

              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={handleLoadSample}
                  disabled={loadingSample}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#646e80] dark:text-[#9ba4b4] hover:text-[#175bca] dark:hover:text-[#82adff] py-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {loadingSample ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Film className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{loadingSample ? 'Creating sample…' : 'Or try a 24-frame sample clip'}</span>
                </button>
              </div>

              {errorText && (
                <p
                  role="alert"
                  className="mt-4 text-center text-sm text-[#b42318] dark:text-[#ff9c91]"
                >
                  {errorText}
                </p>
              )}
            </div>
          </div>
        ) : (
          /* Active Slick Contact Sheet Workspace */
          <div className="flex flex-col gap-3">
            {/* Compact Sticky Control Bar */}
            <div className="sticky top-2 z-20 rounded-[13px] border border-[#dce1e9] dark:border-[#2a303b] bg-white/92 dark:bg-[#171a20]/92 backdrop-blur-md px-3.5 py-2.5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
                {/* File name & live status */}
                <div className="min-w-0 flex items-center gap-2 text-xs sm:text-sm">
                  <span className="font-semibold truncate max-w-[180px] sm:max-w-[260px]">
                    {videoMeta?.fileName ?? selectedFile?.name}
                  </span>
                  {statusText && (
                    <>
                      <span className="text-[#697386] dark:text-[#98a2b3]" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#646e80] dark:text-[#9ba4b4] whitespace-nowrap">
                        {statusText}
                      </span>
                    </>
                  )}
                </div>

                {/* Columns 1..n slider + Download WebP / Stop */}
                <div className="flex flex-wrap items-center gap-3 sm:gap-4 w-full sm:w-auto justify-between sm:justify-end">
                  {frames.length > 0 && (
                    <label className="flex items-center gap-2.5 flex-1 sm:flex-initial min-w-[170px] sm:w-[220px]">
                      <span className="text-xs font-mono tabular-nums text-[#646e80] dark:text-[#9ba4b4] whitespace-nowrap shrink-0">
                        {effectiveCols} {effectiveCols === 1 ? 'col' : 'cols'}
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={maxSliderCols}
                        step={1}
                        value={effectiveCols}
                        onChange={(e) => setColumns(Number(e.target.value))}
                        aria-label="Columns"
                        className="col-slider w-full"
                      />
                    </label>
                  )}

                  {running ? (
                    <button
                      type="button"
                      onClick={handleStop}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-[9px] text-sm font-semibold border border-[#dce1e9] dark:border-[#2d333e] hover:bg-[#f1f3f7] dark:hover:bg-[#232832] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleDownloadWebP}
                      disabled={frames.length === 0 || exporting}
                      className="inline-flex items-center justify-center gap-2 min-h-[38px] px-4 py-1.5 rounded-[9px] text-sm font-semibold bg-[#175bca] text-white hover:bg-[#144eb0] dark:bg-[#82adff] dark:text-[#101b30] dark:hover:bg-[#99bdff] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {exporting ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>{exportStatus ?? 'Download WebP'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Slim progress hairline while decoding */}
              {running && (
                <div className="mt-2 w-full h-1 rounded-full bg-[#e6eaf0] dark:bg-[#262c36] overflow-hidden">
                  {progress !== null ? (
                    <div
                      className="h-full bg-[#175bca] dark:bg-[#82adff] transition-[width] duration-150"
                      style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }}
                    />
                  ) : (
                    <div className="h-full w-1/3 bg-[#175bca] dark:bg-[#82adff] animate-pulse" />
                  )}
                </div>
              )}
            </div>

            {errorText && (
              <div
                role="alert"
                className="rounded-[12px] border border-[#f5c2c0] dark:border-[#5b2523] bg-[#fef3f2] dark:bg-[#261414] px-4 py-3 text-sm text-[#b42318] dark:text-[#ff9c91]"
              >
                {errorText}
              </div>
            )}

            {/* Flexbox Contact Sheet */}
            <ContactSheetGrid
              frames={frames}
              columns={effectiveCols}
              onSelectFrame={(idx) => setLightboxIndex(idx)}
            />
          </div>
        )}
      </main>

      <FrameLightbox
        frames={frames}
        activeIndex={lightboxIndex}
        onChangeIndex={setLightboxIndex}
        onClose={() => setLightboxIndex(null)}
      />
    </div>
  );
}
