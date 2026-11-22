import { Cpu, HardDrive, Sparkles, Zap } from 'lucide-react';
import type React from 'react';
import type { HardwareStatusDto } from '../../core/ipc/types';

interface HardwareStatusWidgetProps {
  hardwareStatus: HardwareStatusDto | null;
}

export const HardwareStatusWidget: React.FC<HardwareStatusWidgetProps> = ({ hardwareStatus }) => {
  const gpuName = hardwareStatus?.gpuName || 'AMD Radeon RX 580 Series';
  const totalVramGb = hardwareStatus?.gpuVramTotalMb
    ? (hardwareStatus.gpuVramTotalMb / 1024).toFixed(1)
    : '8.0';
  const usedVramGb = hardwareStatus
    ? ((hardwareStatus.gpuVramTotalMb - hardwareStatus.gpuVramFreeMb) / 1024).toFixed(1)
    : '5.4';
  const totalRamGb = hardwareStatus?.systemRamTotalMb
    ? (hardwareStatus.systemRamTotalMb / 1024).toFixed(1)
    : '24.0';
  const usedRamGb = hardwareStatus
    ? ((hardwareStatus.systemRamTotalMb - hardwareStatus.systemRamFreeMb) / 1024).toFixed(1)
    : '4.8';

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="mb-3 flex items-center justify-between border-b border-[var(--border)] pb-2 text-xs font-semibold text-[var(--foreground)]">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[var(--accent)]" />
          <span>Статус готовности железа (Hardware Auto-Tuner & Local Model)</span>
        </div>
        <span className="text-[10px] text-[var(--muted-foreground)]">Профиль: {gpuName}</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="rounded-lg bg-[var(--muted)]/40 p-3">
          <div className="flex items-center gap-2 font-medium text-[var(--foreground)]">
            <Zap className="h-3.5 w-3.5 text-[var(--primary)]" />
            <span>Видеокарта (GPU)</span>
          </div>
          <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
            {gpuName} ({hardwareStatus?.gpuVramTotalMb ?? 8192} MB)
          </div>
          <div className="mt-2 text-[10px] text-[var(--primary)] font-mono">
            VRAM: [████████████░░░░] {usedVramGb} / {totalVramGb} GB
          </div>
        </div>

        <div className="rounded-lg bg-[var(--muted)]/40 p-3">
          <div className="flex items-center gap-2 font-medium text-[var(--foreground)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Активная нейросеть</span>
          </div>
          <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
            Qwen2.5-Coder-7B-Instruct (Q4_K_M)
          </div>
          <div className="mt-2 text-[10px] text-[var(--accent)] font-mono">
            Статус:{' '}
            {hardwareStatus?.sidecarStatus === 'ready'
              ? '🟢 В памяти VRAM (100%)'
              : '🟡 Инициализация'}
          </div>
        </div>

        <div className="rounded-lg bg-[var(--muted)]/40 p-3">
          <div className="flex items-center gap-2 font-medium text-[var(--foreground)]">
            <HardDrive className="h-3.5 w-3.5 text-[var(--foreground)]" />
            <span>Процессор и память</span>
          </div>
          <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
            Intel Xeon E5-2630 v4 (AVX2 • 10C/20T)
          </div>
          <div className="mt-2 text-[10px] text-[var(--muted-foreground)] font-mono">
            ОЗУ: [████░░░░░░░░░░] {usedRamGb} / {totalRamGb} GB
          </div>
        </div>
      </div>
    </div>
  );
};
