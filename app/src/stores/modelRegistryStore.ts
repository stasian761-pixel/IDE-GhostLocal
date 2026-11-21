import { invoke } from '@tauri-apps/api/core';
import { type UnlistenFn, listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import type { ModelHotSwappedPayload, RegisteredModel, SwapStepEvent } from '../core/ipc/types';

export interface ModelRegistryState {
  models: RegisteredModel[];
  activeModel: RegisteredModel | null;
  isSwapping: boolean;
  currentStep: SwapStepEvent | null;
  swapDurationMs: number | null;
  error: string | null;
  isInitialized: boolean;

  fetchModels: () => Promise<void>;
  switchModel: (modelId: string) => Promise<number | undefined>;
  unloadModel: () => Promise<void>;
  deleteModel: (modelId: string) => Promise<void>;
  setCurrentStep: (step: SwapStepEvent | null) => void;
  resetError: () => void;
  initListeners: () => Promise<() => void>;
}

export const useModelRegistryStore = create<ModelRegistryState>((set, get) => ({
  models: [],
  activeModel: null,
  isSwapping: false,
  currentStep: null,
  swapDurationMs: null,
  error: null,
  isInitialized: false,

  fetchModels: async () => {
    try {
      const models = await invoke<RegisteredModel[]>('cmd_get_registered_models');
      const active = models.find((m) => m.isActive) || null;
      set({ models, activeModel: active, isInitialized: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка загрузки реестра моделей: ${message}` });
    }
  },

  switchModel: async (modelId: string) => {
    const { activeModel, isSwapping } = get();
    if (isSwapping || (activeModel && activeModel.id === modelId)) {
      return undefined;
    }

    set({ isSwapping: true, error: null, currentStep: null });

    try {
      const durationMs = await invoke<number>('cmd_switch_active_model', { modelId });
      await get().fetchModels();
      set({ isSwapping: false, swapDurationMs: durationMs });
      return durationMs;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ isSwapping: false, error: `Сбой горячей смены модели: ${message}` });
      return undefined;
    }
  },

  unloadModel: async () => {
    set({ isSwapping: true, error: null });
    try {
      await invoke('cmd_unload_active_model');
      await get().fetchModels();
      set({ isSwapping: false, activeModel: null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ isSwapping: false, error: `Ошибка выгрузки модели: ${message}` });
    }
  },

  deleteModel: async (modelId: string) => {
    try {
      await invoke('cmd_delete_registered_model', { modelId });
      await get().fetchModels();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка удаления модели: ${message}` });
    }
  },

  setCurrentStep: (step: SwapStepEvent | null) => {
    set({ currentStep: step });
  },

  resetError: () => {
    set({ error: null });
  },

  initListeners: async () => {
    const unlisteners: UnlistenFn[] = [];

    const unlistenProgress = await listen<SwapStepEvent>('sidecar:swap_progress', (event) => {
      set({ currentStep: event.payload });
    });
    unlisteners.push(unlistenProgress);

    const unlistenSwapped = await listen<ModelHotSwappedPayload>('model-hot-swapped', (event) => {
      set({ isSwapping: false, swapDurationMs: event.payload.durationMs });
      get().fetchModels();
    });
    unlisteners.push(unlistenSwapped);

    const unlistenUnloaded = await listen('model-unloaded', () => {
      set({ isSwapping: false, activeModel: null });
      get().fetchModels();
    });
    unlisteners.push(unlistenUnloaded);

    return () => {
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  },
}));
