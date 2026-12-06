import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GgufHeaderMetadata,
  GgufVramFitDto,
  ImportedGgufModelDto,
} from '../core/ipc/ggufTypes';
import { useGgufInspectorStore } from './ggufInspectorStore';
import { useModelHubStore } from './modelHubStore';
import { useModelRegistryStore } from './modelRegistryStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

const MOCK_METADATA: GgufHeaderMetadata = {
  magic: 0x46554747,
  version: 3,
  tensorCount: 339,
  metadataKvCount: 28,
  architecture: 'qwen2',
  modelName: 'Qwen 2.5 Coder 7B Instruct',
  blockCount: 28,
  contextLength: 32768,
  embeddingLength: 3584,
  feedForwardLength: 18944,
  headCount: 28,
  headCountKv: 4,
  fileSizeBytes: 4_683_073_952,
  quantizationType: 'Q4_K_M',
  parseElapsedMs: 4,
};

const MOCK_VRAM_FIT_1080P: GgufVramFitDto = {
  totalVramMb: 8192,
  usableVramMb: 7300,
  systemHeadroomMb: 892,
  weightsVramMb: 4466,
  kvCacheVramMb: 640,
  estimatedTotalUsedMb: 5106,
  fitCategory: 'gpuFull',
  recommendedNgl: 28,
  recommendedCpuThreads: 10,
  estimatedTokensSec: 29.5,
};

const MOCK_VRAM_FIT_4K: GgufVramFitDto = {
  ...MOCK_VRAM_FIT_1080P,
  usableVramMb: 6900,
  systemHeadroomMb: 1292,
  kvCacheVramMb: 1280,
  estimatedTotalUsedMb: 5746,
  fitCategory: 'hybrid',
  recommendedNgl: 24,
  estimatedTokensSec: 8.6,
};

const MOCK_IMPORTED: ImportedGgufModelDto = {
  modelId: 'local-qwen-7b',
  modelName: 'Qwen 2.5 Coder 7B Instruct',
  ggufPath: 'C:/Models/qwen2.5-coder-7b-q4_k_m.gguf',
  metadata: MOCK_METADATA,
  vramFit: MOCK_VRAM_FIT_1080P,
};

