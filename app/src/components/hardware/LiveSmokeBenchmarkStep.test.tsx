import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BenchmarkFinalReport, BenchmarkTelemetryPoint } from '../../core/ipc/types';
import { LiveSmokeBenchmarkStep } from './LiveSmokeBenchmarkStep';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(),
}));

const mockPassedReport: BenchmarkFinalReport = {
  ttftMs: 480,
  promptTokens: 38,
  completionTokens: 256,
  totalTimeMs: 8700,
  tokensPerSecond: 29.4,
  peakVramMb: 7120,
  isPassed: true,
  verdictMessage: 'Отлично! Скорость инференса на RX 580: 29.4 т/с (норматив выполнен)',
};

describe('LiveSmokeBenchmarkStep (TASK-008 / FEAT-SCR03-008 & FEAT-SCR05-014)', () => {
  const onCompleteMock = vi.fn();
  const onBackMock = vi.fn();
  let telemetryListener: ((event: { payload: BenchmarkTelemetryPoint }) => void) | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    telemetryListener = null;

    vi.mocked(listen).mockImplementation(async (event, callback) => {
      if (event === 'benchmark-telemetry') {
        telemetryListener = callback as (event: { payload: BenchmarkTelemetryPoint }) => void;
      }
      return () => {};
    });

    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_run_smoke_benchmark') {
        return mockPassedReport;
      }
      return undefined;
    });
  });

  it('renders initial idle state with metric cards and disabled complete button', () => {
    render(
      <LiveSmokeBenchmarkStep onComplete={onCompleteMock} onBack={onBackMock} synthetic={true} />,
    );

    expect(screen.getByText(/Шаг 4: Live Smoke-бенчмарк инференса/i)).toBeDefined();
    expect(screen.getByText(/Скорость генерации/i)).toBeDefined();
    expect(screen.getByText(/Первый токен \(TTFT\)/i)).toBeDefined();
    expect(screen.getByText(/Пиковая VRAM/i)).toBeDefined();

    // Start benchmark button is available
    const startBtn = screen.getByRole('button', { name: /Запустить стресс-бенчмарк/i });
    expect(startBtn).toBeDefined();

    // Complete button is disabled before run
    const completeBtn = screen.getByRole('button', { name: /Завершить настройку/i });
    expect((completeBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it('handles running benchmark, receiving telemetry, and displaying passed report', async () => {
    render(
      <LiveSmokeBenchmarkStep onComplete={onCompleteMock} onBack={onBackMock} synthetic={true} />,
    );

    const startBtn = screen.getByRole('button', { name: /Запустить стресс-бенчмарк/i });
    fireEvent.click(startBtn);

    // Simulate incoming streaming telemetry chunk
    if (telemetryListener) {
      telemetryListener({
        payload: {
          timestampMs: 1200,
          currentTps: 28.5,
          vramUsedMb: 7120,
          tokensGenerated: 35,
          latestToken: 'fn merge_sort',
        },
      });
    }

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_run_smoke_benchmark', {
        synthetic: true,
      });
      // Passed banner rendered
      expect(screen.getByText(/BENCHMARK PASSED/i)).toBeDefined();
      expect(screen.getByText(/Отлично! Скорость инференса на RX 580: 29.4/i)).toBeDefined();
      expect(screen.getByText('29.4')).toBeDefined();
      expect(screen.getByText('480')).toBeDefined();
    });

    // Complete button is now enabled
    const completeBtn = screen.getByRole('button', { name: /Завершить настройку/i });
    expect((completeBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(completeBtn);
    expect(onCompleteMock).toHaveBeenCalledTimes(1);
  });

  it('handles onBack navigation callback', () => {
    render(<LiveSmokeBenchmarkStep onComplete={onCompleteMock} onBack={onBackMock} />);

    const backBtn = screen.getByRole('button', { name: /Назад/i });
    fireEvent.click(backBtn);
    expect(onBackMock).toHaveBeenCalledTimes(1);
  });

  it('displays error message when benchmark fails', async () => {
    vi.mocked(invoke).mockRejectedValueOnce('llama-server недоступен на 127.0.0.1:11434');

    render(<LiveSmokeBenchmarkStep onComplete={onCompleteMock} onBack={onBackMock} />);

    const startBtn = screen.getByRole('button', { name: /Запустить стресс-бенчмарк/i });
    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(screen.getByText(/llama-server недоступен на 127.0.0.1:11434/i)).toBeDefined();
    });
  });
});
