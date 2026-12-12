import { ShieldCheck } from 'lucide-react';
import type React from 'react';
import type { HashProgressPayload } from '../../core/ipc/downloadTypes';

export interface Sha256VerificationBannerProps {
  expectedSha256: string;
  actualSha256: string | null;
  progress: HashProgressPayload | null;
}

export const Sha256VerificationBanner: React.FC<Sha256VerificationBannerProps> = ({
  expectedSha256,
  actualSha256,
  progress,
}) => {
  const percent = progress ? Math.max(0, Math.min(100, Math.round(progress.percent))) : 0;
  const speedText = progress ? `${progress.speedMbS.toFixed(1)} МБ/с` : 'подготовка...';
  const summaryText = progress
    ? `Верификация SHA-256 (AVX2): ${speedText}, ${percent}%...`
    : 'Верификация SHA-256 (AVX2): подготовка...';

  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 p-3 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium text-[var(--accent)]">
          <ShieldCheck className="h-4 w-4 shrink-0 animate-pulse" aria-hidden="true" />
          <span>{summaryText}</span>
        </div>
        <span className="font-mono text-[11px] text-[var(--foreground)]">{percent}%</span>
      </div>

      <div
        role="progressbar"
        tabIndex={0}
        aria-label="Прогресс потоковой верификации SHA-256"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
          style={{ width: `${percent}%` }}
        />
      </div>

      <dl className="space-y-1 font-mono text-[10px] text-[var(--muted-foreground)]">
        <div className="flex items-start justify-between gap-2">
          <dt className="shrink-0">Ожидаемый SHA-256:</dt>
          <dd className="break-all text-right text-[var(--foreground)]">{expectedSha256 || '—'}</dd>
        </div>
        {actualSha256 && (
          <div className="flex items-start justify-between gap-2">
            <dt className="shrink-0">Фактический SHA-256:</dt>
            <dd className="break-all text-right text-[var(--foreground)]">{actualSha256}</dd>
          </div>
        )}
      </dl>
    </div>
  );
};
