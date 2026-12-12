import { invoke } from '@tauri-apps/api/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GgufHeaderMetadata,
  GgufVramFitDto,
  ImportedGgufModelDto,
} from '../../core/ipc/ggufTypes';
import type { RegisteredModel } from '../../core/ipc/types';
import { useGgufInspectorStore } from '../../stores/ggufInspectorStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { LocalModelsTab } from './LocalModelsTab';
import { ModelHubModal } from './ModelHubModal';
import { VramFitGauge, computeVramSegments } from './VramFitGauge';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

const MOCK_MODELS: RegisteredModel[] = [
  {
    id: 'model-active',
    modelName: 'Qwen 2.5 Coder 7B (Q4_K_M)',
    ggufPath: 'C:/Models/qwen2.5-coder-7b.gguf',
    parameterSize: '7B',
    quantization: 'Q4_K_M',
    contextLength: 16384,
    nGpuLayers: 28,
    isActive: true,
    createdAt: '2026-12-05 10:00:00',
    updatedAt: '2026-12-05 10:00:00',
  },
  {
    id: 'model-idle',
    modelName: 'DeepSeek Coder 6.7B (Q5_K_M)',
    ggufPath: 'C:/Models/deepseek-coder-6.7b.gguf',
    parameterSize: '7B',
    quantization: 'Q5_K_M',
    contextLength: 8192,
    nGpuLayers: 24,
    isActive: false,
    createdAt: '2026-12-05 10:05:00',
    updatedAt: '2026-12-05 10:05:00',
  },
];

const MOCK_METADATA: GgufHeaderMetadata = {
  magic: 0x46554747,
  version: 3,
  tensorCount: 339,
  metadataKvCount: 28,
  architecture: 'qwen2',
  modelName: 'Qwen 2.5 Coder 7B (Q4_K_M)',
  blockCount: 28,
  contextLength: 32768,
  embeddingLength: 3584,
  feedForwardLength: 18944,
  headCount: 28,
  headCountKv: 4,
  fileSizeBytes: 4_683_073_952,
  quantizationType: 'Q4_K_M',
  parseElapsedMs: 5,
};

