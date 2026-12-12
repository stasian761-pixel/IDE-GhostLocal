export type ExtensionStatus =
  | 'pending'
  | 'auditing'
  | 'awaiting_approval'
  | 'installing'
  | 'installed'
  | 'disabled'
  | 'failed'
  | 'blocked_by_shield';

export interface ExtensionPackageMetadata {
  id: string;
  identifier: string;
  name: string;
  displayName: string;
  version: string;
  description: string;
  author: string;
  category: string;
  entryPoint: string | null;
  installPath: string;
  status: ExtensionStatus;
  isEnabled: boolean;
  isShieldVerified: boolean;
  packageSha256: string;
  preInstallCheckpointId: string | null;
  manifestJson: string;
  fileSizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShieldAuditVerdict {
  isClean: boolean;
  hasNetworkSockets: boolean;
  detectedSocketPatterns: string[];
  requestsFilesystemOutsideSandbox: boolean;
  containsNativeBinaries: boolean;
  detectedBinaries: string[];
  verdictCode: string;
  scannedFilesCount: number;
  auditElapsedMs: number;
}

export interface ExtensionAuditResult {
  metadata: ExtensionPackageMetadata;
  verdict: ShieldAuditVerdict;
}

export interface InstallVsixResult {
  extensionId: string;
  identifier: string;
  preInstallCheckpointId: string | null;
  installDirectory: string;
  isEnabled: boolean;
  verdict: ShieldAuditVerdict;
  captureElapsedMs: number;
}

export interface ExtensionCheckpointDto {
  checkpointId: string;
  reason: string;
  createdAt: string;
  extensionCount: number;
  compressedSizeBytes: number;
}

export interface RollbackExtensionResult {
  checkpointId: string;
  restoredExtensionsCount: number;
  removedDirectories: string[];
  elapsedMs: number;
}

export type PluginCategoryFilter =
  | 'all'
  | 'installed'
  | 'ai-skills'
  | 'lsp'
  | 'themes'
  | 'tools'
  | 'disabled';
