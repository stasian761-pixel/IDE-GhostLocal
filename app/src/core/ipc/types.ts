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

/**
 * Recent project record displayed on Welcome Screen (TASK-011 / FEAT-SCR01-001).
 */
export interface RecentProjectDto {
  id: string;
  name: string;
  path: string;
  gitBranch?: string | null;
  isPinned: boolean;
  lastOpenedAt: string;
  existsOnDisk: boolean;
  fileCount?: number | null;
}

/**
 * Live hardware and inference engine status summary on Welcome Screen (TASK-011 / FEAT-SCR01-002).
 */
export interface HardwareStatusDto {
  gpuName: string;
  gpuVramFreeMb: number;
  gpuVramTotalMb: number;
  systemRamFreeMb: number;
  systemRamTotalMb: number;
  vulkanReady: boolean;
  sidecarStatus: 'ready' | 'download_needed' | 'not_initialized' | string;
}

/**
 * Air-Gapped Network Shield isolation status on Welcome Screen (TASK-011 / FEAT-SCR01-004).
 */
export interface AirGappedStatusDto {
  isAirGapped: boolean;
  outboundBytesTotal: number;
  activeExternalSockets: number;
  policy: 'STRICT_OFFLINE' | 'ALLOWLIST' | string;
}

/**
 * File tree node for the workspace explorer (TASK-012 / FEAT-SCR02-005).
 */
export interface FileTreeNode {
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  sizeBytes?: number | null;
  gitStatus?: 'modified' | 'untracked' | 'deleted' | 'clean' | string | null;
  children?: FileTreeNode[] | null;
}

/**
 * Result payload returned from reading a source file (TASK-012).
 */
export interface FileReadResult {
  content: string;
  lineEnding: 'CRLF' | 'LF' | string;
  encoding: string;
  isReadonly: boolean;
  mtimeMs: number;
}

/**
 * Payload for atomic file write operations (TASK-012).
 */
export interface FileWritePayload {
  filePath: string;
  content: string;
  expectedMtimeMs?: number | null;
}

/**
 * Workspace editor tab session representation (TASK-012).
 */
export interface EditorTab {
  id: string;
  filePath: string;
  fileName: string;
  isDirty: boolean;
  mtimeMs: number;
  content: string;
  savedContent: string;
  tabType?: 'editor' | 'side-question';
  initialQuote?: string;
}

/**
 * Editor selection range for Inline Agent Ctrl+K (TASK-013 / FEAT-SCR02-006).
 */
export interface InlineTargetRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

/**
 * Request payload for inline code generation (TASK-013).
 */
export interface InlinePromptRequest {
  projectId?: string | null;
  filePath: string;
  userPrompt: string;
  selectedCode: string;
  prefixContext: string;
  suffixContext: string;
  mentionedFiles: string[];
  maxTokens?: number;
  temperature?: number;
}

/**
 * Streaming token chunk emitted from Tauri Channel during generation (TASK-013).
 */
export interface InlineStreamChunk {
  deltaText: string;
  tokensGenerated: number;
  tokensPerSecond: number;
  isFinished: boolean;
  finishReason?: string | null;
}

/**
 * Context file snippet attached via @file mention (TASK-013).
 */
export interface ContextFileSnippet {
  path: string;
  name: string;
  content: string;
  sizeBytes: number;
}

/**
 * Diff line change status: equal, delete, insert (TASK-014).
 */
export type DiffChangeTag = 'equal' | 'delete' | 'insert';

/**
 * Intra-line word/character chunk representation (TASK-014).
 */
export interface DiffSubChunk {
  tag: DiffChangeTag;
  text: string;
}

/**
 * Single line representation in a diff hunk (TASK-014).
 */
export interface DiffLine {
  tag: DiffChangeTag;
  oldLineNum?: number | null;
  newLineNum?: number | null;
  content: string;
  subChunks: DiffSubChunk[];
}

/**
 * Diff hunk block containing modified lines and boundaries (TASK-014).
 */
export interface DiffHunk {
  id: string;
  oldStart: number;
  oldLinesCount: number;
  newStart: number;
  newLinesCount: number;
  lines: DiffLine[];
}

/**
 * Complete diff calculation result for a file (TASK-014).
 */
export interface FileDiffCalculationResult {
  filePath: string;
  totalAdditions: number;
  totalDeletions: number;
  hunks: DiffHunk[];
}

/**
 * Payload for applying full patched file content (TASK-014).
 */
export interface ApplyPatchPayload {
  projectId?: string | null;
  filePath: string;
  patchedContent: string;
  triggerSource: string;
  promptSummary: string;
}

/**
 * Role of the subagent in the pipeline (TASK-015 / FEAT-SCR02-008).
 */
export type SubagentRole = 'coder' | 'reviewer';

/**
 * Status of the autonomous multi-agent pipeline (TASK-015).
 */
export type PipelineStatus =
  | 'idle'
  | 'coder_generating'
  | 'reviewer_verifying'
  | 'review_passed'
  | 'review_failed'
  | 'max_iterations_exceeded'
  | 'aborted';

/**
 * Headless test execution metrics report (TASK-015).
 */
export interface TestExecutionReport {
  totalTests: number;
  passedTests: number;
  failedTests: number;
  executionTimeMs: number;
  rawStdout: string;
  rawStderr: string;
  errorStackSummary?: string | null;
}

/**
 * Streaming step update from subagent pipeline channel (TASK-015).
 */
