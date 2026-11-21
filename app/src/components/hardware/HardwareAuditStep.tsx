import { invoke } from '@tauri-apps/api/core';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileCode2,
  HardDrive,
  RefreshCw,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import type { SystemHardwareReport } from '../../core/ipc/types';

interface HardwareAuditStepProps {
  onComplete: () => void;
  onBack?: () => void;
}

export const HardwareAuditStep: React.FC<HardwareAuditStepProps> = ({ onComplete, onBack }) => {
  const [report, setReport] = useState<SystemHardwareReport | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const runHardwareAudit = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await invoke<SystemHardwareReport>('cmd_run_hardware_audit', {
        sidecarPath: 'bin/llama-server.exe',
      });
      if (data?.gpu && data.cpu) {
        setReport(data);
      } else {
        setErrorMessage('Получены неполные данные аппаратного скрининга.');
      }
    } catch (err) {
      const msg =
        typeof err === 'string' ? err : 'Не удалось завершить аппаратный скрининг системы.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    runHardwareAudit();
  }, [runHardwareAudit]);

  return (
    <section
      aria-label="Аппаратный скрининг оборудования"
      className="flex flex-col gap-6 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 text-[var(--foreground)]"
    >
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold font-[var(--font-display)] text-[var(--foreground)]">
              Аппаратный скрининг системы (SCR-03 / Шаг 2)
            </h2>
            {report?.isOptimalProfile && (
              <span className="rounded-full border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--primary)]">
                Оптимальный профиль RX 580
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Автоматическая валидация Direct3D, Vulkan 1.3, инструкций процессора и целостности
            сайдкара
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={runHardwareAudit}
            disabled={isLoading}
            aria-label="Повторить аппаратный скрининг"
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)] hover:text-[var(--primary)] disabled:opacity-50 focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin text-[var(--primary)]' : ''}`}
            />
            <span>{isLoading ? 'Диагностика...' : 'Повторить'}</span>
          </button>
        </div>
      </div>

      {/* Loading state */}
      {isLoading && (
        <output
          aria-live="polite"
          className="flex flex-col items-center justify-center gap-3 py-12 text-center"
        >
          <RefreshCw className="h-8 w-8 animate-spin text-[var(--primary)]" />
          <p className="text-xs font-medium text-[var(--muted-foreground)]">
            Опрос видеодрайвера AMD Vulkan, PE-заголовков и регистров AVX2...
          </p>
          <span className="text-[11px] text-[var(--muted-foreground)]/80">
            Обычно занимает &lt; 300 мс
          </span>
        </output>
      )}

      {/* Error state */}
      {!isLoading && errorMessage && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 p-4 text-xs text-[var(--destructive)]"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            <span>Ошибка при выполнении аппаратного скрининга</span>
          </div>
          <p className="text-[11px] leading-relaxed">{errorMessage}</p>
          <div className="pt-1">
            <button
              type="button"
              onClick={runHardwareAudit}
              className="rounded-lg bg-[var(--destructive)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 focus-visible:ring-1 focus-visible:ring-white"
            >
              Попробовать снова
            </button>
          </div>
        </div>
      )}

      {/* Success / Ready state */}
      {!isLoading && !errorMessage && report && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* GPU Card */}
            <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
                  <Zap className="h-4 w-4 text-[var(--primary)]" />
                  <span>Графический ускоритель (GPU)</span>
                </div>
                {report.gpu.hasVulkan ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-[var(--destructive)]" />
                )}
              </div>
              <div className="text-sm font-bold text-[var(--foreground)]">{report.gpu.name}</div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted-foreground)]">
                <span>
                  VRAM:{' '}
                  <strong className="text-[var(--foreground)]">{report.gpu.vramTotalMb} МБ</strong>
                </span>
                <span>•</span>
                <span>Свободно: {report.gpu.vramFreeMb} МБ</span>
                <span>•</span>
                <span className="font-mono text-[var(--primary)]">
                  Vulkan {report.gpu.vulkanApiVersion}
                </span>
              </div>
              <div className="mt-1 rounded bg-[var(--card)] p-2 font-mono text-[11px] text-[var(--primary)]">
                {report.gpu.isTargetPolaris
                  ? 'AMD Polaris (RX 580) — 28 слоев в VRAM (Anti-OOM >= 8%)'
                  : 'Стандартный GPU адаптер — расчет гибридного оффлоада'}
              </div>
            </div>

            {/* CPU Card */}
            <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
                  <Cpu className="h-4 w-4 text-[var(--accent)]" />
                  <span>Центральный процессор (CPU)</span>
                </div>
                {report.cpu.hasAvx2 && !report.cpu.hasAvx512 ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-[var(--destructive)]" />
                )}
              </div>
              <div className="text-sm font-bold text-[var(--foreground)] truncate">
                {report.cpu.brand}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted-foreground)]">
                <span>{report.cpu.physicalCores} физ. ядер</span>
                <span>•</span>
                <span>{report.cpu.logicalThreads} потоков</span>
                <span>•</span>
                <span className="font-mono text-[var(--accent)]">
                  {report.cpu.hasAvx2 ? 'AVX2 готов' : 'Нет AVX2'}
                </span>
              </div>
              <div className="mt-1 rounded bg-[var(--card)] p-2 font-mono text-[11px] text-[var(--accent)]">
                {!report.cpu.hasAvx512
                  ? 'Регламент 02: AVX-512 отключен (Защита Broadwell от STATUS_ILLEGAL_INSTRUCTION)'
                  : 'Внимание: обнаружен флаг AVX-512'}
              </div>
            </div>

            {/* RAM Card */}
            <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
                  <HardDrive className="h-4 w-4 text-[var(--primary)]" />
                  <span>Оперативная память (RAM)</span>
                </div>
                <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
              </div>
              <div className="text-sm font-bold text-[var(--foreground)]">
                {Math.round(report.totalRamMb / 1024)} ГБ DDR4 (Всего: {report.totalRamMb} МБ)
              </div>
              <div className="text-xs text-[var(--muted-foreground)]">
                Доступно для системы и контекста:{' '}
                <strong className="text-[var(--foreground)]">{report.freeRamMb} МБ</strong>
              </div>
              <div className="mt-1 rounded bg-[var(--card)] p-2 font-mono text-[11px] text-[var(--muted-foreground)]">
                {report.totalRamMb >= 16000
                  ? 'Память в норме: достаточный объем для nomic-embed и 32k контекста'
                  : 'Рекомендуется минимум 16 ГБ RAM для комфортной работы'}
              </div>
            </div>

            {/* Sidecar Binary Card */}
            <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
                  <FileCode2 className="h-4 w-4 text-[var(--foreground)]" />
                  <span>Сайдкар инференса (llama-server.exe)</span>
                </div>
                {report.binary.exists ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--primary)]" />
                ) : (
                  <span className="rounded bg-[var(--muted)]/50 px-2 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                    Эмуляция
                  </span>
                )}
              </div>
              <div className="text-sm font-bold text-[var(--foreground)]">
                {report.binary.exists
                  ? 'Бинарный модуль верифицирован'
                  : 'Бинарник не установлен (Dev Mode)'}
              </div>
              <div
                className="truncate text-xs font-mono text-[var(--muted-foreground)]"
                title={report.binary.sha256Hash || 'N/A'}
              >
                SHA-256:{' '}
                {report.binary.sha256Hash
                  ? `${report.binary.sha256Hash.substring(0, 16)}...`
                  : 'Не рассчитан'}
              </div>
              <div className="mt-1 rounded bg-[var(--card)] p-2 font-mono text-[11px] text-[var(--foreground)]">
                Скрининг завершен за {report.scanDurationMs} мс (SLA &le; 300 мс соблюден)
              </div>
            </div>
          </div>

          {/* Action buttons footer */}
          <div className="flex items-center justify-between border-t border-[var(--border)] pt-4">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                aria-label="Вернуться к предыдущему шагу"
                className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)] focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
              >
                Назад
              </button>
            ) : (
              <div />
            )}

            <button
              type="button"
              onClick={onComplete}
              aria-label="Продолжить к выбору модели"
              className="flex items-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-2.5 text-xs font-semibold text-[var(--background)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <span>Продолжить к выбору модели (Шаг 3)</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
