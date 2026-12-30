import {
  Bug,
  ChevronRight,
  FileCode2,
  GitPullRequest,
  History,
  PanelRightClose,
  Puzzle,
  RotateCcw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type React from 'react';
import { useChatStore } from '../../stores/chatStore';
import { useDownloadStore } from '../../stores/downloadStore';
import { useGitStore } from '../../stores/gitStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { usePluginStore } from '../../stores/pluginStore';
import { useTerminalStore } from '../../stores/terminalStore';
import { useTimelineStore } from '../../stores/timelineStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

export type AuxDrawerTab = 'files' | 'review' | 'debugger' | null;

export interface AgenticAuxPaneProps {
  activeDrawer: AuxDrawerTab;
  onSelectDrawer: (tab: AuxDrawerTab) => void;
  onTriggerSafeUndo: () => void;
  onCollapse?: () => void;
}

export const AgenticAuxPane: React.FC<AgenticAuxPaneProps> = ({
  activeDrawer,
  onSelectDrawer,
  onTriggerSafeUndo,
  onCollapse,
}) => {
  const gitDirtyCount = useGitStore((state) => state.dirtyCount);
  const reviewDiffStats = useGitStore((state) => state.reviewDiffStats);
  const hasLineDiffStats = reviewDiffStats.additions > 0 || reviewDiffStats.deletions > 0;
  const openTabsCount = useWorkspaceStore((state) => state.openTabs.length);
  const isTerminalOpen = useTerminalStore((state) => state.isOpen);
  const toggleTerminal = useTerminalStore((state) => state.toggleTerminal);
  const pipelineStatus = useChatStore((state) => state.pipelineStatus);
  const activeDownloads = useDownloadStore(
    (state) =>
      Object.values(state.tasks).filter(
        (t) => t.status === 'downloading' || t.status === 'verifyingHash',
      ).length,
  );

  const toggleTab = (tab: Exclude<AuxDrawerTab, null>) => {
    onSelectDrawer(activeDrawer === tab ? null : tab);
  };

  const isAgentWorking = pipelineStatus !== 'idle' && pipelineStatus !== 'aborted';

  return (
    <aside
      aria-label="Обзор рабочего пространства (Auxiliary Pane)"
      className="pointer-events-auto w-48 shrink-0 rounded-xl border border-[var(--border)] bg-[var(--card)]/92 p-1.5 shadow-lg backdrop-blur-md text-xs select-none"
    >
      <div className="flex items-center justify-between px-2 py-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]/80">
          Обзор
        </span>
        {onCollapse && (
          <button
            type="button"
            onClick={onCollapse}
            aria-label="Свернуть панель Обзор"
            title="Свернуть панель Обзор"
            data-testid="collapse-aux-overview-btn"
            className="rounded p-0.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] transition-colors cursor-pointer"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="space-y-0.5">
        <button
          type="button"
          onClick={() => toggleTab('review')}
          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
            activeDrawer === 'review'
              ? 'bg-[var(--muted)] text-[var(--foreground)] font-medium'
              : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)]'
          }`}
        >
          <span className="flex items-center gap-2">
            <GitPullRequest className="h-3.5 w-3.5 shrink-0" />
            <span>Ревью / Git</span>
          </span>
          {hasLineDiffStats ? (
            <span
              data-testid="aux-review-diff-stats"
              className="flex items-center gap-1 font-mono text-[10px]"
            >
              <span className="text-emerald-600 dark:text-emerald-400">
                +{reviewDiffStats.additions}
              </span>
              <span className="text-rose-600 dark:text-rose-400">-{reviewDiffStats.deletions}</span>
            </span>
          ) : (
            gitDirtyCount > 0 && (
              <span className="rounded-full bg-[var(--primary)]/20 px-1.5 py-0 text-[10px] font-mono text-[var(--primary)]">
                {gitDirtyCount}
              </span>
            )
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleTab('files')}
          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 transition-colors cursor-pointer ${
            activeDrawer === 'files'
              ? 'bg-[var(--muted)] text-[var(--foreground)] font-medium'
              : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)]'
          }`}
        >
          <span className="flex items-center gap-2">
            <FileCode2 className="h-3.5 w-3.5 shrink-0" />
            <span>Файлы</span>
          </span>
          {openTabsCount > 0 && (
            <span className="rounded-full bg-[var(--muted)] px-1.5 py-0 text-[10px] font-mono text-[var(--muted-foreground)]">
              {openTabsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={toggleTerminal}
          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 transition-colors cursor-pointer ${
            isTerminalOpen
              ? 'bg-[var(--muted)] text-[var(--foreground)] font-medium'
              : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 shrink-0" />
            <span>Терминал</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleTab('debugger')}
          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 transition-colors cursor-pointer ${
            activeDrawer === 'debugger'
              ? 'bg-[var(--muted)] text-[var(--foreground)] font-medium'
              : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Bug className="h-3.5 w-3.5 shrink-0" />
            <span>Отладчик</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => void usePluginStore.getState().openPluginManager()}
          className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Puzzle className="h-3.5 w-3.5 shrink-0" />
            <span>Плагины</span>
          </span>
          <ChevronRight className="h-3 w-3 opacity-60" />
        </button>
      </div>

      {/* Subagents & Background Tasks status footer (Screenshot 2 style) */}
      <div className="mt-1.5 border-t border-[var(--border)]/70 pt-1.5 space-y-0.5">
        <button
          type="button"
          onClick={() => useTimelineStore.getState().setHistoryModalOpen(true)}
          className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-1.5">
            <History className="h-3 w-3 shrink-0" />
            <span>Чекпоинты</span>
          </span>
        </button>

        <button
          type="button"
          onClick={onTriggerSafeUndo}
          className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-[11px] text-amber-500 hover:bg-[var(--muted)]/60 transition-colors cursor-pointer"
          title="Мгновенный откат Safe Undo (Ctrl+Alt+Z)"
        >
          <span className="flex items-center gap-1.5">
            <RotateCcw className="h-3 w-3 shrink-0" />
            <span>Safe Undo</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => void useModelHubStore.getState().openModelHub('audit')}
          className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="h-3 w-3 text-[var(--primary)] shrink-0" />
            <span>Shield / Задачи</span>
          </span>
          <span className="rounded bg-[var(--muted)] px-1 text-[10px] font-mono">
            {isAgentWorking ? '1' : activeDownloads}
          </span>
        </button>
      </div>
    </aside>
  );
};
