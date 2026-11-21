import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Code2,
  Gauge,
  HardDrive,
  Play,
  RefreshCw,
  Sparkles,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { BenchmarkFinalReport, BenchmarkTelemetryPoint } from '../../core/ipc/types';

export interface LiveSmokeBenchmarkStepProps {
  onComplete?: () => void;
  onBack?: () => void;
  synthetic?: boolean;
}

export const LiveSmokeBenchmarkStep: React.FC<LiveSmokeBenchmarkStepProps> = ({
  onComplete,
  onBack,
  synthetic,
}) => {
  const [isRunning, setIsRunning] = useState(false);
  const [currentTps, setCurrentTps] = useState<number>(0);
  const [tokensCount, setTokensCount] = useState<number>(0);
  const [peakVram, setPeakVram] = useState<number>(7120);
  const [streamedText, setStreamedText] = useState<string>('');
  const [report, setReport] = useState<BenchmarkFinalReport | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const codeContainerRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;

    listen<BenchmarkTelemetryPoint>('benchmark-telemetry', (event) => {
      const p = event.payload;
      setCurrentTps(p.currentTps);
      setTokensCount(p.tokensGenerated);
      if (p.vramUsedMb > 0) {
        setPeakVram(p.vramUsedMb);
      }
      if (p.latestToken) {
        setStreamedText((prev) => prev + p.latestToken);
      }
    }).then((unsub) => {
      unlistenFn = unsub;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

  // Auto-scroll streamed text to bottom
  useEffect(() => {
    if (codeContainerRef.current) {
      codeContainerRef.current.scrollTop = codeContainerRef.current.scrollHeight;
    }
  }, []);

  const handleStartBenchmark = async () => {
    setIsRunning(true);
    setReport(null);
    setErrorMsg(null);
    setStreamedText('');
    setTokensCount(0);
    setCurrentTps(0);

    try {
      const res = await invoke<BenchmarkFinalReport>('cmd_run_smoke_benchmark', {
        synthetic,
      });
      setReport(res);
      setCurrentTps(res.tokensPerSecond);
      setTokensCount(res.completionTokens);
      setPeakVram(res.peakVramMb);
    } catch (err) {
      setErrorMsg(
        typeof err === 'string'
          ? err
          : 'Сбой выполнения бенчмарка инференса. Проверьте состояние sidecar.',
      );
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <section aria-label="Стресс-бенчмарк инференса на живом GPU" className="flex flex-col gap-6">
      {/* Step Header */}
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-[var(--foreground)] flex items-center gap-2">
          <Gauge className="h-4 w-4 text-[var(--primary)]" />
          <span>Шаг 4: Live Smoke-бенчмарк инференса (TASK-008)</span>
        </h2>
        <p className="text-xs text-[var(--muted-foreground)]">
          Стресс-прогон инференса реального кода на AMD Radeon RX 580 (Vulkan 1.3) с замером TTFT,
          скорости токенов/сек и пикового расхода VRAM
        </p>
      </div>

      {/* Live Gauges Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Speed / TPS Gauge */}
        <div className="flex flex-col gap-1.5 p-4 rounded-xl border border-[var(--border)] bg-[var(--card)]">
          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Gauge className="h-3.5 w-3.5 text-cyan-400" /> Скорость генерации
            </span>
            <span className="text-[10px] font-mono text-[var(--muted-foreground)]">
              Норма: ≥22 т/с
            </span>
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-2xl font-mono font-bold text-cyan-400">
              {isRunning ? currentTps.toFixed(1) : report ? report.tokensPerSecond.toFixed(1) : '—'}
            </span>
            <span className="text-xs text-[var(--muted-foreground)]">т/с</span>
          </div>
          <div className="text-[10px] text-[var(--muted-foreground)]">
            {isRunning ? (
              <span className="text-cyan-400 animate-pulse font-mono">
                Генерация: {tokensCount} из 256 токенов
              </span>
            ) : report ? (
              <span className="text-emerald-400">
                Сгенерировано {report.completionTokens} токенов
              </span>
            ) : (
              <span>Ожидание запуска теста</span>
            )}
          </div>
        </div>

        {/* TTFT Gauge */}
        <div className="flex flex-col gap-1.5 p-4 rounded-xl border border-[var(--border)] bg-[var(--card)]">
          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Zap className="h-3.5 w-3.5 text-amber-400" /> Первый токен (TTFT)
            </span>
            <span className="text-[10px] font-mono text-[var(--muted-foreground)]">
              Норма: ≤800 мс
            </span>
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-2xl font-mono font-bold text-amber-400">
              {report ? report.ttftMs : isRunning ? '...' : '—'}
            </span>
            {report && <span className="text-xs text-[var(--muted-foreground)]">мс</span>}
          </div>
          <div className="text-[10px] text-[var(--muted-foreground)]">
            {report ? (
              report.ttftMs <= 600 ? (
                <span className="text-emerald-400">Отличный отклик кэша</span>
              ) : (
                <span className="text-amber-400">В пределах нормы</span>
              )
            ) : isRunning ? (
              <span>Замер времени отклика...</span>
            ) : (
              <span>Время до первого токена</span>
            )}
          </div>
        </div>

        {/* VRAM Telemetry Gauge */}
        <div className="flex flex-col gap-1.5 p-4 rounded-xl border border-[var(--border)] bg-[var(--card)]">
          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
            <span className="flex items-center gap-1.5 font-medium">
              <HardDrive className="h-3.5 w-3.5 text-emerald-400" /> Пиковая VRAM
            </span>
            <span className="text-[10px] font-mono text-[var(--muted-foreground)]">
              Лимит: 7400 МБ
            </span>
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-2xl font-mono font-bold text-emerald-400">
              {report ? report.peakVramMb : isRunning ? peakVram : '—'}
            </span>
            <span className="text-xs text-[var(--muted-foreground)]">МБ / 8192 МБ</span>
          </div>
          <div className="text-[10px] text-[var(--muted-foreground)]">
            {report ? (
              <span className="text-emerald-400">OOM Shield: 100% стабильность</span>
            ) : isRunning ? (
              <span className="text-cyan-400">Телеметрия RX 580 активна</span>
            ) : (
              <span>Пиковая нагрузка видеокарты</span>
            )}
          </div>
        </div>
      </div>

      {/* Streaming Code Generation Window */}
      <div className="flex flex-col gap-2 p-4 rounded-xl border border-[var(--border)] bg-[var(--card)]">
        <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)] border-b border-[var(--border)] pb-2.5">
          <span className="flex items-center gap-1.5 font-medium text-[var(--foreground)]">
            <Code2 className="h-4 w-4 text-[var(--primary)]" />
            <span>Потоковый вывод кода (Rust Merge Sort Benchmark):</span>
          </span>
          <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
            {isRunning ? 'Streaming...' : streamedText ? 'Completed' : 'Ready'}
          </span>
        </div>

        <pre
          ref={codeContainerRef}
          aria-label="Терминал вывода сгенерированного кода бенчмарка"
          className="h-40 w-full overflow-y-auto p-3 rounded-lg bg-[var(--background)] border border-[var(--border)] font-mono text-xs text-slate-200 leading-relaxed whitespace-pre-wrap select-text"
        >
          {streamedText ? (
            <>
              {streamedText}
              {isRunning && (
                <span className="inline-block w-2 h-3.5 ml-0.5 bg-[var(--primary)] animate-pulse align-middle" />
              )}
            </>
          ) : (
            <span className="text-[var(--muted-foreground)] italic">
              Нажмите «Запустить стресс-бенчмарк» для начала нагрузочного тестирования инференса...
            </span>
          )}
        </pre>
      </div>

      {/* Verdict / Result Notice */}
      {report && (
        <output
          aria-live="polite"
          className={`flex items-start gap-3 p-4 rounded-xl border ${
            report.isPassed
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
          }`}
        >
          {report.isPassed ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          )}
          <div className="flex flex-col gap-1">
            <h4 className="text-xs font-bold">
              {report.isPassed
                ? '✅ BENCHMARK PASSED — Аппаратный профиль готов к работе!'
                : '⚠️ Внимание: Требуется корректировка параметров'}
            </h4>
            <p className="text-xs opacity-90">{report.verdictMessage}</p>
          </div>
        </output>
      )}

      {/* Error Message */}
      {errorMsg && (
        <output
          aria-live="assertive"
          className="flex items-start gap-2.5 p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-300 text-xs"
        >
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </output>
      )}

      {/* Footer Actions */}
      <div className="flex items-center justify-between pt-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)] focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Назад</span>
          </button>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleStartBenchmark}
            disabled={isRunning}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[var(--primary)]/40 bg-[var(--primary)]/15 hover:bg-[var(--primary)]/25 disabled:opacity-40 text-xs font-semibold text-[var(--primary)] transition-all focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            {isRunning ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>Тестирование... ({tokensCount} ток)</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                <span>{report ? 'Повторить бенчмарк' : 'Запустить стресс-бенчмарк'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onComplete}
            disabled={!report?.isPassed}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--primary)] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-[var(--background)] transition-all shadow-md focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Sparkles className="h-4 w-4" />
            <span>Завершить настройку</span>
          </button>
        </div>
      </div>
    </section>
  );
};
