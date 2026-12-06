import { Cpu, Gauge, Layers, Monitor } from 'lucide-react';
import type React from 'react';
import type { DisplayResolution, GgufFitCategory, GgufVramFitDto } from '../../core/ipc/ggufTypes';

export interface VramFitGaugeProps {
  vramFit: GgufVramFitDto;
  displayResolution: DisplayResolution;
  targetContextTokens: number;
  isRecalculating: boolean;
  onChangeResolution: (resolution: DisplayResolution) => void;
  onChangeContextTokens: (tokens: number) => void;
}

interface FitBadgeStyle {
  label: string;
  toneClass: string;
  hint: string;
}

const FIT_BADGE_MAP: Record<GgufFitCategory, FitBadgeStyle> = {
  gpuFull: {
    label: '🟢 100% GPU VRAM Fit',
    toneClass: 'border-[var(--primary)]/50 bg-[var(--primary)]/15 text-[var(--primary)]',
    hint: 'Все слои помещаются в видеопамять AMD RX 580 без выгрузки на CPU.',
  },
  hybrid: {
    label: '🟡 Hybrid Offload',
    toneClass: 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)]',
    hint: 'Часть слоёв на RX 580 (Vulkan), остаток вычисляется на Xeon AVX2.',
  },
  oomHazard: {
    label: '🔴 OOM Hazard',
    toneClass:
      'border-[var(--destructive)]/50 bg-[var(--destructive)]/15 text-[var(--destructive)]',
    hint: 'Превышает безопасный бюджет VRAM RX 580. Уменьшите контекст или выберите меньшее квантование.',
  },
};

const CONTEXT_PRESETS = [
  { tokens: 2048, label: '2K' },
  { tokens: 4096, label: '4K' },
  { tokens: 8192, label: '8K' },
  { tokens: 16384, label: '16K' },
] as const;

interface VramSegments {
  systemPct: number;
  weightsPct: number;
  kvPct: number;
  freePct: number;
  freeHeadroomMb: number;
  usedWithSystemMb: number;
}

export function computeVramSegments(vramFit: GgufVramFitDto): VramSegments {
  const total = Math.max(1, vramFit.totalVramMb);
  const usedWithSystemMb = vramFit.systemHeadroomMb + vramFit.weightsVramMb + vramFit.kvCacheVramMb;
  const freeHeadroomMb = Math.max(0, total - usedWithSystemMb);
  const scaleBase = Math.max(total, usedWithSystemMb);

  return {
    systemPct: Number(((vramFit.systemHeadroomMb / scaleBase) * 100).toFixed(2)),
    weightsPct: Number(((vramFit.weightsVramMb / scaleBase) * 100).toFixed(2)),
    kvPct: Number(((vramFit.kvCacheVramMb / scaleBase) * 100).toFixed(2)),
    freePct: Number(((freeHeadroomMb / scaleBase) * 100).toFixed(2)),
    freeHeadroomMb,
    usedWithSystemMb,
  };
}

const ResolutionToggle: React.FC<{
  value: DisplayResolution;
  disabled: boolean;
  onChange: (res: DisplayResolution) => void;
}> = ({ value, disabled, onChange }) => (
  <div
    role="group"
    aria-label="Разрешение дисплея для расчёта резерва ОС"
    className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 p-0.5"
  >
    {(['1080p', '4k'] as const).map((res) => {
      const active = value === res;
      return (
        <button
          key={res}
          type="button"
          disabled={disabled}
          aria-pressed={active}
          aria-label={res === '1080p' ? 'Разрешение 1080p' : 'Разрешение 4K'}
          onClick={() => onChange(res)}
          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50 ${
            active
              ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
              : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
          }`}
        >
          {res === '1080p' ? '1080p' : '4K'}
        </button>
      );
    })}
  </div>
);

const ContextPresetToggle: React.FC<{
  value: number;
  disabled: boolean;
  onChange: (tokens: number) => void;
}> = ({ value, disabled, onChange }) => (
  <div
    role="group"
    aria-label="Целевой размер контекста в токенах"
    className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 p-0.5"
  >
    {CONTEXT_PRESETS.map((preset) => {
      const active = value === preset.tokens;
      return (
        <button
          key={preset.tokens}
          type="button"
          disabled={disabled}
          aria-pressed={active}
          aria-label={`Контекст ${preset.label} токенов`}
          onClick={() => onChange(preset.tokens)}
          className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50 ${
            active
              ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
              : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
          }`}
        >
          {preset.label}
        </button>
      );
    })}
  </div>
);

