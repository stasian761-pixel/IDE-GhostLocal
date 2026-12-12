import type React from 'react';
import type { GitFileStatus, GitStatusEntry } from '../../core/ipc/types';

export interface ReviewFileSidebarProps {
  stagedFiles: GitStatusEntry[];
  pendingFiles: GitStatusEntry[];
  selectedKey: string | null;
  onSelectFile: (entryKey: string) => void;
}

export function getReviewEntryKey(entry: GitStatusEntry): string {
  return `${entry.isStaged ? 'staged' : 'pending'}:${entry.path}`;
}

function getStatusBadge(status: GitFileStatus): { letter: string; className: string } {
  switch (status) {
    case 'modified':
      return { letter: 'M', className: 'text-amber-600 dark:text-amber-400' };
    case 'untracked':
      return { letter: 'U', className: 'text-emerald-600 dark:text-emerald-400' };
    case 'added':
      return { letter: 'A', className: 'text-emerald-600 dark:text-emerald-400' };
    case 'deleted':
      return { letter: 'D', className: 'text-rose-600 dark:text-rose-400' };
    case 'renamed':
      return { letter: 'R', className: 'text-sky-600 dark:text-sky-400' };
    case 'conflicted':
      return { letter: '!', className: 'text-rose-600 dark:text-rose-400' };
  }
}

function getBaseName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  return normalized.split('/').pop() || filePath;
}

const SidebarSection: React.FC<{
  title: string;
  entries: GitStatusEntry[];
  selectedKey: string | null;
  onSelectFile: (entryKey: string) => void;
}> = ({ title, entries, selectedKey, onSelectFile }) => (
  <section className="space-y-1">
    <div className="flex items-center justify-between px-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
      <span className="truncate">{title}</span>
      <span className="font-mono">{entries.length}</span>
    </div>
    {entries.length === 0 ? (
      <div className="px-1.5 text-[11px] text-[var(--muted-foreground)]/70">Пусто</div>
    ) : (
      <div className="space-y-0.5">
        {entries.map((entry) => {
          const key = getReviewEntryKey(entry);
          const badge = getStatusBadge(entry.status);
          const isSelected = selectedKey === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectFile(key)}
              title={entry.path}
              aria-label={`Перейти к файлу ${entry.path}`}
              aria-current={isSelected ? 'true' : undefined}
              className={`flex w-full items-center justify-between gap-1.5 rounded-md px-1.5 py-1 text-left text-[11px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                isSelected
                  ? 'bg-[var(--muted)] font-medium text-[var(--foreground)]'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)]'
              }`}
            >
              <span className="truncate">{getBaseName(entry.path)}</span>
              <span className={`shrink-0 font-mono text-[10px] font-bold ${badge.className}`}>
                {badge.letter}
              </span>
            </button>
          );
        })}
      </div>
    )}
  </section>
);

export const ReviewFileSidebar: React.FC<ReviewFileSidebarProps> = ({
  stagedFiles,
  pendingFiles,
  selectedKey,
  onSelectFile,
}) => (
  <aside
    aria-label="Список изменённых файлов"
    className="hidden sm:flex w-44 shrink-0 flex-col gap-3 overflow-y-auto border-l border-[var(--border)] bg-[var(--card)]/50 p-2"
  >
    <SidebarSection
      title="Принятые (Staged)"
      entries={stagedFiles}
      selectedKey={selectedKey}
      onSelectFile={onSelectFile}
    />
    <SidebarSection
      title="Изменения"
      entries={pendingFiles}
      selectedKey={selectedKey}
      onSelectFile={onSelectFile}
    />
  </aside>
);
