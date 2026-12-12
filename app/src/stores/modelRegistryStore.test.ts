import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelLoraAdapter, RegisteredModel } from '../core/ipc/types';
import { useModelRegistryStore } from './modelRegistryStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

const mockModels: RegisteredModel[] = [
  {
    id: 'qwen2.5-coder-7b',
    modelName: 'Qwen 2.5 Coder 7B Instruct',
    ggufPath: 'models/qwen2.5-coder-7b.gguf',
    parameterSize: '7B',
    quantization: 'Q5_K_M',
    contextLength: 16384,
    nGpuLayers: 28,
    isActive: true,
    createdAt: '2026-11-21',
    updatedAt: '2026-11-21',
    fileSizeMb: 4400,
    memoryPlacement: '100% VRAM (28/28 слоев)',
    isEmbeddingModel: false,
  },
  {
    id: 'qwen2.5-coder-14b',
    modelName: 'Qwen 2.5 Coder 14B Instruct',
    ggufPath: 'models/qwen2.5-coder-14b.gguf',
    parameterSize: '14B',
    quantization: 'Q4_K_M',
    contextLength: 16384,
    nGpuLayers: 30,
    isActive: false,
    createdAt: '2026-11-21',
    updatedAt: '2026-11-21',
    fileSizeMb: 9200,
    memoryPlacement: 'Гибрид: 30 VRAM + 18 RAM',
    isEmbeddingModel: false,
  },
];

const mockLora1: ModelLoraAdapter = {
  id: 'lora-1',
  modelId: 'qwen2.5-coder-7b',
  displayName: 'lora_dialogues.gguf',
  loraGgufPath: 'C:/loras/lora_dialogues.gguf',
  scale: 0.6,
  isEnabled: true,
  sortOrder: 0,
  fileSizeMb: 145,
  createdAt: '2026-12-12',
  updatedAt: '2026-12-12',
};

const mockLora2: ModelLoraAdapter = {
  id: 'lora-2',
  modelId: 'qwen2.5-coder-7b',
  displayName: 'lora_tools.gguf',
  loraGgufPath: 'C:/loras/lora_tools.gguf',
  scale: 0.4,
  isEnabled: false,
  sortOrder: 1,
  fileSizeMb: 112,
  createdAt: '2026-12-12',
  updatedAt: '2026-12-12',
};

