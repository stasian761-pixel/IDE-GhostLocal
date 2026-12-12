import { RotateCcw } from 'lucide-react';
import type React from 'react';

export interface SettingRowProps {
  settingKey: string;
  label: string;
  description?: string;
  overriddenKeys: string[];
  canReset: boolean;
  onReset: (settingKey: string) => void;
  children: React.ReactNode;
}

export const SettingRow: React.FC<SettingRowProps> = ({
  settingKey,
  label,
  description,
  overriddenKeys,
  canReset,
  onReset,
  children,
}) => {
  const isOverridden = overriddenKeys.some(
    (key) => key === settingKey || key.startsWith(`${settingKey}.`),
  );

  return (
    <div
      data-setting-key={settingKey}
      className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/70 p-3.5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-[var(--foreground)]">{label}</span>
          {isOverridden && (
            <span className="rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
              В проекте
            </span>
          )}
          {isOverridden && canReset && (
            <button
              type="button"
              onClick={() => onReset(settingKey)}
              aria-label={`Сбросить параметр ${label}`}
              className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--muted)] px-1.5 py-0.5 text-[10px] text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Сбросить</span>
            </button>
          )}
        </div>
        {description && <p className="text-xs text-[var(--muted-foreground)]">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
};
