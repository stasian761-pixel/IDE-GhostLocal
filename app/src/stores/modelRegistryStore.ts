import { invoke } from '@tauri-apps/api/core';
import { type UnlistenFn, listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import type {
  ModelHotSwappedPayload,
  ModelLoraAdapter,
  RegisteredModel,
  SwapStepEvent,
} from '../core/ipc/types';

export type { ModelLoraAdapter } from '../core/ipc/types';

export interface AttachLoraAdapterParams {
  modelId: string;
  displayName?: string;
  loraGgufPath: string;
  scale?: number;
}

export interface UpdateLoraAdapterParams {
  modelId: string;
  adapterId: string;
  scale?: number;
  isEnabled?: boolean;
}

export interface ModelRegistryState {
  models: RegisteredModel[];
  activeModel: RegisteredModel | null;
  isSwapping: boolean;
  currentStep: SwapStepEvent | null;
  swapDurationMs: number | null;
  error: string | null;
  isInitialized: boolean;

  lorasByModel: Record<string, ModelLoraAdapter[]>;
  loraLoading: boolean;
  loraError: string | null;

  fetchModels: () => Promise<void>;
  switchModel: (modelId: string) => Promise<number | undefined>;
  unloadModel: () => Promise<void>;
  deleteModel: (modelId: string) => Promise<void>;
  setCurrentStep: (step: SwapStepEvent | null) => void;
  resetError: () => void;
  initListeners: () => Promise<() => void>;

  fetchModelLoras: (modelId: string) => Promise<void>;
  attachLoraAdapter: (params: AttachLoraAdapterParams) => Promise<ModelLoraAdapter | null>;
  updateLoraAdapter: (params: UpdateLoraAdapterParams) => Promise<ModelLoraAdapter | null>;
  removeLoraAdapter: (modelId: string, adapterId: string) => Promise<boolean>;
  applyLoraHotSwap: (modelId: string) => Promise<number | undefined>;
  clearLoraError: () => void;
}

function extractErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export const useModelRegistryStore = create<ModelRegistryState>((set, get) => ({
  models: [],
  activeModel: null,
  isSwapping: false,
  currentStep: null,
  swapDurationMs: null,
  error: null,
  isInitialized: false,

  lorasByModel: {},
  loraLoading: false,
  loraError: null,

  fetchModels: async () => {
    try {
      const models = await invoke<RegisteredModel[]>('cmd_get_registered_models');
      const active = models.find((m) => m.isActive) || null;
      set({ models, activeModel: active, isInitialized: true });
      if (active) {
        await get().fetchModelLoras(active.id);
      }
    } catch (err) {
      set({ error: `Ошибка загрузки реестра моделей: ${extractErrorMessage(err)}` });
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
      set({
        isSwapping: false,
        error: `Сбой горячей смены модели: ${extractErrorMessage(err)}`,
      });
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
      set({
        isSwapping: false,
        error: `Ошибка выгрузки модели: ${extractErrorMessage(err)}`,
      });
    }
  },

  deleteModel: async (modelId: string) => {
    try {
      await invoke('cmd_delete_registered_model', { modelId });
      await get().fetchModels();
    } catch (err) {
      set({ error: `Ошибка удаления модели: ${extractErrorMessage(err)}` });
    }
  },

  setCurrentStep: (step: SwapStepEvent | null) => {
    set({ currentStep: step });
  },

  resetError: () => {
    set({ error: null });
  },

  fetchModelLoras: async (modelId: string) => {
    set({ loraLoading: true, loraError: null });
    try {
      const result = await invoke<ModelLoraAdapter[]>('cmd_list_model_loras', { modelId });
      const adapters = Array.isArray(result) ? result : [];
      set((state) => ({
        lorasByModel: { ...state.lorasByModel, [modelId]: adapters },
        loraLoading: false,
      }));
    } catch (err) {
      set({
        loraLoading: false,
        loraError: `Ошибка загрузки LoRA-адаптеров: ${extractErrorMessage(err)}`,
      });
    }
  },

  attachLoraAdapter: async (params: AttachLoraAdapterParams) => {
    set({ loraLoading: true, loraError: null });
    try {
      const created = await invoke<ModelLoraAdapter>('cmd_attach_lora_adapter', {
        modelId: params.modelId,
        displayName: params.displayName ?? null,
        loraGgufPath: params.loraGgufPath,
        scale: params.scale ?? 1.0,
      });
      set((state) => {
        const existing = state.lorasByModel[params.modelId] ?? [];
        return {
          lorasByModel: {
            ...state.lorasByModel,
            [params.modelId]: [...existing, created],
          },
          loraLoading: false,
        };
      });
      return created;
    } catch (err) {
      set({
        loraLoading: false,
        loraError: `Не удалось прикрепить LoRA-адаптер: ${extractErrorMessage(err)}`,
      });
      return null;
    }
  },

  updateLoraAdapter: async (params: UpdateLoraAdapterParams) => {
    set({ loraError: null });
    try {
      const updated = await invoke<ModelLoraAdapter>('cmd_update_lora_adapter', {
        adapterId: params.adapterId,
        scale: params.scale ?? null,
        isEnabled: params.isEnabled ?? null,
      });
      set((state) => {
        const existing = state.lorasByModel[params.modelId] ?? [];
        const nextList = existing.map((item) => (item.id === updated.id ? updated : item));
        return {
          lorasByModel: { ...state.lorasByModel, [params.modelId]: nextList },
        };
      });
      return updated;
    } catch (err) {
      set({
        loraError: `Ошибка обновления LoRA-адаптера: ${extractErrorMessage(err)}`,
      });
      return null;
    }
  },

  removeLoraAdapter: async (modelId: string, adapterId: string) => {
    set({ loraError: null });
    try {
      await invoke('cmd_remove_lora_adapter', { adapterId });
      set((state) => {
        const existing = state.lorasByModel[modelId] ?? [];
        return {
          lorasByModel: {
            ...state.lorasByModel,
            [modelId]: existing.filter((item) => item.id !== adapterId),
          },
        };
      });
      return true;
    } catch (err) {
      set({
        loraError: `Ошибка удаления LoRA-адаптера: ${extractErrorMessage(err)}`,
      });
      return false;
    }
  },

  applyLoraHotSwap: async (modelId: string) => {
    if (get().isSwapping) {
      return undefined;
    }
    set({ isSwapping: true, error: null, loraError: null, currentStep: null });
    try {
      const durationMs = await invoke<number>('cmd_apply_lora_hot_swap', { modelId });
      await get().fetchModels();
      set({ isSwapping: false, swapDurationMs: durationMs });
      return durationMs;
    } catch (err) {
      set({
        isSwapping: false,
        loraError: `Сбой применения LoRA (Hot-Swap): ${extractErrorMessage(err)}`,
      });
      return undefined;
    }
  },

  clearLoraError: () => {
    set({ loraError: null });
  },

  initListeners: async () => {
    const unlisteners: UnlistenFn[] = [];

    const unlistenProgress = await listen<SwapStepEvent>('sidecar:swap_progress', (event) => {
      set({ currentStep: event.payload });
    });
    unlisteners.push(unlistenProgress);

    const unlistenSwapped = await listen<ModelHotSwappedPayload>('model-hot-swapped', (event) => {
      set({ isSwapping: false, swapDurationMs: event.payload.durationMs });
      void get().fetchModels();
    });
    unlisteners.push(unlistenSwapped);

    const unlistenUnloaded = await listen('model-unloaded', () => {
      set({ isSwapping: false, activeModel: null });
      void get().fetchModels();
    });
    unlisteners.push(unlistenUnloaded);

    return () => {
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  },
}));
