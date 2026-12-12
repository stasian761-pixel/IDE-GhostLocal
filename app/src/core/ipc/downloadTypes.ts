/**
 * Lifecycle state of a resumable model download task.
 * Matches `DownloadStatus` in `src-tauri/src/model_hub/downloader.rs`.
 */
export type DownloadStatus =
  | 'pending'
  | 'allocatingDisk'
  | 'downloading'
  | 'paused'
  | 'verifyingHash'
  | 'completed'
  | 'failed'
  | 'cancelled';

/**
 * Byte-range progress state of a single parallel HTTP-Range worker chunk.
 * Matches `ChunkState` in `src-tauri/src/model_hub/downloader.rs`.
 */
export interface ChunkState {
  chunkIndex: number;
  startByte: number;
  endByte: number;
  downloadedBytes: number;
  isCompleted: boolean;
}

/**
 * Complete state of a model download task emitted via `download:progress`.
 * Matches `DownloadTaskState` in `src-tauri/src/model_hub/downloader.rs`.
 */
export interface DownloadTaskState {
  taskId: string;
  modelId: string;
  fileName: string;
  targetPath: string;
  totalBytes: number;
  downloadedBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  status: DownloadStatus;
  expectedSha256: string;
  actualSha256: string | null;
  errorMessage: string | null;
  chunks: ChunkState[];
}

/**
 * Live progress event payload emitted via `download:hash-progress` while hashing a GGUF file.
 * Matches `HashProgressPayload` in `src-tauri/src/model_hub/sha256_verifier.rs`.
 */
export interface HashProgressPayload {
  taskId: string;
  bytesHashed: number;
  totalBytes: number;
  speedMbS: number;
  percent: number;
}

/**
 * Result DTO returned by `cmd_download_verify_sha256`.
 * Matches `Sha256VerifyResult` in `src-tauri/src/model_hub/sha256_verifier.rs`.
 */
export interface Sha256VerifyResult {
  matched: boolean;
  actualSha256: string;
  expectedSha256: string;
}

/**
 * Input payload for `cmd_download_start`.
 * Matches `DownloadStartRequest` in `src-tauri/src/model_hub/downloader.rs`.
 */
export interface DownloadStartPayload {
  modelId: string;
  downloadUrl: string;
  expectedSha256: string;
  destinationFolder?: string | null;
  fileName?: string | null;
}
