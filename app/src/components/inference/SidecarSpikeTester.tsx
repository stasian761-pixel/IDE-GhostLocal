import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { AlertTriangle, Cpu, Gauge, Play, RotateCw, Square } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import type { InferenceRequest, LlamaSidecarStatus, StreamTokenChunk } from '../../core/ipc/types';

interface SidecarSpikeTesterProps {
  onStatusChange?: (isRunning: boolean) => void;
}

export const SidecarSpikeTester: React.FC<SidecarSpikeTesterProps> = ({ onStatusChange }) => {
  const [prompt, setPrompt] = useState('Напиши быструю функцию бинарного поиска на Rust');
  const [output, setOutput] = useState('');
  const [tps, setTps] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [sidecarStatus, setSidecarStatus] = useState<LlamaSidecarStatus | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Poll or check initial sidecar status
  const refreshStatus = useCallback(async () => {
    try {
      const status = await invoke<LlamaSidecarStatus>('cmd_get_sidecar_status');
      setSidecarStatus(status);
      onStatusChange?.(status.isRunning);
    } catch {
      // In web/preview fallback
      setSidecarStatus({
        isRunning: false,
        host: '127.0.0.1',
        port: 11434,
        modelPath: 'models/Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf',
        nGpuLayers: 28,
        ctxSize: 16384,
      });
    }
  }, [onStatusChange]);

  useEffect(() => {
    void refreshStatus();

    // Listen to token stream events
    let unlistenFn: (() => void) | null = null;
    const setupListener = async () => {
      try {
        const unlisten = await listen<StreamTokenChunk>('inference-token', (event) => {
          const payload = event.payload;
          if (payload.token) {
            setOutput((prev) => prev + payload.token);
          }
          setTps(Math.round(payload.tokensPerSecond));
          if (payload.isFinished) {
            setIsGenerating(false);
          }
        });
        unlistenFn = unlisten;
      } catch {
        // Fallback in non-Tauri preview environments
      }
    };

    void setupListener();

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, [refreshStatus]);

  const handleStartInference = async () => {
    if (!prompt.trim() || isGenerating) {
      return;
    }
    setOutput('');
    setErrorMessage(null);
    setIsGenerating(true);

    try {
      const req: InferenceRequest = {
        prompt,
        maxTokens: 512,
        temperature: 0.2,
      };
      await invoke('cmd_inference_stream', { req });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(`Ошибка инференса: ${msg}`);
      setIsGenerating(false);
    }
  };

  const handleStopInference = () => {
    setIsGenerating(false);
  };

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 text-[var(--foreground)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
        <div className="flex items-center gap-2.5">
          <Cpu className="h-5 w-5 text-[var(--primary)]" />
          <div>
            <h3 className="text-sm font-semibold font-[var(--font-display)] text-[var(--foreground)]">
              Risk Spike: Vulkan RX 580 (Qwen 2.5 7B Q5_K_M)
            </h3>
            <p className="text-[11px] text-[var(--muted-foreground)]">
              Оффлоад 28 слоев в 8GB VRAM &bull; 10 потоков Xeon AVX2 &bull; KV-кэш q8_0
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1">
            <Gauge className="h-3.5 w-3.5 text-[var(--primary)]" />
            <span className="text-[11px] text-[var(--muted-foreground)]">Скорость:</span>
            <span
              className="font-mono text-xs font-bold text-[var(--primary)]"
              data-testid="tps-counter"
            >
              {tps} т/с
            </span>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1">
            <span className="h-2 w-2 rounded-full bg-[var(--primary)] animate-pulse" />
            <span className="text-[11px] font-medium text-[var(--foreground)]">
              {sidecarStatus?.isRunning ? 'Sidecar активен' : '127.0.0.1:11434'}
            </span>
          </div>
        </div>
      </div>

      {/* Prompt input */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="spike-prompt-input"
          className="text-xs font-medium text-[var(--foreground)]"
        >
          Промпт для генерации кода (Direct Vulkan Pipeline):
        </label>
        <textarea
          id="spike-prompt-input"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={isGenerating}
          rows={3}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] p-2.5 font-mono text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--primary)] resize-none disabled:opacity-60"
          placeholder="Введите инструкцию или запрос на генерацию кода..."
        />
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleStartInference}
            disabled={isGenerating || !prompt.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)] hover:brightness-110 disabled:opacity-50 transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
            aria-label="Запустить локальный инференс"
          >
            {isGenerating ? (
              <>
                <RotateCw className="h-3.5 w-3.5 animate-spin" />
                <span>Генерация...</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Запустить инференс</span>
              </>
            )}
          </button>

          {isGenerating && (
            <button
              type="button"
              onClick={handleStopInference}
              className="flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition-all"
              aria-label="Прервать генерацию"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Остановить</span>
            </button>
          )}
        </div>

        <div className="text-[11px] text-[var(--muted-foreground)]">
          Target SLA: <span className="font-semibold text-[var(--primary)]">&ge; 25 т/с</span>{' '}
          &bull; TTFT &lt; 600 мс
        </div>
      </div>

      {/* Error notification */}
      {errorMessage && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Output preview */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
          <span>Потоковый вывод модели (SSE Stream):</span>
          {output && (
            <span className="text-[11px] text-[var(--primary)]">
              {isGenerating ? 'Прием токенов...' : 'Генерация завершена'}
            </span>
          )}
        </div>
        <pre
          data-testid="inference-output-pre"
          className="min-h-[120px] max-h-[260px] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-xs text-[var(--foreground)] whitespace-pre-wrap select-text"
        >
          {output ||
            (isGenerating
              ? 'Подключение к llama-server...'
              : 'Нажмите «Запустить инференс» для проверки скорости генерации...')}
        </pre>
      </div>
    </div>
  );
};
