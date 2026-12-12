import type { KeybindingConflict, KeybindingEntry } from '@/core/ipc/settingsTypes';
import { AlertTriangle, Keyboard } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { matchesSearchQuery } from './settingsCatalog';

interface KeybindingsSectionProps {
  keybindings: KeybindingEntry[];
  conflicts: KeybindingConflict[];
  searchQuery: string;
  onSaveKeybinding: (entry: KeybindingEntry) => Promise<void>;
}

const RESERVED_SYSTEM_COMBOS = new Set([
  'Alt+F4',
  'Ctrl+Alt+Delete',
  'Ctrl+W',
  'Meta+L',
  'Ctrl+Shift+Escape',
]);

function formatKeyEvent(e: React.KeyboardEvent): string | null {
  const ignoredKeys = new Set(['Control', 'Shift', 'Alt', 'Meta']);
  if (ignoredKeys.has(e.key)) return null;

  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');

  const keyLabel = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  parts.push(keyLabel);
  return parts.join('+');
}

function getEntryCaptureKey(commandId: string, when: string | null): string {
  return `${commandId}::${when ?? 'global'}`;
}

interface ConflictsBannerProps {
  conflicts: KeybindingConflict[];
  onReassignCommand: (captureKey: string) => void;
}

const ConflictsBanner: React.FC<ConflictsBannerProps> = ({ conflicts, onReassignCommand }) => {
  if (conflicts.length === 0) return null;

  return (
    <div
      role="alert"
      className="space-y-2 rounded-xl border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 p-3.5 text-xs"
    >
      <div className="flex items-center gap-2 font-semibold text-[var(--destructive)]">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>Обнаружены конфликты горячих клавиш ({conflicts.length})</span>
      </div>
      <div className="space-y-1.5">
        {conflicts.map((conflict) => (
          <div
            key={`${conflict.key}-${conflict.commands.join(',')}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--background)]/70 px-2.5 py-1.5"
          >
            <span className="text-[var(--foreground)]">
              <kbd className="rounded border border-[var(--border)] bg-[var(--muted)] px-1.5 py-0.5 font-mono text-[11px]">
                {conflict.key}
              </kbd>{' '}
              — {conflict.commands.join(', ')}
            </span>
            {conflict.commands[0] && (
              <button
                type="button"
                onClick={() =>
                  onReassignCommand(
                    getEntryCaptureKey(conflict.commands[0], conflict.whenContexts[0] ?? null),
                  )
                }
                className="rounded border border-[var(--primary)]/50 bg-[var(--primary)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--primary)] hover:bg-[var(--primary)]/25 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                Переназначить
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export const KeybindingsSection: React.FC<KeybindingsSectionProps> = ({
  keybindings,
  conflicts,
  searchQuery,
  onSaveKeybinding,
}) => {
  const [localFilter, setLocalFilter] = useState('');
  const [capturingId, setCapturingId] = useState<string | null>(null);
  const [systemWarning, setSystemWarning] = useState<string | null>(null);

  const effectiveQuery = `${searchQuery} ${localFilter}`.trim();
  const filtered = keybindings.filter((kb) =>
    matchesSearchQuery(effectiveQuery, kb.commandId, kb.key, kb.when ?? 'global'),
  );

  const handleKeyCapture = async (e: React.KeyboardEvent, entry: KeybindingEntry) => {
    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopPropagation();

    if (e.key === 'Escape') {
      setCapturingId(null);
      setSystemWarning(null);
      return;
    }

    const combo = formatKeyEvent(e);
    if (!combo) return;

    if (RESERVED_SYSTEM_COMBOS.has(combo)) {
      setSystemWarning(`Комбинация ${combo} зарезервирована системой Windows/ОС`);
      return;
    }

    setSystemWarning(null);
    setCapturingId(null);
    await onSaveKeybinding({ ...entry, key: combo, isUserDefined: true });
  };

  return (
    <div className="space-y-4">
      <ConflictsBanner conflicts={conflicts} onReassignCommand={setCapturingId} />

      {systemWarning && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-xs text-[var(--destructive)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{systemWarning}</span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <Keyboard className="h-4 w-4 text-[var(--muted-foreground)]" />
        <input
          type="text"
          value={localFilter}
          onChange={(e) => setLocalFilter(e.target.value)}
          placeholder="Фильтр по команде, клавише или when-контексту..."
          aria-label="Поиск горячих клавиш"
          className="w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-3 py-1.5 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border)] bg-[var(--muted)]/60 text-[var(--muted-foreground)]">
            <tr>
              <th className="px-3 py-2 font-medium">Команда</th>
              <th className="px-3 py-2 font-medium">Комбинация</th>
              <th className="px-3 py-2 font-medium">Контекст (when)</th>
              <th className="px-3 py-2 text-right font-medium">Действие</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] bg-[var(--card)]/60">
            {filtered.map((entry) => {
              const entryKey = getEntryCaptureKey(entry.commandId, entry.when);
              const isCapturing = capturingId === entryKey;
              return (
                <tr key={entryKey}>
                  <td className="px-3 py-2 font-mono text-[var(--foreground)]">
                    {entry.commandId}
                  </td>
                  <td className="px-3 py-2">
                    {isCapturing ? (
                      <input
                        ref={(el) => el?.focus()}
                        type="text"
                        readOnly
                        value="Нажмите комбинацию..."
                        aria-label={`Запись комбинации для ${entry.commandId}`}
                        onKeyDown={(e) => void handleKeyCapture(e, entry)}
                        onBlur={() => setCapturingId(null)}
                        className="w-44 rounded border border-[var(--primary)] bg-[var(--background)] px-2 py-1 font-mono text-[11px] text-[var(--primary)]"
                      />
                    ) : (
                      <kbd className="rounded border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 font-mono text-[11px] text-[var(--foreground)]">
                        {entry.key}
                      </kbd>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <span className="rounded bg-[var(--muted)] px-2 py-0.5 font-mono text-[10px] text-[var(--accent)]">
                      {entry.when ?? 'global'}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setCapturingId(isCapturing ? null : entryKey)}
                      className="rounded border border-[var(--border)] bg-[var(--muted)] px-2 py-1 text-[11px] text-[var(--foreground)] hover:border-[var(--primary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                    >
                      {isCapturing ? 'Отмена' : 'Изменить'}
                    </button>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-[var(--muted-foreground)]">
                  Горячие клавиши по запросу не найдены
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