export interface PipelineStepUpdate {
  sessionId: string;
  currentIteration: number;
  status: PipelineStatus;
  activeRole: SubagentRole;
  streamDelta?: string | null;
  testReport?: TestExecutionReport | null;
  patchDiff?: string | null;
  explanation?: string | null;
}

export interface ContextAttachment {
  id: string;
  type: 'file' | 'folder' | 'code_snippet';
  path: string;
  name: string;
  lineRange?: { start: number; end: number };
  previewText?: string;
}

/**
 * Chat message representation in AgentSidebar (TASK-015).
 */
export interface AgentMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'coder' | 'reviewer' | 'system';
  content: string;
  timestamp: number;
  iteration?: number;
  status?: PipelineStatus;
  testReport?: TestExecutionReport | null;
  patchDiff?: string | null;
  attachments?: ContextAttachment[];
}

/**
 * Request payload for creating a checkpoint snapshot (TASK-016).
 */
export interface CreateCheckpointPayload {
  message: string;
  triggerType: string;
  files: string[];
}

/**
 * Summary DTO of an atomic checkpoint (TASK-016).
 */
export interface CheckpointDto {
  id: string;
  message: string;
  triggerType: string;
  totalFiles: number;
  compressedSizeBytes: number;
  gitCommitHash?: string | null;
  createdAt: string;
}

/**
 * File record inside a checkpoint snapshot (TASK-016).
 */
export interface CheckpointFileDto {
  id: string;
  checkpointId: string;
  filePath: string;
  fileHashSha256: string;
  originalSizeBytes: number;
  compressedSizeBytes: number;
}

/**
 * Detailed checkpoint view with associated files (TASK-016).
 */
export interface CheckpointDetailsDto {
  id: string;
  message: string;
  triggerType: string;
  totalFiles: number;
  compressedSizeBytes: number;
  gitCommitHash?: string | null;
  createdAt: string;
  files: CheckpointFileDto[];
}

/**
 * Result returned upon completing an atomic rollback (TASK-016).
 */
export interface RollbackResult {
  success: boolean;
  restoredFilesCount: number;
  elapsedMs: number;
  safetyCheckpointId: string;
  rolledBackToCheckpointId: string;
}

/**
 * Item in the paginated timeline of checkpoints (TASK-017 / FEAT-SCR04-006).
 */
export interface CheckpointListItemDto {
  id: string;
  message: string;
  triggerType: string;
  totalFiles: number;
  compressedSizeBytes: number;
  isPinned: boolean;
  tags: string[];
  createdAt: string;
}

/**
 * Storage statistics and quota consumption for checkpoints (TASK-017 / FEAT-SCR04-010).
 */
export interface CheckpointStorageStatsDto {
  totalCheckpointsCount: number;
  totalPinnedCount: number;
  databaseFileSizeBytes: number;
  checkpointsBlobSizeBytes: number;
  quotaLimitBytes: number;
  storageHealth: 'normal' | 'warning' | 'critical';
}

/**
 * Configuration for retention and auto-pruning policies (TASK-017).
 */
export interface RetentionPolicyConfig {
  maxAgeDays?: number;
  maxCheckpointsCount?: number;
  quotaLimitMb?: number;
}

/**
 * Terminal session model for bottom panel manager (TASK-018 / FEAT-SCR02-009).
 */
export interface TerminalSession {
  id: string;
  title: string;
  type: 'terminal' | 'sidecar_logs';
  cwd?: string;
  isRunning: boolean;
}

/**
 * Live hardware and git telemetry DTO (TASK-019 / FEAT-SCR02-010).
 */
export interface LiveTelemetryDto {
  vramUsedMb: number;
  vramTotalMb: number;
  vramWarningThresholdMb: number;
  isVramWarning: boolean;
  isVramCritical: boolean;
  ramUsedMb: number;
  ramTotalMb: number;
  tokensPerSecondEma: number;
  isGenerating: boolean;
  airGappedShieldOk: boolean;
  gitBranch: string | null;
  gitDirtyCount: number;
}

/**
 * Payload for registering a learned anti-pattern rule from error rollback (TASK-019 / FEAT-SCR04-009).
 */
export interface CreateRuleFromErrorPayload {
  checkpointId?: string | null;
  ruleTitle: string;
  ruleCategory: string;
  instruction: string;
  examplesBad?: string | null;
  examplesGood?: string | null;
}

/**
 * Payload for exporting checkpoint to Git commit (TASK-019 / FEAT-SCR04-009).
 */
export interface ExportGitCommitPayload {
  checkpointId: string;
  commitMessage: string;
  authorName?: string | null;
  authorEmail?: string | null;
}

/**
 * Learned error/antipattern rule retrieved from project.db (TASK-019 / TASK-020).
 */
export interface LearnedRuleDto {
  id: string;
  ruleCategory: string;
  ruleText: string;
  triggerPattern: string;
  confidenceScore: number;
  isActive: boolean;
  upvotes: number;
  downvotes: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Git commit summary item (SCR-09 / Git Manager).
 */
export interface GitCommitDto {
  hash: string;
  shortHash: string;
  message: string;
  author: string;
  date: string;
}

/**
 * Git branches and status summary (SCR-09 / Git Manager).
 */
export interface GitBranchesInfoDto {
  currentBranch: string;
  branches: string[];
  dirtyCount: number;
  commits: GitCommitDto[];
}

/**
 * Result of executing a Git action (pull, push, merge, checkout).
 */
export interface GitActionResultDto {
  success: boolean;
  message: string;
  action: string;
}
