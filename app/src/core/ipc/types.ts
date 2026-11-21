/**
 * System and hardware information payload returned by the Rust host core.
 */
export interface AppSystemInfo {
  osVersion: string;
  arch: string;
  memoryRssMb: number;
  uptimeSeconds: number;
}

/**
 * Window geometry state representation for workspace sessions.
 */
export interface WindowGeometryState {
  x: number;
  y: number;
  width: number;
  height: number;
  isMaximized: boolean;
}

/**
 * Application screen views supported by LocalGhost IDE.
 */
export type ScreenType = 'welcome' | 'workspace' | 'wizard' | 'settings' | 'history';

/**
 * Configuration for the Vulkan 1.3 llama-server sidecar.
 */
export interface LlamaServerConfig {
  binaryPath: string;
  modelPath: string;
  host: string;
  port: number;
  nGpuLayers: number;
  ctxSize: number;
  batchSize: number;
  threads: number;
  cacheTypeK: string;
  cacheTypeV: string;
}

/**
 * Live status of the llama-server sidecar process.
 */
export interface LlamaSidecarStatus {
  isRunning: boolean;
  host: string;
  port: number;
  modelPath: string;
  nGpuLayers: number;
  ctxSize: number;
}

/**
 * Request payload for local code generation/completion.
 */
export interface InferenceRequest {
  prompt: string;
  maxTokens: number;
  temperature: number;
}

/**
 * Streaming token chunk received from the Rust core SSE bridge.
 */
export interface StreamTokenChunk {
  token: string;
  isFinished: boolean;
  tokensPerSecond: number;
}

/**
 * Storage statistics and health summary for SQLite dual database architecture.
 */
export interface StorageStatsDto {
  globalDbReady: boolean;
  projectDbReady: boolean;
  globalTablesCount: number;
  projectTablesCount: number;
}

/**
 * Terminal session creation parameters for ConPTY.
 */
export interface TerminalSpawnPayload {
  sessionId: string;
  workingDir?: string;
  cols: number;
  rows: number;
}

/**
 * Terminal resize request payload.
 */
export interface TerminalResizePayload {
  sessionId: string;
  cols: number;
  rows: number;
}

/**
 * Detailed GPU diagnostic audit information (TASK-006 / FEAT-SCR03-006).
 */
export interface GpuAuditInfo {
  name: string;
  vendorId: number;
  deviceId: number;
  vramTotalMb: number;
  vramFreeMb: number;
  hasVulkan: boolean;
  vulkanApiVersion: string;
  isTargetPolaris: boolean;
}

/**
 * Detailed CPU diagnostic audit information with vector extensions flags (TASK-006 / FEAT-SCR03-006).
 */
export interface CpuAuditInfo {
  brand: string;
  physicalCores: number;
  logicalThreads: number;
  hasAvx: boolean;
  hasAvx2: boolean;
  hasFma: boolean;
  hasAvx512: boolean;
}

/**
 * Sidecar binary integrity and compatibility validation results (TASK-006).
 */
export interface BinaryValidationResult {
  binaryPath: string;
  exists: boolean;
  fileSizeBytes: number;
  isExecutable: boolean;
  sha256Hash: string;
  isCompatibleAvx2: boolean;
  errorMessage?: string | null;
}

/**
 * Comprehensive system hardware report returned by cmd_run_hardware_audit (TASK-006).
 */
export interface SystemHardwareReport {
  gpu: GpuAuditInfo;
  cpu: CpuAuditInfo;
  totalRamMb: number;
  freeRamMb: number;
  binary: BinaryValidationResult;
  auditTimestamp: string;
  isOptimalProfile: boolean;
  scanDurationMs: number;
}
