export interface ExtractedFrame {
  index: number; // 1-based frame index
  timestamp: number; // seconds
  width: number;
  height: number;
  blob: Blob;
  url: string;
  sizeBytes: number;
  fileName: string;
}

export interface VideoMeta {
  fileName: string;
  fileSize: number;
  duration: number | null;
  width: number | null;
  height: number | null;
  estimatedFrames: number | null;
}
