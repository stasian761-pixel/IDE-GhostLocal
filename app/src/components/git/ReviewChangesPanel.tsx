import { CheckCheck, FolderCheck, GitCommitHorizontal } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GitStatusEntry } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { GitInitWorkspaceView } from './GitInitWorkspaceView';
import { GitStagingPanel } from './GitStagingPanel';
import { type LoadedFileDiff, ReviewDiffCard } from './ReviewDiffCard';
import { ReviewFileSidebar, getReviewEntryKey } from './ReviewFileSidebar';
import { computeUnifiedDiff, loadFileDiffSides } from './unifiedDiff';

type ReviewMode = 'review' | 'git';

function computeTotalStats(
  entries: GitStatusEntry[],
  diffMap: Record<string, LoadedFileDiff>,
): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const entry of entries) {
    const loaded = diffMap[getReviewEntryKey(entry)];
    additions += loaded?.diff ? loaded.diff.additions : entry.linesAdded || 0;
    deletions += loaded?.diff ? loaded.diff.deletions : entry.linesDeleted || 0;
  }
  return { additions, deletions };
}

function useReviewDiffLoader(
  isRepo: boolean,
  entries: GitStatusEntry[],
  projectPath: string | null,
): Record<string, LoadedFileDiff> {
  const [diffMap, setDiffMap] = useState<Record<string, LoadedFileDiff>>({});
  const setReviewDiffStats = useGitStore((s) => s.setReviewDiffStats);

  useEffect(() => {
    if (!isRepo || entries.length === 0) {
      setDiffMap({});
      setReviewDiffStats({ additions: 0, deletions: 0 });
      return;
    }

    let cancelled = false;
    const loadingState: Record<string, LoadedFileDiff> = {};
    for (const entry of entries) {
      loadingState[getReviewEntryKey(entry)] = { status: 'loading', diff: null, error: null };
    }
    setDiffMap(loadingState);

    const loadAll = async () => {
      const results = await Promise.all(
        entries.map(async (entry) => {
          const key = getReviewEntryKey(entry);
          const sides = await loadFileDiffSides({
            relativePath: entry.path,
            projectPath,
            status: entry.status,
            isStaged: entry.isStaged,
          });
          if (sides.error) {
            return [key, { status: 'error', diff: null, error: sides.error }] as const;
          }
          const diff = computeUnifiedDiff(sides.originalContent, sides.modifiedContent);
          return [key, { status: 'ready', diff, error: null }] as const;
        }),
      );
      if (cancelled) return;
      const nextMap: Record<string, LoadedFileDiff> = Object.fromEntries(results);
      setDiffMap(nextMap);
      setReviewDiffStats(computeTotalStats(entries, nextMap));
    };

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [isRepo, entries, projectPath, setReviewDiffStats]);

  return diffMap;
}

const ReviewHeaderBar: React.FC<{
  mode: ReviewMode;
  totalAdditions: number;
  totalDeletions: number;
  pendingCount: number;
  isBusy: boolean;
  onModeChange: (mode: ReviewMode) => void;
  onAcceptAll: () => void;
}> = ({
  mode,
  totalAdditions,
  totalDeletions,
  pendingCount,
  isBusy,
  onModeChange,
  onAcceptAll,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--card)] px-3 py-2">
    <div className="flex items-center gap-2">
      <div
        role="tablist"
        aria-label="Режим панели ревью и Git"
        className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--background)] p-0.5 text-[11px]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'review'}
          onClick={() => onModeChange('review')}
          className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
            mode === 'review'
              ? 'bg-[var(--muted)] text-[var(--foreground)]'
              : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
          }`}
        >
          Ревью
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'git'}
          onClick={() => onModeChange('git')}
          className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
            mode === 'git'
              ? 'bg-[var(--muted)] text-[var(--foreground)]'
              : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
          }`}
        >
          Git / Коммит
        </button>
      </div>

      <span
        data-testid="review-summary-badge"
        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[11px] text-[var(--muted-foreground)]"
      >
        <span>Изменения</span>
        <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
          +{totalAdditions}
        </span>
        <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
          -{totalDeletions}
        </span>
      </span>
    </div>

    <div className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={pendingCount === 0 || isBusy}
        onClick={onAcceptAll}
        aria-label="Принять все непринятые изменения"
        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-emerald-50 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      >
        <CheckCheck className="h-3.5 w-3.5" />
        <span>Принять все</span>
      </button>
      <button
        type="button"
        onClick={() => onModeChange('git')}
        aria-label="Перейти к коммиту"
        className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--muted)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      >
        <GitCommitHorizontal className="h-3.5 w-3.5" />
        <span>Коммит</span>
      </button>
    </div>
  </div>
);

