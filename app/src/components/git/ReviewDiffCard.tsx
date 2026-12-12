import { Check, ChevronDown, ChevronRight, RotateCcw, Undo2 } from 'lucide-react';
import type React from 'react';
import type { GitStatusEntry } from '../../core/ipc/types';
import type { DiffHunk, DiffLine, UnifiedDiffResult } from './unifiedDiff';

export interface LoadedFileDiff {
  status: 'loading' | 'ready' | 'error';
  diff: UnifiedDiffResult | null;
  error: string | null;
}

export interface ReviewDiffCardProps {
  entry: GitStatusEntry;
  diffState?: LoadedFileDiff;
  isCollapsed: boolean;
  isSelected: boolean;
  isBusy: boolean;
  cardRef?: (el: HTMLElement | null) => void;
  onToggleCollapse: () => void;
  onAccept: () => void;
  onDiscard: () => void;
  onUnstage: () => void;
}

function splitDisplayPath(filePath: string): { fileName: string; dirPath: string } {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  if (idx === -1) return { fileName: normalized, dirPath: '' };
  return { fileName: normalized.slice(idx + 1), dirPath: normalized.slice(0, idx) };
}

function getLineClasses(type: DiffLine['type']): string {
  if (type === 'removed') {
    return 'bg-rose-500/15 text-rose-700 dark:text-rose-300';
  }
  if (type === 'added') {
    return 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300';
  }
  return 'text-[var(--foreground)]/80';
}

function getLinePrefix(type: DiffLine['type']): string {
  if (type === 'removed') return '-';
  if (type === 'added') return '+';
  return ' ';
}

const DiffHunkBlock: React.FC<{ hunk: DiffHunk; hunkIdx: number }> = ({ hunk, hunkIdx }) => (
  <div>
    {hunk.collapsedBefore > 0 && (
      <div className="flex items-center justify-center border-y border-[var(--border)]/60 bg-[var(--muted)]/50 px-3 py-0.5 text-[10px] font-sans text-[var(--muted-foreground)]">
        +{hunk.collapsedBefore} скрытых строк
      </div>
    )}
    {hunk.lines.map((line, lineIdx) => (
      <div
        key={`${hunkIdx}-${lineIdx}-${line.oldLine ?? 'n'}-${line.newLine ?? 'n'}`}
        data-diff-line-type={line.type}
        className={`flex items-start px-2 whitespace-pre-wrap break-all ${getLineClasses(line.type)}`}
      >
        <span className="w-8 shrink-0 select-none pr-2 text-right opacity-55">
          {line.oldLine ?? ''}
        </span>
        <span className="w-8 shrink-0 select-none pr-2 text-right opacity-55">
          {line.newLine ?? ''}
        </span>
        <span className="w-4 shrink-0 select-none font-bold">{getLinePrefix(line.type)}</span>
        <span className="min-w-0 flex-1">{line.content || ' '}</span>
      </div>
    ))}
  </div>
);

const DiffCardActions: React.FC<{
  entry: GitStatusEntry;
  isBusy: boolean;
  onAccept: () => void;
  onDiscard: () => void;
  onUnstage: () => void;
}> = ({ entry, isBusy, onAccept, onDiscard, onUnstage }) => {
  if (entry.isStaged) {
    return (
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          Принято ✓
        </span>
        <button
          type="button"
          disabled={isBusy}
          onClick={onUnstage}
          aria-label={`Вернуть ${entry.path} в ревью`}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] disabled:opacity-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <Undo2 className="h-3 w-3" />
          <span>Вернуть в ревью</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        disabled={isBusy}
        onClick={onDiscard}
        aria-label={`Отклонить изменения в ${entry.path}`}
        className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      >
        <RotateCcw className="h-3 w-3" />
        <span>Отклонить</span>
      </button>
      <button
        type="button"
        disabled={isBusy}
        onClick={onAccept}
        aria-label={`Принять изменения в ${entry.path}`}
        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-emerald-50 hover:bg-emerald-500 disabled:opacity-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      >
        <Check className="h-3 w-3" />
        <span>Принять изменения</span>
      </button>
    </div>
  );
};

export const ReviewDiffCard: React.FC<ReviewDiffCardProps> = ({
  entry,
  diffState,
  isCollapsed,
  isSelected,
  isBusy,
  cardRef,
  onToggleCollapse,
  onAccept,
  onDiscard,
  onUnstage,
}) => {
  const { fileName, dirPath } = splitDisplayPath(entry.path);
  const additions = diffState?.diff?.additions ?? entry.linesAdded ?? 0;
  const deletions = diffState?.diff?.deletions ?? entry.linesDeleted ?? 0;

  return (
    <article
      ref={cardRef}
      data-testid={`review-card-${entry.path}`}
      className={`overflow-hidden rounded-lg border bg-[var(--card)] transition-colors ${
        isSelected
          ? 'border-[var(--primary)] ring-1 ring-[var(--primary)]/40'
          : 'border-[var(--border)]'
      }`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--muted)]/40 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={
              isCollapsed ? `Развернуть дифф ${entry.path}` : `Свернуть дифф ${entry.path}`
            }
            aria-expanded={!isCollapsed}
            className="rounded p-0.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            {isCollapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          <span
            className="truncate text-xs font-semibold text-[var(--foreground)]"
            title={entry.path}
          >
            {fileName}
          </span>
          {dirPath && (
            <span className="truncate text-[11px] text-[var(--muted-foreground)]">{dirPath}</span>
          )}
          <span className="ml-1 flex items-center gap-1 font-mono text-[11px] shrink-0">
            <span className="text-emerald-600 dark:text-emerald-400">+{additions}</span>
            <span className="text-rose-600 dark:text-rose-400">-{deletions}</span>
          </span>
        </div>

        <DiffCardActions
          entry={entry}
          isBusy={isBusy}
          onAccept={onAccept}
          onDiscard={onDiscard}
          onUnstage={onUnstage}
        />
      </header>

      {!isCollapsed && (
        <div className="overflow-x-auto bg-[var(--background)] font-mono text-[11px] leading-5">
          {diffState?.status === 'loading' && (
            <div className="px-3 py-2 font-sans text-[11px] text-[var(--muted-foreground)]">
              Загрузка диффа…
            </div>
          )}
          {diffState?.status === 'error' && (
            <div className="px-3 py-2 font-sans text-[11px] text-rose-600 dark:text-rose-400">
              {diffState.error || 'Не удалось загрузить изменения файла'}
            </div>
          )}
          {diffState?.status === 'ready' && diffState.diff && diffState.diff.hunks.length === 0 && (
            <div className="px-3 py-2 font-sans text-[11px] text-[var(--muted-foreground)]">
              Без текстовых изменений
            </div>
          )}
          {diffState?.status === 'ready' &&
            diffState.diff?.hunks.map((hunk, idx) => (
              <DiffHunkBlock key={`${entry.path}-hunk-${idx}`} hunk={hunk} hunkIdx={idx} />
            ))}
        </div>
      )}
    </article>
  );
};
