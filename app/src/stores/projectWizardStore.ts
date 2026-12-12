import { invoke } from '@tauri-apps/api/core';
import { type UnlistenFn, listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import {
  type AiKickstartPromptRequest,
  type DeploymentProgressPayload,
  type DeploymentResultSummary,
  type ExecuteDeploymentRequest,
  type GeneratedFileArtifact,
  PROJECT_WIZARD_PROGRESS_EVENT,
  type ProjectInitFlags,
  type ProjectTemplateMetadata,
  type TemplateCategoryFilter,
  type ValidatePathRequest,
  type ValidatePathResponse,
  type WizardStep,
} from '../core/ipc/projectWizardTypes';

function formatIpcError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function buildFallbackTargetPath(parentPath: string, projectName: string): string {
  const trimmedParent = parentPath.trim().replace(/[\\/]+$/, '');
  const trimmedName = projectName.trim();
  if (!trimmedParent) {
    return trimmedName;
  }
  const separator = trimmedParent.includes('\\') ? '\\' : '/';
  return `${trimmedParent}${separator}${trimmedName}`;
}

function buildDeploymentRequest(state: ProjectWizardStoreState): ExecuteDeploymentRequest | null {
  const targetPath =
    state.validation?.fullPath?.trim() ||
    buildFallbackTargetPath(state.parentPath, state.projectName);
  const trimmedName = state.projectName.trim();
  if (!targetPath || !trimmedName) {
    return null;
  }
  return {
    templateId: state.selectedTemplateId ?? 'react-vite',
    targetPath,
    projectName: trimmedName,
    generatedFiles: state.generatedArtifacts.length > 0 ? state.generatedArtifacts : null,
    initGit: state.flags.initGit,
    createCp000: state.flags.createInitialCheckpoint,
    initRag: state.flags.initAdaptiveMemory,
  };
}

export function selectFilteredTemplates(
  templates: ProjectTemplateMetadata[],
  activeCategory: TemplateCategoryFilter,
): ProjectTemplateMetadata[] {
  if (activeCategory === 'all') {
    return templates;
  }
  return templates.filter((tpl) => tpl.category.trim().toLowerCase() === activeCategory);
}

export interface ProjectWizardStoreState {
  isOpen: boolean;
  step: WizardStep;
  templates: ProjectTemplateMetadata[];
  activeCategory: TemplateCategoryFilter;
  selectedTemplateId: string | null;
  projectName: string;
  parentPath: string;
  validation: ValidatePathResponse | null;
  flags: ProjectInitFlags;
  promptText: string;
  generatedArtifacts: GeneratedFileArtifact[];
  isLoadingTemplates: boolean;
  isValidating: boolean;
  isGeneratingAi: boolean;
  isDeploying: boolean;
  deploymentProgress: DeploymentProgressPayload | null;
  deploymentSummary: DeploymentResultSummary | null;
  error: string | null;

  openWizard: () => Promise<void>;
  closeWizard: () => void;
  setStep: (step: WizardStep) => void;
  setActiveCategory: (category: TemplateCategoryFilter) => void;
  selectTemplate: (templateId: string) => void;
  setProjectName: (name: string) => void;
  setParentPath: (path: string) => void;
  toggleFlag: (flag: keyof ProjectInitFlags) => void;
  setPromptText: (text: string) => void;
  loadTemplates: () => Promise<void>;
  validatePath: () => Promise<ValidatePathResponse | null>;
  applySuggestedName: () => Promise<void>;
  runAiKickstart: () => Promise<GeneratedFileArtifact[]>;
  abortAiKickstart: () => Promise<void>;
  executeDeployment: () => Promise<DeploymentResultSummary | null>;
  cancelDeployment: () => Promise<void>;
  initDeploymentProgressListener: () => Promise<UnlistenFn>;
  clearError: () => void;
  reset: () => void;
}

const DEFAULT_FLAGS: ProjectInitFlags = {
  initGit: true,
  createInitialCheckpoint: true,
  initAdaptiveMemory: true,
  configureVitest: true,
};

const INITIAL_STATE = {
  isOpen: false,
  step: 1 as WizardStep,
  templates: [] as ProjectTemplateMetadata[],
  activeCategory: 'all' as TemplateCategoryFilter,
  selectedTemplateId: null as string | null,
  projectName: 'my-local-app',
  parentPath: '',
  validation: null as ValidatePathResponse | null,
  flags: { ...DEFAULT_FLAGS },
  promptText: '',
  generatedArtifacts: [] as GeneratedFileArtifact[],
  isLoadingTemplates: false,
  isValidating: false,
  isGeneratingAi: false,
  isDeploying: false,
  deploymentProgress: null as DeploymentProgressPayload | null,
  deploymentSummary: null as DeploymentResultSummary | null,
  error: null as string | null,
};

export const useProjectWizardStore = create<ProjectWizardStoreState>((set, get) => ({
  ...INITIAL_STATE,

  openWizard: async () => {
    set({
      isOpen: true,
      step: 1,
      error: null,
      deploymentProgress: null,
      deploymentSummary: null,
    });
    if (get().templates.length === 0) {
      await get().loadTemplates();
    }
  },

  closeWizard: () => {
    if (get().isDeploying) {
      return;
    }
    set({ isOpen: false, error: null });
  },

  setStep: (step) => {
    if (get().isDeploying) {
      return;
    }
    set({ step, error: null });
  },

  setActiveCategory: (activeCategory) => {
    set({ activeCategory });
  },

  selectTemplate: (templateId) => {
    set({ selectedTemplateId: templateId, error: null });
  },

  setProjectName: (projectName) => {
    set({ projectName, validation: null, error: null });
  },

  setParentPath: (parentPath) => {
    set({ parentPath, validation: null, error: null });
  },

  toggleFlag: (flag) => {
    set((state) => ({
      flags: {
        ...state.flags,
        [flag]: !state.flags[flag],
      },
    }));
  },

  setPromptText: (promptText) => {
    set({ promptText });
  },

  loadTemplates: async () => {
    if (get().isLoadingTemplates) {
      return;
    }
    set({ isLoadingTemplates: true, error: null });
    try {
      const templates = await invoke<ProjectTemplateMetadata[]>('cmd_project_wizard_get_templates');
      const currentSelected = get().selectedTemplateId;
      const stillValid = templates.some((tpl) => tpl.id === currentSelected);
      set({
        templates,
        selectedTemplateId: stillValid ? currentSelected : (templates[0]?.id ?? null),
        isLoadingTemplates: false,
      });
    } catch (err) {
      set({
        isLoadingTemplates: false,
        error: `Не удалось загрузить каталог шаблонов: ${formatIpcError(err)}`,
      });
    }
  },

  validatePath: async () => {
    const { isValidating, parentPath, projectName } = get();
    if (isValidating) {
      return null;
    }
    if (!parentPath.trim() || !projectName.trim()) {
      set({ validation: null });
      return null;
    }
    set({ isValidating: true, error: null });
    try {
      const request: ValidatePathRequest = {
        parentDirectory: parentPath.trim(),
        projectName: projectName.trim(),
      };
      const response = await invoke<ValidatePathResponse>('cmd_project_wizard_validate_path', {
        request,
      });
      set({ validation: response, isValidating: false });
      return response;
    } catch (err) {
      set({
        isValidating: false,
        error: `Ошибка проверки пути проекта: ${formatIpcError(err)}`,
      });
      return null;
    }
  },

  applySuggestedName: async () => {
    const suggested = get().validation?.suggestedResolvedName;
    if (!suggested) {
      return;
    }
    set({ projectName: suggested, validation: null, error: null });
    await get().validatePath();
  },

  runAiKickstart: async () => {
    const { isGeneratingAi, promptText, selectedTemplateId } = get();
    if (isGeneratingAi) {
      return [];
    }
    const trimmedPrompt = promptText.trim();
    if (!trimmedPrompt) {
      set({ error: 'Введите описание задачи для AI Project Kickstart или пропустите шаг.' });
      return [];
    }
    const templateId = selectedTemplateId ?? 'react-vite';
    set({ isGeneratingAi: true, error: null });
    try {
      const request: AiKickstartPromptRequest = {
        prompt: trimmedPrompt,
        stackType: templateId,
        templateId,
        maxTokens: 512,
        temperature: 0.2,
      };
      const artifacts = await invoke<GeneratedFileArtifact[]>(
        'cmd_project_wizard_start_ai_kickstart',
        { request },
      );
      set({ generatedArtifacts: artifacts, isGeneratingAi: false });
      return artifacts;
    } catch (err) {
      set({
        isGeneratingAi: false,
        error: `Ошибка генерации AI Kickstart: ${formatIpcError(err)}`,
      });
      return [];
    }
  },

  abortAiKickstart: async () => {
    if (!get().isGeneratingAi) {
      return;
    }
    try {
      await invoke<void>('cmd_project_wizard_abort_ai_kickstart');
    } catch (err) {
      set({ error: `Не удалось отменить генерацию: ${formatIpcError(err)}` });
    } finally {
      set({ isGeneratingAi: false });
    }
  },

  executeDeployment: async () => {
    const state = get();
    if (state.isDeploying) {
      return null;
    }
    const request = buildDeploymentRequest(state);
    if (!request) {
      set({ error: 'Укажите имя проекта и родительскую папку перед развертыванием.' });
      return null;
    }
    set({
      isDeploying: true,
      step: 4,
      error: null,
      deploymentSummary: null,
      deploymentProgress: {
        currentStep: 1,
        totalSteps: 5,
        stepName: 'Распаковка шаблона',
        percentage: 5,
        speedInfo: null,
      },
    });
    try {
      const summary = await invoke<DeploymentResultSummary>(
        'cmd_project_wizard_execute_deployment',
        { request },
      );
      set({
        isDeploying: false,
        deploymentSummary: summary,
        deploymentProgress: {
          currentStep: 5,
          totalSteps: 5,
          stepName: 'Готово',
          percentage: 100,
          speedInfo: `${summary.indexedFilesCount} файлов в RAG`,
        },
      });
      return summary;
    } catch (err) {
      set({
        isDeploying: false,
        deploymentProgress: null,
        error: `Развертывание прервано (выполнен Clean Rollback): ${formatIpcError(err)}`,
      });
      return null;
    }
  },

  cancelDeployment: async () => {
    if (!get().isDeploying) {
      return;
    }
    try {
      await invoke<void>('cmd_project_wizard_cancel_deployment');
    } catch (err) {
      set({ error: `Не удалось отменить развертывание: ${formatIpcError(err)}` });
    }
  },

  initDeploymentProgressListener: async () => {
    try {
      return await listen<DeploymentProgressPayload>(PROJECT_WIZARD_PROGRESS_EVENT, (event) => {
        set({ deploymentProgress: event.payload });
      });
    } catch {
      return () => {};
    }
  },

  clearError: () => set({ error: null }),

  reset: () => set({ ...INITIAL_STATE, flags: { ...DEFAULT_FLAGS } }),
}));
