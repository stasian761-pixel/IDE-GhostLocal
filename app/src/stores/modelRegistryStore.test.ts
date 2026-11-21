import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisteredModel } from '../core/ipc/types';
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
    });
  });

  it('fetchModels loads model list and sets active model', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockModels);

    await useModelRegistryStore.getState().fetchModels();

    const state = useModelRegistryStore.getState();
    expect(state.models).toHaveLength(2);
    expect(state.activeModel?.id).toBe('qwen2.5-coder-7b');
    expect(state.isInitialized).toBe(true);
    expect(state.error).toBeNull();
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
      ]); // fetchModels response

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
      .mockResolvedValueOnce([mockModels[0]]); // fetchModels

    await useModelRegistryStore.getState().deleteModel('qwen2.5-coder-14b');

    expect(invoke).toHaveBeenCalledWith('cmd_delete_registered_model', {
      modelId: 'qwen2.5-coder-14b',
    });
    expect(useModelRegistryStore.getState().models).toHaveLength(1);
  });
});
