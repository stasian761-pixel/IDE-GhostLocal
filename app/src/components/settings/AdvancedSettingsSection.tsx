import type { SettingsScope } from '@/core/ipc/settingsTypes';
import { Braces, RefreshCw } from 'lucide-react';
import type React from 'react';

interface AdvancedSettingsSectionProps {
  scope: SettingsScope;
  workspacePath: string | null;
  overriddenCount: number;
  onOpenJson: () => void;
  onReload: () => void;
}

export const AdvancedSettingsSection: React.FC<AdvancedSettingsSectionProps> = ({
  scope,
  workspacePath,
  overriddenCount,
  onOpenJson,
  onReload,
}) => (
  <div className="space-y-4">
    <div className="rounded-xl border border-[var(--border)] bg-[var(--card)]/70 p-4 space-y-3">
      <h4 className="text-sm font-semibold text-[var(--foreground)]">
        Управление конфигурацией и JSON-режим
      </h4>
      <p className="text-xs text-[var(--muted-foreground)]">
        Активная область редактирования:{' '}
        <span className="font-semibold text-[var(--foreground)]">
          {scope === 'workspace' ? 'Рабочая область (Project)' : 'Пользователь (Global)'}
        </span>
        . Переопределений в проекте: <span className="font-mono">{overriddenCount}</span>.
      </p>
      {workspacePath && (
        <p className="font-mono text-[11px] text-[var(--muted-foreground)] break-all">
          Проект: {workspacePath}
        </p>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          onClick={onOpenJson}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <Braces className="h-3.5 w-3.5" />
          <span>Открыть JSON редактор</span>
        </button>
        <button
          type="button"
          onClick={onReload}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--secondary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Перезагрузить с диска</span>
        </button>
      </div>
    </div>
  </div>
);
