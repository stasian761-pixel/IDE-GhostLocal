import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  DisplayResolution,
  GgufHeaderMetadata,
  GgufVramFitDto,
  ImportedGgufModelDto,
} from '../core/ipc/ggufTypes';
import { useModelHubStore } from './modelHubStore';
import { useModelRegistryStore } from './modelRegistryStore';

const DEFAULT_TARGET_CONTEXT_TOKENS = 8192;

export interface GgufInspectorState {
  selectedModelId: string | null;
  selectedFilePath: string | null;
  metadata: GgufHeaderMetadata | null;
  vramFit: GgufVramFitDto | null;
  displayResolution: DisplayResolution;
  targetContextTokens: number;
  isInspecting: boolean;
  isImporting: boolean;
  error: string | null;
  statusMessage: string | null;

  inspectLocalModel: (modelId: string, filePath: string) => Promise<boolean>;
  recalculateFit: (
    filePath: string,
    targetContextTokens: number,
    displayResolution: DisplayResolution,
  ) => Promise<GgufVramFitDto | null>;
  importGgufFile: (filePath: string) => Promise<ImportedGgufModelDto | null>;
  clearError: () => void;
  reset: () => void;
}

const initialState = {
  selectedModelId: null as string | null,
  selectedFilePath: null as string | null,
  metadata: null as GgufHeaderMetadata | null,
  vramFit: null as GgufVramFitDto | null,
  displayResolution: '1080p' as DisplayResolution,
  targetContextTokens: DEFAULT_TARGET_CONTEXT_TOKENS,
  isInspecting: false,
  isImporting: false,
  error: null as string | null,
  statusMessage: null as string | null,
};

function extractErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isGgufFilePath(filePath: string): boolean {
  return filePath.trim().toLowerCase().endsWith('.gguf');
}

export const useGgufInspectorStore = create<GgufInspectorState>((set, get) => ({
  ...initialState,

  inspectLocalModel: async (modelId, filePath) => {
    if (get().isInspecting) {
      return false;
    }
    const trimmedPath = filePath.trim();
    if (!trimmedPath) {
      set({ error: 'Путь к локальному GGUF-файлу не указан.' });
      return false;
    }

    const { targetContextTokens, displayResolution } = get();
    set({
      isInspecting: true,
      selectedModelId: modelId,
      selectedFilePath: trimmedPath,
      error: null,
      statusMessage: null,
    });

    try {
      const [metadata, vramFit] = await Promise.all([
        invoke<GgufHeaderMetadata>('cmd_gguf_parse_metadata', { filePath: trimmedPath }),
        invoke<GgufVramFitDto>('cmd_gguf_calculate_vram_fit', {
          filePath: trimmedPath,
          targetContextTokens,
          displayResolution,
        }),
      ]);
      set({ metadata, vramFit, isInspecting: false });
      return true;
    } catch (err) {
      set({
        isInspecting: false,
        error: `Не удалось проинспектировать GGUF-модель: ${extractErrorMessage(err)}`,
      });
      return false;
    }
  },

  recalculateFit: async (filePath, targetContextTokens, displayResolution) => {
    if (get().isInspecting) {
      return null;
    }
    const trimmedPath = filePath.trim();
    if (!trimmedPath) {
      set({ error: 'Выберите локальную GGUF-модель для расчёта VRAM Fit.' });
      return null;
    }

    set({
      isInspecting: true,
      targetContextTokens,
      displayResolution,
      error: null,
    });

    try {
      const vramFit = await invoke<GgufVramFitDto>('cmd_gguf_calculate_vram_fit', {
        filePath: trimmedPath,
        targetContextTokens,
        displayResolution,
      });
      set({ vramFit, isInspecting: false });
      return vramFit;
    } catch (err) {
      set({
        isInspecting: false,
        error: `Не удалось пересчитать VRAM Fit: ${extractErrorMessage(err)}`,
      });
      return null;
    }
  },

  importGgufFile: async (filePath) => {
    if (get().isImporting) {
      return null;
    }
    const trimmedPath = filePath.trim();
    if (!trimmedPath || !isGgufFilePath(trimmedPath)) {
      set({ error: 'Поддерживается импорт только файлов с расширением .gguf.' });
      return null;
    }

    set({ isImporting: true, error: null, statusMessage: null });

    try {
      const imported = await invoke<ImportedGgufModelDto>('cmd_gguf_import_local_model', {
        filePath: trimmedPath,
      });
      await Promise.all([
        useModelRegistryStore.getState().fetchModels(),
        useModelHubStore.getState().loadCatalog(),
      ]);
      set({
        selectedModelId: imported.modelId,
        selectedFilePath: imported.ggufPath,
        metadata: imported.metadata,
        vramFit: imported.vramFit,
        isImporting: false,
        statusMessage: `Модель «${imported.modelName}» импортирована в локальный реестр.`,
      });
      return imported;
    } catch (err) {
      set({
        isImporting: false,
        error: `Ошибка импорта GGUF-файла: ${extractErrorMessage(err)}`,
      });
      return null;
    }
  },

  clearError: () => {
    set({ error: null });
  },

  reset: () => {
    set({ ...initialState });
  },
}));