export const ReviewChangesPanel: React.FC = () => {
  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const activeProjectPath = useAppStore((state) => state.activeProjectPath);
  const effectiveProjectPath = projectPath || activeProjectPath;

  const isRepo = useGitStore((s) => s.isRepo);
  const stagedFiles = useGitStore((s) => s.stagedFiles);
  const unstagedFiles = useGitStore((s) => s.unstagedFiles);
  const untrackedFiles = useGitStore((s) => s.untrackedFiles);
  const isLoading = useGitStore((s) => s.isLoading);
  const loadRepoStatus = useGitStore((s) => s.loadRepoStatus);
  const stagePaths = useGitStore((s) => s.stagePaths);
  const unstagePaths = useGitStore((s) => s.unstagePaths);
  const safeDiscardPath = useGitStore((s) => s.safeDiscardPath);

  const [mode, setMode] = useState<ReviewMode>('review');
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    void loadRepoStatus(effectiveProjectPath);
  }, [effectiveProjectPath, loadRepoStatus]);

  const pendingFiles = useMemo(
    () => [...unstagedFiles, ...untrackedFiles],
    [unstagedFiles, untrackedFiles],
  );
  const allFiles = useMemo(() => [...pendingFiles, ...stagedFiles], [pendingFiles, stagedFiles]);
  const diffMap = useReviewDiffLoader(isRepo, allFiles, effectiveProjectPath);
  const totals = useMemo(() => computeTotalStats(allFiles, diffMap), [allFiles, diffMap]);

  const handleAcceptAll = useCallback(() => {
    const paths = pendingFiles.map((f) => f.path);
    if (paths.length > 0) {
      void stagePaths(paths, effectiveProjectPath);
    }
  }, [pendingFiles, stagePaths, effectiveProjectPath]);

  const handleSelectSidebarFile = useCallback((entryKey: string) => {
    setSelectedKey(entryKey);
    setCollapsedMap((prev) => ({ ...prev, [entryKey]: false }));
    const el = cardRefs.current[entryKey];
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const toggleCollapse = useCallback((entryKey: string) => {
    setCollapsedMap((prev) => ({ ...prev, [entryKey]: !prev[entryKey] }));
  }, []);

  return (
    <div className="flex h-full flex-col bg-[var(--background)] text-[var(--foreground)] text-xs">
      <ReviewHeaderBar
        mode={mode}
        totalAdditions={totals.additions}
        totalDeletions={totals.deletions}
        pendingCount={pendingFiles.length}
        isBusy={isLoading}
        onModeChange={setMode}
        onAcceptAll={handleAcceptAll}
      />

      {mode === 'git' ? (
        <div className="flex-1 min-h-0 overflow-hidden">
          <GitStagingPanel />
        </div>
      ) : !isRepo ? (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <GitInitWorkspaceView effectiveProjectPath={effectiveProjectPath} />
        </div>
      ) : allFiles.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-[var(--muted-foreground)]">
          <FolderCheck className="h-9 w-9 opacity-50" />
          <p className="text-xs font-medium text-[var(--foreground)]">
            Нет непринятых изменений в проекте
          </p>
          <p className="text-[11px]">Рабочая директория чиста — все изменения уже зафиксированы.</p>
        </div>
      ) : (
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 min-w-0 overflow-y-auto p-3 space-y-3">
            {allFiles.map((entry) => {
              const key = getReviewEntryKey(entry);
              return (
                <ReviewDiffCard
                  key={key}
                  entry={entry}
                  diffState={diffMap[key]}
                  isCollapsed={Boolean(collapsedMap[key])}
                  isSelected={selectedKey === key}
                  isBusy={isLoading}
                  cardRef={(el) => {
                    cardRefs.current[key] = el;
                  }}
                  onToggleCollapse={() => toggleCollapse(key)}
                  onAccept={() => void stagePaths([entry.path], effectiveProjectPath)}
                  onDiscard={() => void safeDiscardPath(entry.path, effectiveProjectPath)}
                  onUnstage={() => void unstagePaths([entry.path], effectiveProjectPath)}
                />
              );
            })}
          </div>

          <ReviewFileSidebar
            stagedFiles={stagedFiles}
            pendingFiles={pendingFiles}
            selectedKey={selectedKey}
            onSelectFile={handleSelectSidebarFile}
          />
        </div>
      )}
    </div>
  );
};
