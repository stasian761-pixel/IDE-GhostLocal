import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisteredModel } from '../../core/ipc/types';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { StatusBarModelSwitcher } from './StatusBarModelSwitcher';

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

describe('StatusBarModelSwitcher', () => {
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
    });
  });

  it('renders active model name and quantization badge', () => {
    render(<StatusBarModelSwitcher />);

    expect(screen.getByText('Qwen 2.5 Coder 7B Instruct')).toBeDefined();
    expect(screen.getByText('Q5_K_M')).toBeDefined();
  });

  it('opens popup menu on click and lists available models', () => {
    render(<StatusBarModelSwitcher />);

    const button = screen.getByRole('button', { name: /Переключение активной модели нейросети/i });
    fireEvent.click(button);

    expect(screen.getByText('Локальный модельный ряд')).toBeDefined();
    expect(screen.getByText('Qwen 2.5 Coder 14B Instruct')).toBeDefined();
    expect(screen.getByText('Выгрузить модель из VRAM')).toBeDefined();
  });

  it('calls switchModel when clicking an inactive model', async () => {
    const switchSpy = vi.fn();
    useModelRegistryStore.setState({
      switchModel: switchSpy,
    });

    render(<StatusBarModelSwitcher />);

    const button = screen.getByRole('button', { name: /Переключение активной модели нейросети/i });
    fireEvent.click(button);

    const model14b = screen.getByText('Qwen 2.5 Coder 14B Instruct');
    fireEvent.click(model14b);

    expect(switchSpy).toHaveBeenCalledWith('qwen2.5-coder-14b');
  });

  it('displays progress indicator when isSwapping is true', () => {
    useModelRegistryStore.setState({
      isSwapping: true,
      currentStep: {
        step: 2,
        totalSteps: 4,
        stage: 'verifyingVramClean',
        stepName: 'Выделение пула Vulkan Host Memory',
        percent: 50,
        elapsedMs: 450,
        message: 'Расчет оффлоада слоев',
      },
    });

    render(<StatusBarModelSwitcher />);

    expect(screen.getByText('[2/4] Выделение пула Vulkan Host Memory (50%)')).toBeDefined();
  });
});