const FIT_GPU_FULL: GgufVramFitDto = {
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

const FIT_HYBRID: GgufVramFitDto = {
  totalVramMb: 8192,
  usableVramMb: 6900,
  systemHeadroomMb: 1292,
  weightsVramMb: 5400,
  kvCacheVramMb: 1100,
  estimatedTotalUsedMb: 6500,
  fitCategory: 'hybrid',
  recommendedNgl: 22,
  recommendedCpuThreads: 10,
  estimatedTokensSec: 7.4,
};

const FIT_OOM: GgufVramFitDto = {
  totalVramMb: 8192,
  usableVramMb: 6900,
  systemHeadroomMb: 1292,
  weightsVramMb: 7400,
  kvCacheVramMb: 900,
  estimatedTotalUsedMb: 8300,
  fitCategory: 'oomHazard',
  recommendedNgl: 0,
  recommendedCpuThreads: 10,
  estimatedTokensSec: 1.5,
};

describe('LocalModelsTab, GgufInspectorCard & VramFitGauge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGgufInspectorStore.getState().reset();
    useModelHubStore.getState().reset();
    useModelRegistryStore.setState({
      models: [],
      activeModel: null,
      lorasByModel: {},
      isSwapping: false,
      currentStep: null,
      swapDurationMs: null,
      error: null,
      isInitialized: false,
    });
  });

  it('renders loading skeleton before initialization and empty state when no models exist', async () => {
    mockedInvoke.mockResolvedValue([]);
    render(<LocalModelsTab />);
    expect(screen.getByLabelText('Загрузка списка локальных моделей')).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('Локальные модели не найдены')).toBeTruthy();
    });
    expect(screen.getByText('Инспектор GGUF готов к работе')).toBeTruthy();
  });

  it('renders models list, disables Delete on active model, and triggers switchModel/deleteModel', async () => {
    useModelRegistryStore.setState({
      isInitialized: true,
      models: MOCK_MODELS,
      activeModel: MOCK_MODELS[0],
    });
    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'cmd_switch_active_model') return 1200;
      if (cmd === 'cmd_get_registered_models') return MOCK_MODELS;
      return null;
    });

    render(<LocalModelsTab />);

    const deleteActiveBtn = screen.getByLabelText(
      'Удалить модель Qwen 2.5 Coder 7B (Q4_K_M)',
    ) as HTMLButtonElement;
    const deleteIdleBtn = screen.getByLabelText(
      'Удалить модель DeepSeek Coder 6.7B (Q5_K_M)',
    ) as HTMLButtonElement;
    expect(deleteActiveBtn.disabled).toBe(true);
    expect(deleteIdleBtn.disabled).toBe(false);

    fireEvent.click(screen.getByLabelText('Сделать активной модель DeepSeek Coder 6.7B (Q5_K_M)'));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_switch_active_model', {
        modelId: 'model-idle',
      });
    });

    fireEvent.click(deleteIdleBtn);
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_delete_registered_model', {
        modelId: 'model-idle',
      });
    });
  });

  it('inspects a local model, renders GgufInspectorCard & VramFitGauge, and recalculates on 4K toggle', async () => {
    useModelRegistryStore.setState({
      isInitialized: true,
      models: MOCK_MODELS,
      activeModel: MOCK_MODELS[0],
    });

    mockedInvoke.mockImplementation(async (cmd, args) => {
      if (cmd === 'cmd_gguf_parse_metadata') return MOCK_METADATA;
      if (cmd === 'cmd_gguf_calculate_vram_fit') {
        const typedArgs = args as { displayResolution?: string };
        return typedArgs.displayResolution === '4k' ? FIT_HYBRID : FIT_GPU_FULL;
      }
      return null;
    });

    render(<LocalModelsTab />);

    fireEvent.click(screen.getByLabelText('Инспектировать модель Qwen 2.5 Coder 7B (Q4_K_M)'));

    await waitFor(() => {
      expect(screen.getByText('qwen2')).toBeTruthy();
      expect(screen.getByText('5 мс')).toBeTruthy();
      expect(screen.getByText('🟢 100% GPU VRAM Fit')).toBeTruthy();
    });

    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.getByTestId('vram-segment-system')).toBeTruthy();
    expect(screen.getByTestId('vram-segment-weights')).toBeTruthy();
    expect(screen.getByTestId('vram-segment-kv')).toBeTruthy();
    expect(screen.getByTestId('vram-segment-free')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Разрешение 4K' }));
    await waitFor(() => {
      expect(screen.getByText('🟡 Hybrid Offload')).toBeTruthy();
    });
  });

  it('renders VramFitGauge for gpuFull, hybrid, and oomHazard categories and computes segments safely', () => {
    const onRes = vi.fn();
    const onCtx = vi.fn();

    const { rerender } = render(
      <VramFitGauge
        vramFit={FIT_GPU_FULL}
        displayResolution="1080p"
        targetContextTokens={8192}
        isRecalculating={false}
        onChangeResolution={onRes}
        onChangeContextTokens={onCtx}
      />,
    );
    expect(screen.getByText('🟢 100% GPU VRAM Fit')).toBeTruthy();
    expect(screen.getByText('28 слоёв')).toBeTruthy();

    rerender(
      <VramFitGauge
        vramFit={FIT_HYBRID}
        displayResolution="4k"
        targetContextTokens={8192}
        isRecalculating={false}
        onChangeResolution={onRes}
        onChangeContextTokens={onCtx}
      />,
    );
    expect(screen.getByText('🟡 Hybrid Offload')).toBeTruthy();

    rerender(
      <VramFitGauge
        vramFit={FIT_OOM}
        displayResolution="4k"
        targetContextTokens={16384}
        isRecalculating={false}
        onChangeResolution={onRes}
        onChangeContextTokens={onCtx}
      />,
    );
    expect(screen.getByText('🔴 OOM Hazard')).toBeTruthy();

    const oomSegments = computeVramSegments(FIT_OOM);
    expect(oomSegments.freeHeadroomMb).toBe(0);
    expect(oomSegments.systemPct + oomSegments.weightsPct + oomSegments.kvPct).toBeCloseTo(100, 0);
  });

  it('imports .gguf via file dialog button and drag-and-drop', async () => {
    useModelRegistryStore.setState({ isInitialized: true, models: [] });

    const importedDto: ImportedGgufModelDto = {
      modelId: 'local-imported-1',
      modelName: 'Qwen 2.5 Coder 7B (Q4_K_M)',
      ggufPath: 'C:/Models/imported.gguf',
      metadata: MOCK_METADATA,
      vramFit: FIT_GPU_FULL,
    };

    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'cmd_dialog_pick_files') return ['C:/Models/imported.gguf'];
      if (cmd === 'cmd_gguf_import_local_model') return importedDto;
      if (cmd === 'cmd_get_registered_models') return MOCK_MODELS;
      if (cmd === 'cmd_model_hub_get_catalog') return [];
      return null;
    });

    render(<LocalModelsTab />);

    fireEvent.click(screen.getByRole('button', { name: /Импортировать \.gguf с диска/i }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_gguf_import_local_model', {
        filePath: 'C:/Models/imported.gguf',
      });
      expect(screen.getByRole('status').textContent).toContain('импортирована в локальный реестр');
    });

    const dropzone = screen.getByTestId('gguf-dropzone');
    fireEvent.dragOver(dropzone);
    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [],
        getData: () => 'C:/Models/dropped.gguf',
      },
    });

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_gguf_import_local_model', {
        filePath: 'C:/Models/dropped.gguf',
      });
    });
  });

  it('opens Локальные модели tab inside ModelHubModal and loads modelRegistryStore', async () => {
    mockedInvoke.mockResolvedValue([]);
    useModelHubStore.setState({ isOpen: true, activeTab: 'catalog' });

    render(<ModelHubModal />);
    fireEvent.click(screen.getByRole('tab', { name: 'Локальные модели' }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_get_registered_models');
    });
  });

  it('renders Прикрепить LoRA (.gguf) button in top bar, disables when empty, and renders ModelLoraSection for active model', async () => {
    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'cmd_list_model_loras') return [];
      return null;
    });

    const { rerender } = render(<LocalModelsTab />);
    const emptyBtn = screen.getByTestId('local-models-attach-lora-btn') as HTMLButtonElement;
    expect(emptyBtn.disabled).toBe(true);

    useModelRegistryStore.setState({
      isInitialized: true,
      models: MOCK_MODELS,
      activeModel: MOCK_MODELS[0],
      lorasByModel: {
        'model-active': [
          {
            id: 'lora-1',
            modelId: 'model-active',
            displayName: 'Qwythos Adapter',
            loraGgufPath: 'C:/Models/qwythos_lora.gguf',
            scale: 1.0,
            isEnabled: true,
            sortOrder: 0,
            fileSizeMb: 42,
            createdAt: '2026-12-12 10:00:00',
            updatedAt: '2026-12-12 10:00:00',
          },
        ],
      },
    });
    rerender(<LocalModelsTab />);

    const activeBtn = screen.getByTestId('local-models-attach-lora-btn') as HTMLButtonElement;
    expect(activeBtn.disabled).toBe(false);
    expect(screen.getByText('+1 LoRA')).toBeTruthy();
    expect(
      screen.getByRole('region', {
        name: 'LoRA-адаптеры для модели Qwen 2.5 Coder 7B (Q4_K_M)',
      }),
    ).toBeTruthy();
    expect(screen.getByText('Импорт из Safetensors')).toBeTruthy();
  });

  it('switches ModelLoraSection when clicking Прикрепить LoRA on a model card and triggers file picker from top bar', async () => {
    useModelRegistryStore.setState({
      isInitialized: true,
      models: MOCK_MODELS,
      activeModel: MOCK_MODELS[0],
      lorasByModel: {},
    });

    const createdLora = {
      id: 'lora-new',
      modelId: 'model-idle',
      displayName: 'custom_lora',
      loraGgufPath: 'C:/Models/custom_lora.gguf',
      scale: 1.0,
      isEnabled: true,
      sortOrder: 0,
      fileSizeMb: 35,
      createdAt: '2026-12-12 10:10:00',
      updatedAt: '2026-12-12 10:10:00',
    };

    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'cmd_list_model_loras') return [];
      if (cmd === 'cmd_dialog_pick_lora_files') return ['C:/Models/custom_lora.gguf'];
      if (cmd === 'cmd_attach_lora_adapter') return createdLora;
      return null;
    });

    render(<LocalModelsTab />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Прикрепить LoRA (.gguf) для DeepSeek Coder 6.7B (Q5_K_M)',
      }),
    );

    expect(
      screen.getByRole('region', {
        name: 'LoRA-адаптеры для модели DeepSeek Coder 6.7B (Q5_K_M)',
      }),
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId('local-models-attach-lora-btn'));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_dialog_pick_lora_files', {
        initialDir: 'C:/Models/deepseek-coder-6.7b.gguf',
      });
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_attach_lora_adapter', {
        modelId: 'model-idle',
        displayName: null,
        loraGgufPath: 'C:/Models/custom_lora.gguf',
        scale: 1.0,
      });
    });
  });
});
