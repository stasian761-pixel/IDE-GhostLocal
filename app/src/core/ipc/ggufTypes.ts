/**
 * VRAM fit classification returned by `cmd_gguf_calculate_vram_fit`.
 * Matches `fit_category` in `src-tauri/src/model_hub/gguf_parser.rs`.
 */
export type GgufFitCategory = 'gpuFull' | 'hybrid' | 'oomHazard';

/**
 * Target display resolution profile affecting OS/Vulkan VRAM headroom on AMD RX 580 8GB.
 */
export type DisplayResolution = '1080p' | '4k';

/**
 * Parsed GGUF v2/v3 header metadata extracted from disk without loading tensor weights (<20 ms).
 * Matches `GgufHeaderMetadata` (`#[serde(rename_all = "camelCase")]`).
 */
export interface GgufHeaderMetadata {
  magic: number;
  version: number;
  tensorCount: number;
  metadataKvCount: number;
  architecture: string;
  modelName: string;
  blockCount: number;
  contextLength: number;
  embeddingLength: number;
  feedForwardLength: number;
  headCount: number;
  headCountKv: number;
  fileSizeBytes: number;
  quantizationType: string;
  parseElapsedMs: number;
}

/**
 * VRAM fit calculation result for AMD RX 580 8GB / Xeon E5-2630 v4.
 * Matches `GgufVramFitDto` (`#[serde(rename_all = "camelCase")]`).
 */
export interface GgufVramFitDto {
  totalVramMb: number;
  usableVramMb: number;
  systemHeadroomMb: number;
  weightsVramMb: number;
  kvCacheVramMb: number;
  estimatedTotalUsedMb: number;
  fitCategory: GgufFitCategory;
  recommendedNgl: number;
  recommendedCpuThreads: number;
  estimatedTokensSec: number;
}

/**
 * Result of importing a local `.gguf` file into `model_registry`.
 * Matches `ImportedGgufModelDto` (`#[serde(rename_all = "camelCase")]`).
 */
export interface ImportedGgufModelDto {
  modelId: string;
  modelName: string;
  ggufPath: string;
  metadata: GgufHeaderMetadata;
  vramFit: GgufVramFitDto;
}
