import type { SettingsScope } from '@/core/ipc/settingsTypes';
import { Braces, CheckCircle2, Folder, Search, Settings, User, X } from 'lucide-react';
import type React from 'react';

interface SettingsModalHeaderProps {
  scope: SettingsScope;
  hasWorkspace: boolean;
  searchQuery: string;
  rawJsonMode: boolean;
  saveSuccess: boolean;
  onScopeChange: (scope: SettingsScope) => void;
  onSearchChange: (query: string) => void;
  onToggleJsonMode: () => void;
  onClose: () => void;
}

export const SettingsModalHeader: React.FC<SettingsModalHeaderProps> = ({
  scope,
  hasWorkspace,
  searchQuery,
  rawJsonMode,
  saveSuccess,
  onScopeChange,
  onSearchChange,
  onToggleJsonMode,
  onClose,
}) => (
  <header className="flex flex-col gap-3 border-b border-[var(--border)] bg-[var(--card)] px-5 py-3.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2.5">
        <Settings className="h-5 w-5 text-[var(--primary)]" />
        <h2
          id="settings-modal-title"
          className="text-base font-bold text-[var(--foreground)] font-[var(--font-display)]"
        >
          Настройки LocalGhost IDE
        </h2>
        {saveSuccess && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--primary)]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Сохранено</span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleJsonMode}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          {rawJsonMode ? <Settings className="h-3.5 w-3.5" /> : <Braces className="h-3.5 w-3.5" />}
          <span>{rawJsonMode ? 'Форма' : 'Открыть JSON'}</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть настройки"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>

    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div
        role="tablist"
        aria-label="Область действия настроек"
        className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--background)] p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={scope === 'user'}
          onClick={() => onScopeChange('user')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
            scope === 'user'
              ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
              : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
          }`}
        >
          <User className="h-3.5 w-3.5" />
          <span>Пользователь (Global)</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={scope === 'workspace'}
          disabled={!hasWorkspace}
          title={
            hasWorkspace ? 'Настройки открытого проекта' : 'Откройте проект для переопределения'
          }
          onClick={() => onScopeChange('workspace')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
            scope === 'workspace'
              ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
              : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
          }`}
        >
          <Folder className="h-3.5 w-3.5" />
          <span>Рабочая область (Project)</span>
        </button>
      </div>

      {!rawJsonMode && (
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Поиск по настройкам..."
            aria-label="Поиск по настройкам"
            className="w-full rounded-lg border border-[var(--input)] bg-[var(--background)] py-1.5 pr-7 pl-8 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Очистить поиск"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  </header>
);