const VramProgressBar: React.FC<{ vramFit: GgufVramFitDto; segments: VramSegments }> = ({
  vramFit,
  segments,
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-[var(--muted-foreground)]">
        Доступно модели:{' '}
        <strong className="font-mono text-[var(--foreground)]">{vramFit.usableVramMb} МБ</strong>
      </span>
      <span className="font-mono text-[var(--foreground)]">
        {segments.usedWithSystemMb} / {vramFit.totalVramMb} МБ
      </span>
    </div>
    <div
      role="progressbar"
      tabIndex={0}
      aria-label="Распределение 8 ГБ видеопамяти AMD RX 580"
      aria-valuemin={0}
      aria-valuemax={vramFit.totalVramMb}
      aria-valuenow={Math.min(segments.usedWithSystemMb, vramFit.totalVramMb)}
      className="flex h-3.5 w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
    >
      <div
        data-testid="vram-segment-system"
        title={`Резерв ОС/Vulkan: ${vramFit.systemHeadroomMb} МБ`}
        className="h-full bg-[var(--muted-foreground)]/45 transition-all duration-150"
        style={{ width: `${segments.systemPct}%` }}
      />
      <div
        data-testid="vram-segment-weights"
        title={`Веса модели: ${vramFit.weightsVramMb} МБ`}
        className="h-full bg-[var(--primary)] transition-all duration-150"
        style={{ width: `${segments.weightsPct}%` }}
      />
      <div
        data-testid="vram-segment-kv"
        title={`KV-кэш: ${vramFit.kvCacheVramMb} МБ`}
        className="h-full bg-[var(--accent)] transition-all duration-150"
        style={{ width: `${segments.kvPct}%` }}
      />
      <div
        data-testid="vram-segment-free"
        title={`Свободный Headroom: ${segments.freeHeadroomMb} МБ`}
        className="h-full bg-[var(--muted)] transition-all duration-150"
        style={{ width: `${segments.freePct}%` }}
      />
    </div>
  </div>
);

const VramLegendAndMetrics: React.FC<{ vramFit: GgufVramFitDto; freeHeadroomMb: number }> = ({
  vramFit,
  freeHeadroomMb,
}) => (
  <>
    <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
      <div className="flex items-center gap-1.5 text-[var(--muted-foreground)]">
        <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-[var(--muted-foreground)]/45" />
        <span>ОС/Vulkan: {vramFit.systemHeadroomMb} МБ</span>
      </div>
      <div className="flex items-center gap-1.5 text-[var(--foreground)]">
        <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-[var(--primary)]" />
        <span>Веса: {vramFit.weightsVramMb} МБ</span>
      </div>
      <div className="flex items-center gap-1.5 text-[var(--foreground)]">
        <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-[var(--accent)]" />
        <span>KV-кэш: {vramFit.kvCacheVramMb} МБ</span>
      </div>
      <div className="flex items-center gap-1.5 text-[var(--muted-foreground)]">
        <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-[var(--border)] bg-[var(--muted)]" />
        <span>Свободно: {freeHeadroomMb} МБ</span>
      </div>
    </div>
    <div className="grid grid-cols-3 gap-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/30 p-2.5 text-center">
      <div>
        <p className="flex items-center justify-center gap-1 text-[10px] text-[var(--muted-foreground)]">
          <Layers className="h-3 w-3" aria-hidden="true" />
          Рекомендуемый -ngl
        </p>
        <p className="font-mono text-xs font-semibold text-[var(--foreground)]">
          {vramFit.recommendedNgl} слоёв
        </p>
      </div>
      <div>
        <p className="flex items-center justify-center gap-1 text-[10px] text-[var(--muted-foreground)]">
          <Cpu className="h-3 w-3" aria-hidden="true" />
          Потоки Xeon AVX2
        </p>
        <p className="font-mono text-xs font-semibold text-[var(--foreground)]">
          {vramFit.recommendedCpuThreads}
        </p>
      </div>
      <div>
        <p className="text-[10px] text-[var(--muted-foreground)]">Ожидаемая скорость</p>
        <p className="font-mono text-xs font-semibold text-[var(--primary)]">
          ~{vramFit.estimatedTokensSec.toFixed(1)} т/с
        </p>
      </div>
    </div>
  </>
);

export const VramFitGauge: React.FC<VramFitGaugeProps> = ({
  vramFit,
  displayResolution,
  targetContextTokens,
  isRecalculating,
  onChangeResolution,
  onChangeContextTokens,
}) => {
  const badge = FIT_BADGE_MAP[vramFit.fitCategory];
  const segments = computeVramSegments(vramFit);

  return (
    <section
      aria-label="Калькулятор совместимости видеопамяти RX 580"
      className="space-y-3.5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gauge className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
          <h4 className="text-xs font-semibold text-[var(--foreground)]">
            Бюджет VRAM: AMD RX 580 ({vramFit.totalVramMb} МБ)
          </h4>
        </div>
        <span
          title={badge.hint}
          className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-[11px] font-semibold ${badge.toneClass}`}
        >
          {badge.label}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted-foreground)]">
        <div className="flex items-center gap-2">
          <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Монитор:</span>
          <ResolutionToggle
            value={displayResolution}
            disabled={isRecalculating}
            onChange={onChangeResolution}
          />
        </div>
        <div className="flex items-center gap-2">
          <span>Контекст:</span>
          <ContextPresetToggle
            value={targetContextTokens}
            disabled={isRecalculating}
            onChange={onChangeContextTokens}
          />
        </div>
      </div>
      <VramProgressBar vramFit={vramFit} segments={segments} />
      <VramLegendAndMetrics vramFit={vramFit} freeHeadroomMb={segments.freeHeadroomMb} />
    </section>
  );
};
