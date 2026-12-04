import { AlertTriangle, ChevronDown, ChevronRight, FolderGit2, Minus, Plus } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import type { GitFileStatus } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { CommitMessageInputArea } from './CommitMessageInputArea';
import { GitBranchToolbar } from './GitBranchToolbar';
import { GitFileRow } from './GitFileRow';
import { GitInitWorkspaceView } from './GitInitWorkspaceView';
import { IndexLockBanner } from './IndexLockBanner';
import { openGitFileDiff } from './gitDiffLoader';

export const GitStagingPanel: React.FC = () => {
  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const activeProjectPath = useAppStore((state) => state.activeProjectPath);
  const effectiveProjectPath = projectPath || activeProjectPath;
  const openFile = useWorkspaceStore((state) => state.openFile);

  // Atomic selectors per Rules 06 & 13
  const isRepo = useGitStore((s) => s.isRepo);
  const stagedFiles = useGitStore((s) => s.stagedFiles);
  const unstagedFiles = useGitStore((s) => s.unstagedFiles);
  const untrackedFiles = useGitStore((s) => s.untrackedFiles);
  const hasIndexLock = useGitStore((s) => s.hasIndexLock);
  const lockOwnerPid = useGitStore((s) => s.lockOwnerPid);
  const isLoading = useGitStore((s) => s.isLoading);
  const lastActionMessage = useGitStore((s) => s.lastActionMessage);
  const error = useGitStore((s) => s.error);
  const loadRepoStatus = useGitStore((s) => s.loadRepoStatus);
  const loadBranches = useGitStore((s) => s.loadBranches);
  const stagePaths = useGitStore((s) => s.stagePaths);
  const unstagePaths = useGitStore((s) => s.unstagePaths);
  const safeDiscardPath = useGitStore((s) => s.safeDiscardPath);
  const unlockIndex = useGitStore((s) => s.unlockIndex);
  const clearMessage = useGitStore((s) => s.clearMessage);
  const conflictedFiles = useGitStore((s) => s.conflictedFiles);
  const lastMergeReadyToPush = useGitStore((s) => s.lastMergeReadyToPush);
  const remotes = useGitStore((s) => s.remotes);
  const prepareRemoteSync = useGitStore((s) => s.prepareRemoteSync);
  const setMergeModalOpen = useGitStore((s) => s.setMergeModalOpen);
  const setActiveConflictFile = useGitStore((s) => s.setActiveConflictFile);
  const loadConflictData = useGitStore((s) => s.loadConflictData);

  const [stagedOpen, setStagedOpen] = useState(true);
  const [changesOpen, setChangesOpen] = useState(true);
  const [untrackedOpen, setUntrackedOpen] = useState(true);
  const [discardTarget, setDiscardTarget] = useState<string | null>(null);

  useEffect(() => {
    loadRepoStatus(effectiveProjectPath);
    loadBranches(effectiveProjectPath);
  }, [effectiveProjectPath, loadRepoStatus, loadBranches]);

  // A11y Escape key listener for Discard Confirmation Dialog (Rule 14)
  useEffect(() => {
    if (!discardTarget) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDiscardTarget(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [discardTarget]);

  const handleStageAll = () => {
    const paths = [...unstagedFiles.map((f) => f.path), ...untrackedFiles.map((f) => f.path)];
    if (paths.length > 0) {
      stagePaths(paths, effectiveProjectPath);
    }
  };

  const handleUnstageAll = () => {
    const paths = stagedFiles.map((f) => f.path);
    if (paths.length > 0) {
      unstagePaths(paths, effectiveProjectPath);
    }
  };

  const handleConfirmDiscard = async () => {
    if (discardTarget) {
      await safeDiscardPath(discardTarget, effectiveProjectPath);
      setDiscardTarget(null);
    }
  };

  const handleViewDiff = async (
    relativePath: string,
    status?: GitFileStatus,
    isStaged?: boolean,
  ) => {
    await openGitFileDiff({
      relativePath,
      projectPath: effectiveProjectPath,
      status,
      isStaged,
      openFile,
    });
  };

  const isClean =
    isRepo && stagedFiles.length === 0 && unstagedFiles.length === 0 && untrackedFiles.length === 0;

  if (!isRepo) {
    return <GitInitWorkspaceView effectiveProjectPath={effectiveProjectPath} />;
  }

  return (
    <div className="flex flex-col h-full bg-[#0e141c] text-[#e2e8f0] select-none text-xs">
      <GitBranchToolbar effectiveProjectPath={effectiveProjectPath} />

      {/* Index Lock Banner */}
      {hasIndexLock && (
        <div className="p-2">
          <IndexLockBanner
            pid={lockOwnerPid}
            isLoading={isLoading}
            onUnlock={() => unlockIndex(true, effectiveProjectPath)}
          />
        </div>
      )}

      {/* Status Messages */}
      {error && (
        <div className="px-3 py-2 bg-[#f87171]/10 border-b border-[#f87171]/30 text-[#f87171] text-[11px] flex items-start justify-between gap-2">
          <span className="break-words whitespace-normal min-w-0 leading-snug" title={error}>
            {error}
          </span>
          <button
            type="button"
            onClick={clearMessage}
            aria-label="Закрыть уведомление"
            className="shrink-0 hover:underline text-[#f87171] font-bold rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}
      {lastActionMessage && !error && (
        <div className="px-3 py-2 bg-[#5bf0b8]/10 border-b border-[#5bf0b8]/30 text-[#5bf0b8] text-[11px] flex flex-col gap-1.5">
          <div className="flex items-start justify-between gap-2">
            <span
              className="break-words whitespace-normal min-w-0 leading-snug"
              title={lastActionMessage}
            >
              {lastActionMessage}
            </span>
            <button
              type="button"
              onClick={clearMessage}
              aria-label="Закрыть уведомление"
              className="shrink-0 hover:underline text-[#5bf0b8] font-bold rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
            >
              ✕
            </button>
          </div>
          {lastMergeReadyToPush && remotes.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => void prepareRemoteSync('push', effectiveProjectPath)}
                aria-label="Отправить результат слияния на удалённый сервер"
                className="px-2.5 py-1 rounded bg-[#5bf0b8] hover:bg-[#48d39f] text-[#0e141c] font-semibold text-[11px] transition cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E2E8F0]"
              >
                {remotes.some((r) => r.isGithub) ? 'Отправить в GitHub' : 'Отправить (Push)'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Lists Container */}
      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        {/* Merge Conflicts Banner (TASK-029 / FEAT-SCR09-020) */}
        {conflictedFiles.length > 0 && (
          <div className="p-2 bg-[#f87171]/15 border border-[#f87171]/40 rounded text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[#f87171] font-semibold">
                <AlertTriangle className="w-4 h-4" />
                <span>Конфликты слияния ({conflictedFiles.length})</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const first = conflictedFiles[0].path;
                  setActiveConflictFile(first);
                  loadConflictData(first, effectiveProjectPath);
                  setMergeModalOpen(true);
                }}
                className="px-2 py-0.5 bg-[#f87171] hover:bg-[#ef4444] text-[#0e141c] text-[11px] font-bold rounded transition"
              >
                Разрешить конфликт
              </button>
            </div>
            <div className="space-y-1">
              {conflictedFiles.map((file) => (
                <div
                  key={`conflicted-${file.path}`}
                  className="flex items-center justify-between px-2 py-1 bg-[#141b24] rounded border border-[#222f3e] text-[11px]"
                >
                  <span className="text-[#cbd5e1] truncate max-w-[170px]" title={file.path}>
                    {file.path}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConflictFile(file.path);
                      loadConflictData(file.path, effectiveProjectPath);
                      setMergeModalOpen(true);
                    }}
                    className="text-[#9b77f5] hover:underline font-mono text-[10px]"
                  >
                    3-Way Merge
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {isClean ? (
          <div className="flex flex-col items-center justify-center h-48 text-center text-[#64748b]">
            <FolderGit2 className="w-10 h-10 mb-2 opacity-50" />
            <p className="text-xs text-[#94a3b8]">Нет незакоммиченных изменений</p>
            <p className="text-[11px] text-[#64748b]">Рабочая копия чиста</p>
          </div>
        ) : (
          <>
            {/* Staged Changes Accordion */}
            {stagedFiles.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between py-1 px-1 text-[11px] font-semibold text-[#94a3b8] uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() => setStagedOpen(!stagedOpen)}
                    aria-label="Свернуть / развернуть подготовленные изменения"
                    className="flex items-center gap-1 hover:text-[#e2e8f0] focus-visible:outline-none"
                  >
                    {stagedOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>Подготовленные ({stagedFiles.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleUnstageAll}
                    aria-label="Отменить стейджинг всех файлов"
                    title="Отменить стейджинг всех файлов"
                    className="p-0.5 hover:bg-[#1a2332] text-[#94a3b8] hover:text-[#f59e0b] rounded"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {stagedOpen && (
                  <div role="list" className="space-y-0.5">
                    {stagedFiles.map((file) => (
                      <GitFileRow
                        key={`staged-${file.path}`}
                        entry={file}
                        onUnstage={(p) => unstagePaths([p], effectiveProjectPath)}
                        onViewDiff={(p) => handleViewDiff(p, file.status, file.isStaged)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Unstaged Changes Accordion */}
            {unstagedFiles.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between py-1 px-1 text-[11px] font-semibold text-[#94a3b8] uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() => setChangesOpen(!changesOpen)}
                    aria-label="Свернуть / развернуть изменения"
                    className="flex items-center gap-1 hover:text-[#e2e8f0] focus-visible:outline-none"
                  >
                    {changesOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>Изменения ({unstagedFiles.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStageAll}
                    aria-label="Стейджинг всех файлов"
                    title="Стейджинг всех файлов"
                    className="p-0.5 hover:bg-[#1a2332] text-[#94a3b8] hover:text-[#5bf0b8] rounded"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {changesOpen && (
                  <div role="list" className="space-y-0.5">
                    {unstagedFiles.map((file) => (
                      <GitFileRow
                        key={`unstaged-${file.path}`}
                        entry={file}
                        onStage={(p) => stagePaths([p], effectiveProjectPath)}
                        onDiscard={(p) => setDiscardTarget(p)}
                        onViewDiff={(p) => handleViewDiff(p, file.status, file.isStaged)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Untracked Files Accordion */}
            {untrackedFiles.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between py-1 px-1 text-[11px] font-semibold text-[#94a3b8] uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() => setUntrackedOpen(!untrackedOpen)}
                    aria-label="Свернуть / развернуть неотслеживаемые файлы"
                    className="flex items-center gap-1 hover:text-[#e2e8f0] focus-visible:outline-none"
                  >
                    {untrackedOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>Неотслеживаемые ({untrackedFiles.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      stagePaths(
                        untrackedFiles.map((f) => f.path),
                        effectiveProjectPath,
                      )
                    }
                    aria-label="Стейджинг всех неотслеживаемых файлов"
                    title="Стейджинг всех файлов"
                    className="p-0.5 hover:bg-[#1a2332] text-[#94a3b8] hover:text-[#5bf0b8] rounded"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {untrackedOpen && (
                  <div role="list" className="space-y-0.5">
                    {untrackedFiles.map((file) => (
                      <GitFileRow
                        key={`untracked-${file.path}`}
                        entry={file}
                        onStage={(p) => stagePaths([p], effectiveProjectPath)}
                        onDiscard={(p) => setDiscardTarget(p)}
                        onViewDiff={(p) => handleViewDiff(p, file.status, file.isStaged)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Conventional Commit AI Input Section (TASK-027 / FEAT-SCR09-018) */}
      <CommitMessageInputArea projectPath={effectiveProjectPath} />

      {/* Discard Confirmation Dialog with Backdrop Click and Keyboard A11y (Rules 05 & 14) */}
      {discardTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="discard-title"
          tabIndex={-1}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDiscardTarget(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setDiscardTarget(null);
          }}
          className="fixed inset-0 bg-[#0E141C]/80 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150"
        >
          <div className="bg-[#141b24] border border-[#222f3e] rounded-lg max-w-sm w-full p-4 shadow-xl flex flex-col gap-3">
            <div className="flex items-center gap-2 text-[#f87171]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 id="discard-title" className="font-semibold text-sm text-[#e2e8f0]">
                Сбросить изменения?
              </h3>
            </div>
            <p className="text-xs text-[#94a3b8] leading-relaxed">
              Вы уверены, что хотите сбросить изменения в{' '}
              <span className="font-mono text-[#e2e8f0]">{discardTarget}</span>?
            </p>
            <div className="p-2 bg-[#5bf0b8]/10 border border-[#5bf0b8]/30 rounded text-[11px] text-[#5bf0b8]">
              🛡️ Будет автоматически создан защитный снимок машины времени (#CHK-xxx).
            </div>
            <div className="flex items-center justify-end gap-2 mt-1">
              <button
                type="button"
                onClick={() => setDiscardTarget(null)}
                aria-label="Отмена отката"
                className="px-3 py-1.5 bg-[#1a2332] hover:bg-[#222f3e] text-[#e2e8f0] rounded text-xs transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleConfirmDiscard}
                aria-label="Подтвердить безопасный откат"
                className="px-3 py-1.5 bg-[#f87171] hover:bg-[#ef4444] text-[#0E141C] font-semibold rounded text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2E8F0]"
              >
                Сбросить изменения
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