describe('modelRegistryStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useModelRegistryStore.setState({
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
    });
  });

  it('fetchModels loads model list, sets active model, and fetches active model LoRAs', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockModels).mockResolvedValueOnce([mockLora1]);

    await useModelRegistryStore.getState().fetchModels();

    const state = useModelRegistryStore.getState();
    expect(state.models).toHaveLength(2);
    expect(state.activeModel?.id).toBe('qwen2.5-coder-7b');
    expect(state.isInitialized).toBe(true);
    expect(state.error).toBeNull();
    expect(state.lorasByModel['qwen2.5-coder-7b']).toEqual([mockLora1]);
  });

  it('fetchModels handles invoke error', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('DB Lock'));

    await useModelRegistryStore.getState().fetchModels();

    const state = useModelRegistryStore.getState();
    expect(state.error).toContain('DB Lock');
  });

  it('switchModel runs hot-swap and updates active model', async () => {
    useModelRegistryStore.setState({
      models: mockModels,
      activeModel: mockModels[0],
      isInitialized: true,
    });

    vi.mocked(invoke)
      .mockResolvedValueOnce(1850) // cmd_switch_active_model duration
      .mockResolvedValueOnce([
        { ...mockModels[0], isActive: false },
        { ...mockModels[1], isActive: true },
      ]) // fetchModels response
      .mockResolvedValueOnce([]); // fetchModelLoras for newly active model

    const duration = await useModelRegistryStore.getState().switchModel('qwen2.5-coder-14b');

    expect(duration).toBe(1850);
    const state = useModelRegistryStore.getState();
    expect(state.isSwapping).toBe(false);
    expect(state.swapDurationMs).toBe(1850);
    expect(state.activeModel?.id).toBe('qwen2.5-coder-14b');
  });

  it('switchModel prevents switching to currently active model or while swapping', async () => {
    useModelRegistryStore.setState({
      models: mockModels,
      activeModel: mockModels[0],
      isSwapping: false,
    });

    const resSame = await useModelRegistryStore.getState().switchModel('qwen2.5-coder-7b');
    expect(resSame).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();

    useModelRegistryStore.setState({ isSwapping: true });
    const resSwapping = await useModelRegistryStore.getState().switchModel('qwen2.5-coder-14b');
    expect(resSwapping).toBeUndefined();
  });

  it('unloadModel terminates sidecar and clears active model', async () => {
    useModelRegistryStore.setState({
      models: mockModels,
      activeModel: mockModels[0],
    });

    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_unload_active_model
      .mockResolvedValueOnce([
        { ...mockModels[0], isActive: false },
        { ...mockModels[1], isActive: false },
      ]); // fetchModels

    await useModelRegistryStore.getState().unloadModel();

    const state = useModelRegistryStore.getState();
    expect(state.activeModel).toBeNull();
    expect(state.isSwapping).toBe(false);
  });

  it('deleteModel calls IPC and refreshes list', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_delete_registered_model
      .mockResolvedValueOnce([mockModels[0]]) // fetchModels
      .mockResolvedValueOnce([]); // fetchModelLoras

    await useModelRegistryStore.getState().deleteModel('qwen2.5-coder-14b');

    expect(invoke).toHaveBeenCalledWith('cmd_delete_registered_model', {
      modelId: 'qwen2.5-coder-14b',
    });
    expect(useModelRegistryStore.getState().models).toHaveLength(1);
  });

  it('fetchModelLoras loads adapters for a model and handles errors', async () => {
    vi.mocked(invoke).mockResolvedValueOnce([mockLora1, mockLora2]);

    await useModelRegistryStore.getState().fetchModelLoras('qwen2.5-coder-7b');
    expect(invoke).toHaveBeenCalledWith('cmd_list_model_loras', {
      modelId: 'qwen2.5-coder-7b',
    });
    expect(useModelRegistryStore.getState().lorasByModel['qwen2.5-coder-7b']).toHaveLength(2);
    expect(useModelRegistryStore.getState().loraLoading).toBe(false);

    vi.mocked(invoke).mockRejectedValueOnce(new Error('SQLite busy'));
    await useModelRegistryStore.getState().fetchModelLoras('qwen2.5-coder-7b');
    expect(useModelRegistryStore.getState().loraError).toContain('SQLite busy');
    expect(useModelRegistryStore.getState().loraLoading).toBe(false);
  });

  it('attachLoraAdapter appends adapter on success and sets loraError on failure', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockLora1);

    const created = await useModelRegistryStore.getState().attachLoraAdapter({
      modelId: 'qwen2.5-coder-7b',
      loraGgufPath: 'C:/loras/lora_dialogues.gguf',
      scale: 0.6,
    });

    expect(created).toEqual(mockLora1);
    expect(invoke).toHaveBeenCalledWith('cmd_attach_lora_adapter', {
      modelId: 'qwen2.5-coder-7b',
      displayName: null,
      loraGgufPath: 'C:/loras/lora_dialogues.gguf',
      scale: 0.6,
    });
    expect(useModelRegistryStore.getState().lorasByModel['qwen2.5-coder-7b']).toEqual([mockLora1]);

    vi.mocked(invoke).mockRejectedValueOnce(new Error('Invalid GGUF header'));
    const failed = await useModelRegistryStore.getState().attachLoraAdapter({
      modelId: 'qwen2.5-coder-7b',
      loraGgufPath: 'C:/loras/broken.gguf',
    });
    expect(failed).toBeNull();
    expect(useModelRegistryStore.getState().loraError).toContain('Invalid GGUF header');
  });

  it('updateLoraAdapter updates scale/enabled in state and handles error', async () => {
    useModelRegistryStore.setState({
      lorasByModel: { 'qwen2.5-coder-7b': [mockLora1, mockLora2] },
    });

    const updatedLora: ModelLoraAdapter = { ...mockLora1, scale: 1.25, isEnabled: false };
    vi.mocked(invoke).mockResolvedValueOnce(updatedLora);

    const result = await useModelRegistryStore.getState().updateLoraAdapter({
      modelId: 'qwen2.5-coder-7b',
      adapterId: 'lora-1',
      scale: 1.25,
      isEnabled: false,
    });

    expect(result).toEqual(updatedLora);
    expect(invoke).toHaveBeenCalledWith('cmd_update_lora_adapter', {
      adapterId: 'lora-1',
      scale: 1.25,
      isEnabled: false,
    });
    expect(useModelRegistryStore.getState().lorasByModel['qwen2.5-coder-7b'][0]).toEqual(
      updatedLora,
    );

    vi.mocked(invoke).mockRejectedValueOnce(new Error('Scale out of range'));
    const errRes = await useModelRegistryStore.getState().updateLoraAdapter({
      modelId: 'qwen2.5-coder-7b',
      adapterId: 'lora-1',
      scale: 3.0,
    });
    expect(errRes).toBeNull();
    expect(useModelRegistryStore.getState().loraError).toContain('Scale out of range');
  });

  it('removeLoraAdapter removes item from state and handles error', async () => {
    useModelRegistryStore.setState({
      lorasByModel: { 'qwen2.5-coder-7b': [mockLora1, mockLora2] },
    });

    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    const removed = await useModelRegistryStore
      .getState()
      .removeLoraAdapter('qwen2.5-coder-7b', 'lora-1');

    expect(removed).toBe(true);
    expect(invoke).toHaveBeenCalledWith('cmd_remove_lora_adapter', { adapterId: 'lora-1' });
    expect(useModelRegistryStore.getState().lorasByModel['qwen2.5-coder-7b']).toEqual([mockLora2]);

    vi.mocked(invoke).mockRejectedValueOnce(new Error('Not found'));
    const failed = await useModelRegistryStore
      .getState()
      .removeLoraAdapter('qwen2.5-coder-7b', 'missing');
    expect(failed).toBe(false);
    expect(useModelRegistryStore.getState().loraError).toContain('Not found');
  });

  it('applyLoraHotSwap runs hot-swap, guards concurrent calls, and handles errors', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(2150) // cmd_apply_lora_hot_swap
      .mockResolvedValueOnce(mockModels) // fetchModels
      .mockResolvedValueOnce([mockLora1]); // fetchModelLoras

    const duration = await useModelRegistryStore.getState().applyLoraHotSwap('qwen2.5-coder-7b');
    expect(duration).toBe(2150);
    expect(invoke).toHaveBeenCalledWith('cmd_apply_lora_hot_swap', {
      modelId: 'qwen2.5-coder-7b',
    });
    expect(useModelRegistryStore.getState().isSwapping).toBe(false);
    expect(useModelRegistryStore.getState().swapDurationMs).toBe(2150);

    // Guard while already swapping
    useModelRegistryStore.setState({ isSwapping: true });
    const blocked = await useModelRegistryStore.getState().applyLoraHotSwap('qwen2.5-coder-7b');
    expect(blocked).toBeUndefined();

    // Error handling
    useModelRegistryStore.setState({ isSwapping: false });
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Sidecar failed to start'));
    const failed = await useModelRegistryStore.getState().applyLoraHotSwap('qwen2.5-coder-7b');
    expect(failed).toBeUndefined();
    expect(useModelRegistryStore.getState().isSwapping).toBe(false);
    expect(useModelRegistryStore.getState().loraError).toContain('Sidecar failed to start');

    useModelRegistryStore.getState().clearLoraError();
    expect(useModelRegistryStore.getState().loraError).toBeNull();
  });
});
