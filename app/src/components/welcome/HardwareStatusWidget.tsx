import { Activity, Cpu, HardDrive, Sparkles, Zap } from 'lucide-react';
import type React from 'react';
import type { HardwareStatusDto } from '../../core/ipc/types';

interface HardwareStatusWidgetProps {
  hardwareStatus: HardwareStatusDto | null;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function getBarColorClass(percent: number): string {
  if (percent >= 90) return 'bg-rose-500';
  if (percent >= 75) return 'bg-amber-500';
  return 'bg-[var(--primary)]';
}

export const HardwareStatusWidget: React.FC<HardwareStatusWidgetProps> = ({ hardwareStatus }) => {
  const gpuName = hardwareStatus?.gpuName || 'Определение GPU...';
  const totalVramMb = hardwareStatus?.gpuVramTotalMb ?? 0;
  const freeVramMb = hardwareStatus?.gpuVramFreeMb ?? 0;
  const usedVramMb = Math.max(0, totalVramMb - freeVramMb);
  const vramPercent = totalVramMb > 0 ? clampPercent((usedVramMb / totalVramMb) * 100) : 0;

  const totalRamMb = hardwareStatus?.systemRamTotalMb ?? 0;
  const freeRamMb = hardwareStatus?.systemRamFreeMb ?? 0;
  const usedRamMb = Math.max(0, totalRamMb - freeRamMb);
  const ramPercent = totalRamMb > 0 ? clampPercent((usedRamMb / totalRamMb) * 100) : 0;

  const cpuPercent = clampPercent(hardwareStatus?.cpuUsagePercent ?? 0);
  const cpuName = hardwareStatus?.cpuName?.trim() || 'Определение процессора...';
  const cpuTopology =
    hardwareStatus?.cpuCores && hardwareStatus?.cpuThreads
      ? `${hardwareStatus.cpuHasAvx2 ? 'AVX2 • ' : ''}${hardwareStatus.cpuCores}C/${hardwareStatus.cpuThreads}T`
      : '';

  const totalVramGb = totalVramMb > 0 ? (totalVramMb / 1024).toFixed(1) : '—';
  const usedVramGb = totalVramMb > 0 ? (usedVramMb / 1024).toFixed(1) : '—';
  const totalRamGb = totalRamMb > 0 ? (totalRamMb / 1024).toFixed(1) : '—';
  const usedRamGb = totalRamMb > 0 ? (usedRamMb / 1024).toFixed(1) : '—';

  const activeModelLabel = hardwareStatus?.activeModelName
    ? hardwareStatus.activeModelQuantization
      ? `${hardwareStatus.activeModelName} (${hardwareStatus.activeModelQuantization})`
      : hardwareStatus.activeModelName
    : 'Модель не выбрана';

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="mb-3 flex items-center justify-between border-b border-[var(--border)] pb-2 text-xs font-semibold text-[var(--foreground)]">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[var(--accent)]" />
          <span>Статус готовности железа (Live-мониторинг)</span>
        </div>
        <span className="flex items-center gap-1.5 text-[10px] text-[var(--muted-foreground)]">
          <Activity className="h-3 w-3 text-[var(--primary)]" />
          <span>Профиль: {gpuName}</span>
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        {/* GPU & Live VRAM */}
        <div className="rounded-lg bg-[var(--muted)]/40 p-3 flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-medium text-[var(--foreground)]">
              <Zap className="h-3.5 w-3.5 text-[var(--primary)]" />
              <span>Видеокарта (GPU)</span>
            </div>
            <div
              className="mt-1 text-[11px] text-[var(--muted-foreground)] truncate"
              title={gpuName}
            >
              {gpuName} {totalVramMb > 0 ? `(${totalVramMb} MB)` : ''}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] font-mono text-[var(--primary)]">
              <span>
                VRAM: {usedVramGb} / {totalVramGb} ГБ
              </span>
              <span data-testid="vram-percent-label">{vramPercent}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border)]/60">
              <div
                data-testid="vram-usage-bar"
                className={`h-full rounded-full transition-all duration-500 ${getBarColorClass(vramPercent)}`}
                style={{ width: `${vramPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Active Local Model */}
        <div className="rounded-lg bg-[var(--muted)]/40 p-3 flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-medium text-[var(--foreground)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Активная нейросеть</span>
            </div>
            <div
              className="mt-1 text-[11px] text-[var(--muted-foreground)] truncate"
              title={activeModelLabel}
            >
              {activeModelLabel}
            </div>
          </div>
          <div className="text-[10px] text-[var(--accent)] font-mono">
            Статус:{' '}
            {hardwareStatus?.sidecarStatus === 'ready'
              ? '🟢 Готова (llama-server Vulkan)'
              : '🟡 Инициализация'}
          </div>
        </div>

        {/* Live CPU Load & Live RAM */}
        <div className="rounded-lg bg-[var(--muted)]/40 p-3 flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-medium text-[var(--foreground)]">
              <HardDrive className="h-3.5 w-3.5 text-[var(--foreground)]" />
              <span>Процессор и память</span>
            </div>
            <div
              className="mt-1 text-[11px] text-[var(--muted-foreground)] truncate"
              title={`${cpuName} ${cpuTopology}`}
            >
              {cpuName} {cpuTopology ? `(${cpuTopology})` : ''}
            </div>
          </div>

          <div className="space-y-1.5">
            {/* Live CPU % */}
            <div className="space-y-0.5">
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--muted-foreground)]">
                <span>ЦП (нагрузка)</span>
                <span data-testid="cpu-percent-label">{cpuPercent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]/60">
                <div
                  data-testid="cpu-usage-bar"
                  className={`h-full rounded-full transition-all duration-500 ${getBarColorClass(cpuPercent)}`}
                  style={{ width: `${cpuPercent}%` }}
                />
              </div>
            </div>

            {/* Live RAM */}
            <div className="space-y-0.5">
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--muted-foreground)]">
                <span>
                  ОЗУ: {usedRamGb} / {totalRamGb} ГБ
                </span>
                <span data-testid="ram-percent-label">{ramPercent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]/60">
                <div
                  data-testid="ram-usage-bar"
                  className={`h-full rounded-full transition-all duration-500 ${getBarColorClass(ramPercent)}`}
                  style={{ width: `${ramPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
