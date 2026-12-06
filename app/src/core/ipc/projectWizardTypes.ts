export type WizardStep = 1 | 2 | 3 | 4;

export type TemplateCategoryFilter = 'all' | 'web' | 'desktop' | 'rust' | 'python' | 'blank';

export const PROJECT_WIZARD_PROGRESS_EVENT = 'project-wizard:deployment-progress';

export interface ProjectTemplateMetadata {
  id: string;
  name: string;
  displayName: string;
  description: string;
  category: string;
  stackTags: string[];
  icon: string;
  archivePath: string;
  defaultEntryFile: string;
  hasPreconfiguredTests: boolean;
}

export interface ValidatePathRequest {
  parentDirectory: string;
  projectName: string;
}

export interface ValidatePathResponse {
  isValid: boolean;
  fullPath: string;
  errorCode: string | null;
  isCollision: boolean;
  suggestedResolvedName: string | null;
  fileCountInTarget: number;
}

export interface ProjectInitFlags {
  initGit: boolean;
  createInitialCheckpoint: boolean;
  initAdaptiveMemory: boolean;
  configureVitest: boolean;
}

export interface AiKickstartPromptRequest {
  prompt: string;
  stackType: string;
  templateId: string;
  maxTokens?: number;
  temperature?: number;
}

export interface GeneratedFileArtifact {
  relativePath: string;
  content: string;
  fileType: string;
  syntaxValid: boolean;
}

export interface DeploymentProgressPayload {
  currentStep: number;
  totalSteps: number;
  stepName: string;
  percentage: number;
  speedInfo: string | null;
}

export interface ExecuteDeploymentRequest {
  templateId: string;
  targetPath: string;
  projectName: string;
  generatedFiles?: GeneratedFileArtifact[] | null;
  initGit: boolean;
  createCp000: boolean;
  initRag: boolean;
}

export interface DeploymentResultSummary {
  projectPath: string;
  gitCommitHash: string;
  checkpointId: string;
  indexedFilesCount: number;
  generatedFiles: string[];
  elapsedTotalMs: number;
}
