import { invoke } from '@tauri-apps/api/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisteredModel } from '../../core/ipc/types';
import { useModelHubStore } from '../../stores/modelHubStore';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { ModelRegistryManager } from './ModelRegistryManager';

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

describe('ModelRegistryManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useModelRegistryStore.setState({
      models: mockModels,
      activeModel: mockModels[0],
      isSwapping: false,
      currentStep: null,
      swapDurationMs: null,
      error: null,
      isInitialized: true,
      lorasByModel: {},
      fetchModelLoras: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('renders model table with details and active badge', () => {
    render(<ModelRegistryManager />);

    expect(screen.getByText('Локальный модельный ряд и Hot-Swap')).toBeDefined();
    expect(screen.getByText('Qwen 2.5 Coder 7B Instruct')).toBeDefined();
    expect(screen.getByText('Qwen 2.5 Coder 14B Instruct')).toBeDefined();
    expect(screen.getByText('100% VRAM (28/28 слоев)')).toBeDefined();
    expect(screen.getByText('Гибрид: 30 VRAM + 18 RAM')).toBeDefined();
    expect(screen.getByText('Активна')).toBeDefined();
  });

  it('triggers model activation on clicking Активировать', () => {
    const switchSpy = vi.fn();
    useModelRegistryStore.setState({ switchModel: switchSpy });

    render(<ModelRegistryManager />);

    const activateBtn = screen.getByRole('button', { name: /Активировать/i });
    fireEvent.click(activateBtn);

    expect(switchSpy).toHaveBeenCalledWith('qwen2.5-coder-14b');
  });

  it('displays 4-step progress modal during isSwapping', () => {
    useModelRegistryStore.setState({
      isSwapping: true,
      currentStep: {
        step: 3,
        totalSteps: 4,
        stage: 'spawningNewModel',
        stepName: 'Чтение весов с NVMe в VRAM',
        percent: 75,
        elapsedMs: 820,
        message: 'Загрузка весов в GPU',
      },
    });

    render(<ModelRegistryManager />);

    expect(screen.getByText('Выполняется горячая смена модели (Hot-Swap)...')).toBeDefined();
    expect(screen.getByText('75%')).toBeDefined();
    expect(screen.getByText('Загрузка весов в GPU')).toBeDefined();
  });

  it('renders Back button and triggers onClose on click', () => {
    const onClose = vi.fn();
    render(<ModelRegistryManager onClose={onClose} />);

    const backBtn = screen.getByRole('button', { name: /Назад/i });
    expect(backBtn).toBeDefined();

    fireEvent.click(backBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('expands ModelLoraSection for active model and toggles LoRA section for other models', () => {
    render(<ModelRegistryManager />);

    expect(screen.getByText('Подключённые LoRA-адаптеры (.gguf)')).toBeDefined();

    const loraToggle14b = screen.getByRole('button', {
      name: 'Настроить LoRA-адаптеры для Qwen 2.5 Coder 14B Instruct',
    });
    fireEvent.click(loraToggle14b);

    expect(
      screen.getByRole('region', {
        name: 'LoRA-адаптеры для модели Qwen 2.5 Coder 14B Instruct',
      }),
    ).toBeDefined();
  });

  it('renders prominent Прикрепить LoRA (.gguf) button in header and disables when empty or swapping', () => {
    const { rerender } = render(<ModelRegistryManager />);

    const headerAttachBtn = screen.getByTestId('model-hub-attach-lora-btn') as HTMLButtonElement;
    expect(headerAttachBtn.textContent).toContain('Прикрепить LoRA (.gguf)');
    expect(headerAttachBtn.disabled).toBe(false);

    act(() => {
      useModelRegistryStore.setState({ models: [], activeModel: null });
    });
    rerender(<ModelRegistryManager />);
    expect((screen.getByTestId('model-hub-attach-lora-btn') as HTMLButtonElement).disabled).toBe(
      true,
    );

    act(() => {
      useModelRegistryStore.setState({
        models: mockModels,
        activeModel: mockModels[0],
        isSwapping: true,
      });
    });
    rerender(<ModelRegistryManager />);
    expect((screen.getByTestId('model-hub-attach-lora-btn') as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('expands active model LoRA section and triggers file picker when clicking header Прикрепить LoRA (.gguf) while collapsed', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_dialog_pick_lora_files') {
        return ['C:/models/loras/qwythos_adapter.gguf'];
      }
      return [];
    });
    const attachSpy = vi.fn().mockResolvedValue(null);
    useModelRegistryStore.setState({ attachLoraAdapter: attachSpy });

    render(<ModelRegistryManager />);

    // Collapse the auto-expanded active model row first
    const activeToggle = screen.getByRole('button', {
      name: 'Настроить LoRA-адаптеры для Qwen 2.5 Coder 7B Instruct',
    });
    fireEvent.click(activeToggle);
    expect(
      screen.queryByRole('region', {
        name: 'LoRA-адаптеры для модели Qwen 2.5 Coder 7B Instruct',
      }),
    ).toBeNull();

    // Click prominent header button
    fireEvent.click(screen.getByTestId('model-hub-attach-lora-btn'));

    expect(
      screen.getByRole('region', {
        name: 'LoRA-адаптеры для модели Qwen 2.5 Coder 7B Instruct',
      }),
    ).toBeDefined();

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_lora_files', {
        initialDir: 'models/qwen2.5-coder-7b.gguf',
      });
    });
    await waitFor(() => {
      expect(attachSpy).toHaveBeenCalledWith({
        modelId: 'qwen2.5-coder-7b',
        loraGgufPath: 'C:/models/loras/qwythos_adapter.gguf',
        scale: 1.0,
      });
    });
  });

  it('auto-expands ModelLoraSection after async fetchModels populates models and respects manual collapse', async () => {
    const fetchModelsMock = vi.fn().mockImplementation(async () => {
      useModelRegistryStore.setState({
        models: mockModels,
        activeModel: mockModels[0],
        isInitialized: true,
      });
    });

    useModelRegistryStore.setState({
      models: [],
      activeModel: null,
      isInitialized: false,
      fetchModels: fetchModelsMock,
    });

    render(<ModelRegistryManager />);

    await waitFor(() => {
      expect(
        screen.getByRole('region', {
          name: 'LoRA-адаптеры для модели Qwen 2.5 Coder 7B Instruct',
        }),
      ).toBeDefined();
    });

    // Manually collapse and verify it stays collapsed
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Настроить LoRA-адаптеры для Qwen 2.5 Coder 7B Instruct',
      }),
    );
    expect(
      screen.queryByRole('region', {
        name: 'LoRA-адаптеры для модели Qwen 2.5 Coder 7B Instruct',
      }),
    ).toBeNull();
  });

  it('renders Unicode <= 4.0 without raw LaTeX syntax', () => {
    const { container } = render(<ModelRegistryManager />);

    expect(container.textContent).toContain('≤ 4.0');
    expect(container.textContent).not.toContain('$\\le');
  });

  it('opens Model Hub on local tab and closes ModelRegistryManager on clicking Model Hub button', () => {
    const onClose = vi.fn();
    const openModelHubSpy = vi.fn().mockResolvedValue(undefined);
    useModelHubStore.setState({ openModelHub: openModelHubSpy });

    render(<ModelRegistryManager onClose={onClose} />);

    const hubBtn = screen.getByRole('button', {
      name: /Model Hub \/ Загрузить \.gguf с диска/i,
    });
    expect(hubBtn).toBeDefined();

    fireEvent.click(hubBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(openModelHubSpy).toHaveBeenCalledWith('local');
  });
});
