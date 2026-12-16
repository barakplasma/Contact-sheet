import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from 'mediabunny';
import type { ExtractedFrame, VideoMeta } from '../types/video';

const WEBP_MIME = 'image/webp';
const DEFAULT_THUMB_WIDTH = 420;

export function sanitizeBaseName(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 80) || 'video'
  );
}

export function formatTimestamp(seconds: number): string {
  const safe = Number.isFinite(seconds) ? seconds : 0;
  let msTotal = Math.round(Math.abs(safe) * 1000);
  const hours = Math.floor(msTotal / 3600000);
  msTotal %= 3600000;
  const mins = Math.floor(msTotal / 60000);
  msTotal %= 60000;
  const secs = Math.floor(msTotal / 1000);
  const ms = msTotal % 1000;
  const prefix = safe < 0 ? '-' : '';
  const hh = hours ? `${String(hours).padStart(2, '0')}:` : '';
  return `${prefix}${hh}${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function encodeWebP(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  quality = 0.88,
): Promise<Blob> {
  if ('convertToBlob' in canvas && typeof canvas.convertToBlob === 'function') {
    const blob = await canvas.convertToBlob({ type: WEBP_MIME, quality });
    if (blob.type === WEBP_MIME) return blob;
  }
  return new Promise((resolve, reject) => {
    const htmlCanvas = canvas as HTMLCanvasElement;
    if (typeof htmlCanvas.toBlob === 'function') {
      htmlCanvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('WebP encoding failed.'))),
        WEBP_MIME,
        quality,
      );
      return;
    }
    reject(new Error('Canvas encoding is not supported in this browser.'));
  });
}

async function safeMaybe<T>(obj: Record<string, unknown>, prop: string): Promise<T | null> {
  try {
    const val = obj[prop];
    if (typeof val === 'function') {
      return (await (val as () => Promise<T>).call(obj)) ?? null;
    }
    return (val as T) ?? null;
  } catch {
    return null;
  }
}

export interface ExtractProgress {
  extractedCount: number;
  estimatedTotal: number | null;
  progress: number | null;
  currentTimestamp: number;
}

export async function extractEveryFrameWebP(
  file: File,
  callbacks: {
    onMeta: (meta: VideoMeta) => void;
    onFrame: (frame: ExtractedFrame) => void;
    onProgress: (progress: ExtractProgress) => void;
  },
  signal: AbortSignal,
): Promise<{ totalExtracted: number; cancelled: boolean }> {
  if (!('VideoDecoder' in window)) {
    throw new Error(
      'WebCodecs video decoding is not supported in this browser. Please use a recent Chrome, Edge, or Safari.',
    );
  }

  let input: Input | null = null;
  const abortHandler = () => {
    if (input && !input.disposed) input.dispose();
  };
  signal.addEventListener('abort', abortHandler);

  try {
    input = new Input({
      source: new BlobSource(file),
      formats: ALL_FORMATS,
    });

    if (signal.aborted) return { totalExtracted: 0, cancelled: true };

    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('No video track found in this file.');
    if (!(await track.canDecode())) {
      throw new Error('This video codec cannot be decoded by your browser.');
    }

    const trackRec = track as unknown as Record<string, unknown>;
    const [duration, stats] = await Promise.all([
      safeMaybe<number>(trackRec, 'computeDuration'),
      safeMaybe<{ packetCount?: number }>(trackRec, 'computePacketStats'),
    ]);

    const displayWidth = track.displayWidth || 0;
    const displayHeight = track.displayHeight || 0;
    const estimatedTotal = stats?.packetCount ?? null;

    callbacks.onMeta({
      fileName: file.name,
      fileSize: file.size,
      duration,
      width: displayWidth || null,
      height: displayHeight || null,
      estimatedFrames: estimatedTotal,
    });

    const sinkWidth =
      displayWidth > 0 ? Math.min(DEFAULT_THUMB_WIDTH, displayWidth) : DEFAULT_THUMB_WIDTH;
    const sink = new CanvasSink(track, { width: sinkWidth });
    const base = sanitizeBaseName(file.name);

    let count = 0;

    for await (const wrapped of sink.canvases()) {
      if (signal.aborted) break;

      const blob = await encodeWebP(wrapped.canvas, 0.86);
      if (signal.aborted) break;

      count += 1;
      const url = URL.createObjectURL(blob);
      const fileName = `${base}-frame-${String(count).padStart(5, '0')}-${wrapped.timestamp.toFixed(3)}s.webp`;

      callbacks.onFrame({
        index: count,
        timestamp: wrapped.timestamp,
        width: wrapped.canvas.width,
        height: wrapped.canvas.height,
        blob,
        url,
        sizeBytes: blob.size,
        fileName,
      });

      const countRatio =
        estimatedTotal && estimatedTotal > 0 ? Math.min(1, count / estimatedTotal) : null;
      const timeRatio =
        duration && duration > 0 ? Math.min(1, Math.max(0, wrapped.timestamp / duration)) : null;

      callbacks.onProgress({
        extractedCount: count,
        estimatedTotal,
        progress: countRatio ?? timeRatio,
        currentTimestamp: wrapped.timestamp,
      });

      if (count % 4 === 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }

    return { totalExtracted: count, cancelled: signal.aborted };
  } finally {
    signal.removeEventListener('abort', abortHandler);
    if (input && !input.disposed) input.dispose();
  }
}

export async function buildWebPContactSheets(
  frames: ExtractedFrame[],
  columns: number,
  fileName: string,
  darkTheme: boolean,
  onProgress?: (msg: string) => void,
): Promise<{ blobs: { blob: Blob; fileName: string }[]; totalFrames: number }> {
  if (!frames.length) throw new Error('No frames available to export.');

  const first = frames[0];
  const aspect = first.width > 0 && first.height > 0 ? first.height / first.width : 9 / 16;
  const cols = Math.max(1, Math.min(frames.length, columns));
  const cellW = cols <= 3 ? 420 : cols <= 6 ? 320 : 240;
  const cellH = Math.max(90, Math.round(cellW * aspect));
  const gap = 8;
  const pad = 12;

  // Keep each composite canvas safely under browser WebP / canvas dimension limits
  const MAX_CANVAS_HEIGHT = 13500;
  const rowsPerSheet = Math.max(
    1,
    Math.floor((MAX_CANVAS_HEIGHT - pad * 2 + gap) / (cellH + gap)),
  );
  const framesPerSheet = rowsPerSheet * cols;
  const totalSheets = Math.ceil(frames.length / framesPerSheet);

  const bgColor = darkTheme ? '#0d0f13' : '#f4f6f9';
  const tileBg = '#080a0d';
  const base = sanitizeBaseName(fileName);
  const blobs: { blob: Blob; fileName: string }[] = [];

  let processed = 0;

  for (let sheetIdx = 0; sheetIdx < totalSheets; sheetIdx++) {
    const slice = frames.slice(sheetIdx * framesPerSheet, (sheetIdx + 1) * framesPerSheet);
    const rows = Math.ceil(slice.length / cols);
    const width = pad * 2 + cols * cellW + (cols - 1) * gap;
    const height = pad * 2 + rows * cellH + (rows - 1) * gap;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable.');

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);

    const fontSize = Math.max(11, Math.min(14, Math.round(cellW * 0.044)));
    ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;

    for (let i = 0; i < slice.length; i++) {
      const frame = slice[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = pad + col * (cellW + gap);
      const y = pad + row * (cellH + gap);

      ctx.fillStyle = tileBg;
      ctx.fillRect(x, y, cellW, cellH);

      const img = new Image();
      img.src = frame.url;
      await img.decode();

      const scale = Math.min(cellW / img.naturalWidth, cellH / img.naturalHeight);
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      ctx.drawImage(img, x + (cellW - drawW) / 2, y + (cellH - drawH) / 2, drawW, drawH);

      // Crisp bottom-left timestamp overlay with high-contrast scrim
      const label = formatTimestamp(frame.timestamp);
      const metrics = ctx.measureText(label);
      const padX = 7;
      const boxH = fontSize + 8;
      const boxW = Math.min(cellW - 12, Math.ceil(metrics.width) + padX * 2);
      const bx = x + 6;
      const by = y + cellH - boxH - 6;

      ctx.fillStyle = 'rgba(8, 10, 14, 0.78)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bx, by, boxW, boxH, 4);
      } else {
        ctx.rect(bx, by, boxW, boxH);
      }
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + padX, by + boxH / 2 + 0.5, boxW - padX * 2);

      processed += 1;
      if (processed % 18 === 0 || processed === frames.length) {
        onProgress?.(`Building WebP ${processed}/${frames.length}…`);
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }

    onProgress?.(
      totalSheets > 1
        ? `Encoding WebP ${sheetIdx + 1}/${totalSheets}…`
        : 'Encoding WebP…',
    );
    const blob = await encodeWebP(canvas, 0.9);
    const suffix = totalSheets > 1 ? `-part-${sheetIdx + 1}` : '';
    blobs.push({
      blob,
      fileName: `${base}-contact-sheet${suffix}.webp`,
    });
  }

  return { blobs, totalFrames: frames.length };
}

export async function generateSampleVideoFile(): Promise<File> {
  const width = 640;
  const height = 360;
  const fps = 12;
  const totalFrames = 24;
  const frameDuration = 1 / fps;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable.');

  const tryEncode = async (
    format: 'webm' | 'mp4',
    codec: 'vp8' | 'avc',
  ): Promise<File> => {
    const target = new BufferTarget();
    const output = new Output({
      format: format === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(),
      target,
    });

    const source = new CanvasSource(canvas, { codec, bitrate: 1_500_000 });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();

    const palette = ['#2563eb', '#0d9488', '#d97706', '#e11d48', '#4f46e5', '#0284c7'];

    for (let i = 0; i < totalFrames; i++) {
      const progress = i / (totalFrames - 1);
      const accent = palette[Math.floor(i / 4) % palette.length];

      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#0c1018');
      grad.addColorStop(1, '#1a2232');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < width; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }
      for (let gy = 40; gy < height; gy += 40) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
      }

      const cx = width * 0.5;
      const cy = height * 0.48;
      const radius = 92;
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      const angle = -Math.PI / 2 + progress * Math.PI * 2;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, -Math.PI / 2, angle);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, 7, 0, Math.PI * 2);
      ctx.fill();

      const barX = 48;
      const barW = width - 96;
      const barY = height - 48;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(barX, barY, barW, 6);
      ctx.fillStyle = accent;
      ctx.fillRect(barX, barY, Math.max(8, barW * progress), 6);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 48px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1).padStart(2, '0'), cx, cy - 6);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 13px monospace';
      ctx.fillText(`FRAME ${i + 1} / ${totalFrames}`, cx, cy + 32);

      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '600 12px monospace';
      ctx.fillText('SAMPLE MOTION REEL · 12 FPS', 24, 28);

      ctx.fillStyle = accent;
      ctx.fillRect(width - 54, 20, 30, 14);

      await source.add(i * frameDuration, frameDuration);
    }

    source.close();
    await output.finalize();

    if (!target.buffer) throw new Error('Could not create sample video.');
    return new File([target.buffer], `sample-reel.${format}`, {
      type: format === 'mp4' ? 'video/mp4' : 'video/webm',
    });
  };

  try {
    return await tryEncode('webm', 'vp8');
  } catch {
    return await tryEncode('mp4', 'avc');
  }
}