describe('ggufInspectorStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGgufInspectorStore.getState().reset();
    useModelHubStore.getState().reset();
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

  it('inspectLocalModel loads metadata and vramFit in parallel', async () => {
    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'cmd_gguf_parse_metadata') return MOCK_METADATA;
      if (cmd === 'cmd_gguf_calculate_vram_fit') return MOCK_VRAM_FIT_1080P;
      return null;
    });

    const ok = await useGgufInspectorStore
      .getState()
      .inspectLocalModel('m-1', 'C:/Models/qwen.gguf');

    expect(ok).toBe(true);
    const state = useGgufInspectorStore.getState();
    expect(state.selectedModelId).toBe('m-1');
    expect(state.selectedFilePath).toBe('C:/Models/qwen.gguf');
    expect(state.metadata).toEqual(MOCK_METADATA);
    expect(state.vramFit).toEqual(MOCK_VRAM_FIT_1080P);
    expect(state.isInspecting).toBe(false);
    expect(state.error).toBeNull();
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_gguf_parse_metadata', {
      filePath: 'C:/Models/qwen.gguf',
    });
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_gguf_calculate_vram_fit', {
      filePath: 'C:/Models/qwen.gguf',
      targetContextTokens: 8192,
      displayResolution: '1080p',
    });
  });

  it('inspectLocalModel validates empty path, handles IPC error and respects re-entrancy guard', async () => {
    const emptyOk = await useGgufInspectorStore.getState().inspectLocalModel('m-1', '   ');
    expect(emptyOk).toBe(false);
    expect(useGgufInspectorStore.getState().error).toContain('Путь к локальному GGUF-файлу');

    useGgufInspectorStore.setState({ isInspecting: true });
    const guardedOk = await useGgufInspectorStore
      .getState()
      .inspectLocalModel('m-1', 'C:/Models/qwen.gguf');
    expect(guardedOk).toBe(false);
    expect(mockedInvoke).not.toHaveBeenCalled();

    useGgufInspectorStore.setState({ isInspecting: false });
    mockedInvoke.mockRejectedValueOnce(new Error('INVALID_GGUF_MAGIC'));
    const failedOk = await useGgufInspectorStore
      .getState()
      .inspectLocalModel('m-1', 'C:/Models/broken.gguf');
    expect(failedOk).toBe(false);
    expect(useGgufInspectorStore.getState().error).toContain('INVALID_GGUF_MAGIC');
    expect(useGgufInspectorStore.getState().isInspecting).toBe(false);
  });

  it('recalculateFit updates resolution, context tokens and handles errors/re-entrancy', async () => {
    mockedInvoke.mockResolvedValueOnce(MOCK_VRAM_FIT_4K);

    const fit = await useGgufInspectorStore
      .getState()
      .recalculateFit('C:/Models/qwen.gguf', 16384, '4k');

    expect(fit).toEqual(MOCK_VRAM_FIT_4K);
    const state = useGgufInspectorStore.getState();
    expect(state.displayResolution).toBe('4k');
    expect(state.targetContextTokens).toBe(16384);
    expect(state.vramFit).toEqual(MOCK_VRAM_FIT_4K);

    useGgufInspectorStore.setState({ isInspecting: true });
    const guarded = await useGgufInspectorStore
      .getState()
      .recalculateFit('C:/Models/qwen.gguf', 4096, '1080p');
    expect(guarded).toBeNull();

    useGgufInspectorStore.setState({ isInspecting: false });
    const emptyRes = await useGgufInspectorStore.getState().recalculateFit('', 4096, '1080p');
    expect(emptyRes).toBeNull();
    expect(useGgufInspectorStore.getState().error).toContain('Выберите локальную GGUF-модель');

    mockedInvoke.mockRejectedValueOnce('VRAM_CALC_ERROR');
    const failed = await useGgufInspectorStore
      .getState()
      .recalculateFit('C:/Models/qwen.gguf', 4096, '1080p');
    expect(failed).toBeNull();
    expect(useGgufInspectorStore.getState().error).toContain('VRAM_CALC_ERROR');
  });

  it('importGgufFile imports model, refreshes modelRegistryStore and modelHubStore, and sets metadata', async () => {
    const fetchModelsSpy = vi.spyOn(useModelRegistryStore.getState(), 'fetchModels');
    const loadCatalogSpy = vi.spyOn(useModelHubStore.getState(), 'loadCatalog');

    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'cmd_gguf_import_local_model') return MOCK_IMPORTED;
      if (cmd === 'cmd_get_registered_models') return [];
      if (cmd === 'cmd_model_hub_get_catalog') return [];
      return null;
    });

    const result = await useGgufInspectorStore
      .getState()
      .importGgufFile('C:/Models/qwen2.5-coder-7b-q4_k_m.gguf');

    expect(result).toEqual(MOCK_IMPORTED);
    expect(fetchModelsSpy).toHaveBeenCalledTimes(1);
    expect(loadCatalogSpy).toHaveBeenCalledTimes(1);
    const state = useGgufInspectorStore.getState();
    expect(state.selectedModelId).toBe('local-qwen-7b');
    expect(state.metadata).toEqual(MOCK_METADATA);
    expect(state.vramFit).toEqual(MOCK_VRAM_FIT_1080P);
    expect(state.statusMessage).toContain('Qwen 2.5 Coder 7B Instruct');
    expect(state.isImporting).toBe(false);
  });

  it('importGgufFile rejects non-gguf files, respects re-entrancy guard and handles IPC failure', async () => {
    const badExt = await useGgufInspectorStore.getState().importGgufFile('C:/Models/readme.txt');
    expect(badExt).toBeNull();
    expect(useGgufInspectorStore.getState().error).toContain('.gguf');

    useGgufInspectorStore.getState().clearError();
    expect(useGgufInspectorStore.getState().error).toBeNull();

    useGgufInspectorStore.setState({ isImporting: true });
    const guarded = await useGgufInspectorStore.getState().importGgufFile('C:/Models/model.gguf');
    expect(guarded).toBeNull();
    expect(mockedInvoke).not.toHaveBeenCalled();

    useGgufInspectorStore.setState({ isImporting: false });
    mockedInvoke.mockRejectedValueOnce(new Error('NOT_A_FILE'));
    const failed = await useGgufInspectorStore.getState().importGgufFile('C:/Models/missing.gguf');
    expect(failed).toBeNull();
    expect(useGgufInspectorStore.getState().error).toContain('NOT_A_FILE');
    expect(useGgufInspectorStore.getState().isImporting).toBe(false);
  });
});
