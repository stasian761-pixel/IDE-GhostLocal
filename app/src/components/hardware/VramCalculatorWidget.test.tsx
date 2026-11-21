import { invoke } from '@tauri-apps/api/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MODEL_PRESETS, VramCalculatorWidget } from './VramCalculatorWidget';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('VramCalculatorWidget (TASK-007 / FEAT-SCR03-007 & FEAT-SCR05-012)', () => {
  const onCompleteMock = vi.fn();
  const onBackMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_get_model_presets') {
        return DEFAULT_MODEL_PRESETS;
      }
      if (cmd === 'cmd_save_model_inference_profile') {
        return undefined;
      }
      return undefined;
    });
  });

  it('renders default Qwen 2.5 Coder 7B model and calculates safe VRAM consumption', async () => {
    render(
      <VramCalculatorWidget
        detectedVramMb={8192}
        onComplete={onCompleteMock}
        onBack={onBackMock}
      />,
    );

    // Header and steps
    expect(screen.getByText(/Шаг 3: Выбор модели и калькулятор VRAM/i)).toBeDefined();

    // Model presets displayed
    expect(screen.getByText('Qwen2.5-Coder-7B')).toBeDefined();
    expect(screen.getByText('Qwen2.5-Coder-1.5B')).toBeDefined();
    expect(screen.getByText('Qwen2.5-Coder-14B')).toBeDefined();

    // Safe OOM Shield status
    expect(screen.getByText(/OOM Shield: Безопасно/i)).toBeDefined();

    // Default parameters
    expect(screen.getByText('28 из 28 слоев')).toBeDefined();
    expect(screen.getByText('16k')).toBeDefined();
    expect(screen.getByText('q8_0 (Баланс)')).toBeDefined();

    // Apply button enabled
    const applyButton = screen.getByRole('button', {
      name: /Применить параметры и перейти к тесту/i,
    });
    expect(applyButton).toBeDefined();
    expect((applyButton as HTMLButtonElement).disabled).toBe(false);
  });

  it('switches model preset to Qwen 1.5B and recalculates VRAM instantly', async () => {
    render(
      <VramCalculatorWidget
        detectedVramMb={8192}
        onComplete={onCompleteMock}
        onBack={onBackMock}
      />,
    );

    const button15b = screen.getByText('Qwen2.5-Coder-1.5B').closest('button');
    expect(button15b).toBeDefined();
    if (button15b) {
      fireEvent.click(button15b);
    }

    expect(screen.getByText(/Конфигурация инференса: Qwen2.5-Coder-1.5B-Instruct/i)).toBeDefined();

    // Qwen 1.5B uses 32k context by default
    expect(screen.getByText(/OOM Shield: Безопасно/i)).toBeDefined();
  });

  it('triggers OOM Shield when selecting 14B model with all 48 layers', async () => {
    render(
      <VramCalculatorWidget
        detectedVramMb={8192}
        onComplete={onCompleteMock}
        onBack={onBackMock}
      />,
    );

    // Switch to 14B model
    const button14b = screen.getByText('Qwen2.5-Coder-14B').closest('button');
    expect(button14b).toBeDefined();
    if (button14b) {
      fireEvent.click(button14b);
    }

    // Increase layers to maximum (48)
    const slider = screen.getByLabelText(/Слайдер оффлоада слоев/i);
    fireEvent.change(slider, { target: { value: '48' } });

    // Check OOM Shield triggers
    await waitFor(() => {
      expect(screen.getByText(/OOM Shield: Переполнение VRAM!/i)).toBeDefined();
      expect(screen.getByText(/Превышен безопасный лимит видеопамяти \(7400 МБ\)!/i)).toBeDefined();
    });

    // Apply button should be disabled
    const applyButton = screen.getByRole('button', {
      name: /Применить параметры и перейти к тесту/i,
    });
    expect((applyButton as HTMLButtonElement).disabled).toBe(true);

    // Auto-tune quick action recovers to optimal safe layers (30 layers)
    const autoTuneButton = screen.getByRole('button', {
      name: /Авто-подбор слоев \(30 слоев\)/i,
    });
    expect(autoTuneButton).toBeDefined();
    fireEvent.click(autoTuneButton);

    // Verify recovery
    await waitFor(() => {
      expect(screen.getByText(/OOM Shield: Безопасно/i)).toBeDefined();
      expect((applyButton as HTMLButtonElement).disabled).toBe(false);
      expect(screen.getByText('30 из 48 слоев')).toBeDefined();
    });
  });

  it('allows 1-click recovery via Reset to 7B when in DangerOom', async () => {
    render(
      <VramCalculatorWidget
        detectedVramMb={8192}
        onComplete={onCompleteMock}
        onBack={onBackMock}
      />,
    );

    // Select 14B and set layers to 48
    const button14b = screen.getByText('Qwen2.5-Coder-14B').closest('button');
    expect(button14b).toBeDefined();
    if (button14b) {
      fireEvent.click(button14b);
    }
    const slider = screen.getByLabelText(/Слайдер оффлоада слоев/i);
    fireEvent.change(slider, { target: { value: '48' } });

    // Click "Сбросить к 7B"
    const resetButton = screen.getByRole('button', {
      name: /Сбросить к 7B \(Рекомендуется\)/i,
    });
    fireEvent.click(resetButton);

    // Verify back to 7B safe configuration
    expect(screen.getByText(/Конфигурация инференса: Qwen2.5-Coder-7B-Instruct/i)).toBeDefined();
    expect(screen.getByText(/OOM Shield: Безопасно/i)).toBeDefined();
  });

  it('invokes cmd_save_model_inference_profile and completes on apply click', async () => {
    render(
      <VramCalculatorWidget
        detectedVramMb={8192}
        onComplete={onCompleteMock}
        onBack={onBackMock}
      />,
    );

    const applyButton = screen.getByRole('button', {
      name: /Применить параметры и перейти к тесту/i,
    });
    fireEvent.click(applyButton);

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_save_model_inference_profile', {
        payload: {
          modelId: 'qwen2.5-coder-7b',
          modelName: 'Qwen2.5-Coder-7B-Instruct (Q4_K_M)',
          ggufPath: 'models/qwen2.5-coder-7b-instruct-q4_k_m.gguf',
          parameterSize: '7B',
          quantization: 'Q8_0',
          contextLength: 16384,
          nGpuLayers: 28,
        },
      });
      expect(onCompleteMock).toHaveBeenCalledWith({
        modelId: 'qwen2.5-coder-7b',
        modelName: 'Qwen2.5-Coder-7B-Instruct (Q4_K_M)',
        layers: 28,
        context: 16384,
        quant: 'q8_0',
      });
    });
  });

  it('calls onBack when back button is pressed', () => {
    render(
      <VramCalculatorWidget
        detectedVramMb={8192}
        onComplete={onCompleteMock}
        onBack={onBackMock}
      />,
    );

    const backButton = screen.getByRole('button', { name: /Назад/i });
    fireEvent.click(backButton);
    expect(onBackMock).toHaveBeenCalledTimes(1);
  });
});
