import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SidecarSpikeTester } from './SidecarSpikeTester';

const mockInvoke = vi.fn();
const mockListen = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

describe('SidecarSpikeTester Component (TASK-002)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_sidecar_status') {
        return Promise.resolve({
          isRunning: true,
          host: '127.0.0.1',
          port: 11434,
          modelPath: 'models/Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf',
          nGpuLayers: 28,
          ctxSize: 16384,
        });
      }
      if (cmd === 'cmd_inference_stream') {
        return Promise.resolve();
      }
      return Promise.resolve();
    });

    mockListen.mockResolvedValue(() => {});
  });

  it('renders correctly with default prompt and idle state', async () => {
    render(<SidecarSpikeTester />);

    expect(screen.getByText(/Risk Spike: Vulkan RX 580/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue(/бинарного поиска/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /запустить локальный инференс/i }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('tps-counter')).toHaveTextContent('0 т/с');
  });

  it('allows editing prompt and triggers cmd_inference_stream on click', async () => {
    render(<SidecarSpikeTester />);

    const textarea = screen.getByDisplayValue(/бинарного поиска/i);
    fireEvent.change(textarea, { target: { value: 'Напиши функцию quicksort' } });

    expect(screen.getByDisplayValue('Напиши функцию quicksort')).toBeInTheDocument();

    const startBtn = screen.getByRole('button', { name: /запустить локальный инференс/i });
    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('cmd_inference_stream', {
        req: {
          prompt: 'Напиши функцию quicksort',
          maxTokens: 512,
          temperature: 0.2,
        },
      });
    });
  });

  it('displays error message when inference stream fails', async () => {
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_inference_stream') {
        return Promise.reject(new Error('Connection refused by 127.0.0.1:11434'));
      }
      return Promise.resolve();
    });

    render(<SidecarSpikeTester />);

    const startBtn = screen.getByRole('button', { name: /запустить локальный инференс/i });
    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(screen.getByText(/Ошибка инференса: Connection refused/i)).toBeInTheDocument();
    });
  });

  it('handles incoming token stream events and updates TPS and text', async () => {
    let capturedListener:
      | ((event: {
          payload: { token: string; isFinished: boolean; tokensPerSecond: number };
        }) => void)
      | null = null;

    mockListen.mockImplementation((event: string, callback: unknown) => {
      if (event === 'inference-token') {
        capturedListener = callback as typeof capturedListener;
      }
      return Promise.resolve(() => {});
    });

    render(<SidecarSpikeTester />);

    await waitFor(() => {
      expect(mockListen).toHaveBeenCalledWith('inference-token', expect.any(Function));
    });

    // Simulate token chunks
    expect(capturedListener).not.toBeNull();
    const emitEvent = capturedListener as unknown as (ev: {
      payload: { token: string; isFinished: boolean; tokensPerSecond: number };
    }) => void;
    emitEvent({
      payload: { token: 'fn quicksort()', isFinished: false, tokensPerSecond: 29.4 },
    });

    await waitFor(() => {
      expect(screen.getByTestId('inference-output-pre')).toHaveTextContent('fn quicksort()');
      expect(screen.getByTestId('tps-counter')).toHaveTextContent('29 т/с');
    });
  });
});
