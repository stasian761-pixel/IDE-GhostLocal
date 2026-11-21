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

/**
 * Model neural architecture specifications for VRAM calculation (TASK-007).
 */
export interface ModelArchitectureSpecs {
  name: string;
  totalLayers: number;
  hiddenSize: number;
  numAttentionHeads: number;
  numKvHeads: number;
  weightSizeMb: number;
}

/**
 * Parameters for the VRAM fit calculation engine (TASK-007).
 */
export interface VramCalculationInput {
  modelSpecs: ModelArchitectureSpecs;
  offloadedLayers: number;
  contextSize: number;
  kvCacheQuant: 'f16' | 'q8_0' | 'q4_0' | string;
  totalVramMb: number;
}

/**
 * Safety status levels determined by the hardware OOM Shield (TASK-007).
 */
export type VramSafetyStatus = 'safe' | 'warning' | 'dangerOom';

/**
 * Detailed VRAM breakdown and safety status result (TASK-007).
 */
export interface VramCalculationResult {
  baseOsVramMb: number;
  weightsVramMb: number;
  kvCacheVramMb: number;
  computeScratchVramMb: number;
  totalEstimatedVramMb: number;
  safetyMarginMb: number;
  isSafe: boolean;
  safetyStatus: VramSafetyStatus;
  recommendedLayers: number;
}

/**
 * Model preset profile for Quick Setup and Hardware Auto-Tuning (TASK-007).
 */
export interface ModelPreset {
  id: string;
  name: string;
  filename: string;
  specs: ModelArchitectureSpecs;
  defaultLayers: number;
  defaultContext: number;
  defaultQuant: string;
  isRecommended: boolean;
  description: string;
  expectedTps: string;
}

/**
 * Payload for saving the selected model inference configuration (TASK-007).
 */
export interface SaveModelProfilePayload {
  modelId: string;
  modelName: string;
  ggufPath: string;
  parameterSize: string;
  quantization: string;
  contextLength: number;
  nGpuLayers: number;
}

/**
 * Live inference telemetry point emitted during the Smoke Benchmark (TASK-008 / FEAT-SCR03-008).
 */
export interface BenchmarkTelemetryPoint {
  timestampMs: number;
  currentTps: number;
  vramUsedMb: number;
  tokensGenerated: number;
  latestToken: string;
}

/**
 * Final verified hardware readiness report produced by the Smoke Benchmark (TASK-008 / FEAT-SCR03-008).
 */
export interface BenchmarkFinalReport {
  ttftMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTimeMs: number;
  tokensPerSecond: number;
  peakVramMb: number;
  isPassed: boolean;
  verdictMessage: string;
}

/**
 * Persisted hardware specifications in hardware_profile.json (TASK-009).
 */
export interface HardwareSpecsRecord {
  gpuName: string;
  vramTotalMb: number;
  vulkanDriverVersion: string;
  cpuBrand: string;
  cpuCoresPhysical: number;
  cpuHasAvx2: boolean;
  totalRamMb: number;
}

/**
 * Active model inference configuration in hardware_profile.json (TASK-009).
 */
export interface FinalInferenceConfig {
  activeModelCode: string;
  modelFilePath: string;
  offloadLayers: number;
  contextSize: number;
  kvCacheQuant: string;
  threads: number;
}

/**
 * Benchmark metrics snapshot in hardware_profile.json (TASK-009).
 */
export interface FinalBenchmarkMetrics {
  evalTokensPerSec: number;
  ttftMs: number;
  peakVramMb: number;
}

/**
 * Complete hardware profile structure persisted atomically to hardware_profile.json (TASK-009).
 */
export interface FinalHardwareProfile {
  profileId: string;
  createdAt: string;
  hardware: HardwareSpecsRecord;
  inferenceConfig: FinalInferenceConfig;
  benchmarkMetrics: FinalBenchmarkMetrics;
  isAirGappedEnforced: boolean;
}

/**
 * Model descriptor in the local model registry (TASK-010).
 */
export interface RegisteredModel {
  id: string;
  modelName: string;
  ggufPath: string;
  parameterSize: string;
  quantization: string;
  contextLength: number;
  nGpuLayers: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  fileSizeMb?: number;
  memoryPlacement?: string;
  isEmbeddingModel?: boolean;
}

/**
 * Stages of the 4-step hot-swap pipeline (TASK-010).
 */
export type HotSwapStage =
  | 'drainingRequests'
  | 'terminatingPrevious'
  | 'verifyingVramClean'
  | 'spawningNewModel'
  | 'healthCheckReady'
  | 'failed';

/**
 * Progress event emitted during 4-step hot-swap execution (TASK-010).
 */
export interface SwapStepEvent {
  step: 1 | 2 | 3 | 4;
  totalSteps: 4;
  stage: HotSwapStage;
  stepName: string;
  percent: number;
  elapsedMs: number;
  message: string;
}

/**
 * Event payload emitted when model hot-swap finishes successfully (TASK-010).
 */
export interface ModelHotSwappedPayload {
  modelId: string;
  durationMs: number;
}
