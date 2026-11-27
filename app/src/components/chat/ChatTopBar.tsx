import { invoke } from '@tauri-apps/api/core';
import {
  Check,
  ChevronDown,
  Clock,
  Download,
  Folder,
  FolderOpen,
  GitBranch,
  GitCommit,
  GitMerge,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { RecentProjectDto } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

export interface ChatTopBarProps {
  projectPath: string | null;
  projectName: string;
}

export const ChatTopBar: React.FC<ChatTopBarProps> = ({ projectPath, projectName }) => {
  const [showProjectMenu, setShowProjectMenu] = useState(false);
  const [showGitMenu, setShowGitMenu] = useState(false);
  const [recentProjects, setRecentProjects] = useState<RecentProjectDto[]>([]);
  const [newBranchName, setNewBranchName] = useState('');
  const [showNewBranchInput, setShowNewBranchInput] = useState(false);

  const projectMenuRef = useRef<HTMLDivElement>(null);
  const gitMenuRef = useRef<HTMLDivElement>(null);

  const {
    currentBranch,
    branches,
    dirtyCount,
    commits,
    isLoading: isGitLoading,
    lastActionMessage,
    error: gitError,
    fetchGitInfo,
    checkoutBranch,
    executeGitAction,
    clearMessage,
  } = useGitStore();

  const setActiveProject = useAppStore((state) => state.setActiveProject);
  const setProjectPath = useWorkspaceStore((state) => state.setProjectPath);

  // Load Git info when projectPath changes
  useEffect(() => {
    fetchGitInfo(projectPath);
  }, [projectPath, fetchGitInfo]);

  // Load recent projects when project dropdown opens
  useEffect(() => {
    if (showProjectMenu) {
      invoke<RecentProjectDto[]>('cmd_welcome_get_recent_projects')
        .then((projects) => {
          if (Array.isArray(projects)) {
            setRecentProjects(projects);
          }
        })
        .catch((err) => {
          console.warn('Не удалось загрузить список недавних проектов:', err);
        });
    }
  }, [showProjectMenu]);

  // Close menus on outside click or Escape
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (projectMenuRef.current && !projectMenuRef.current.contains(target)) {
        setShowProjectMenu(false);
      }
      if (gitMenuRef.current && !gitMenuRef.current.contains(target)) {
        setShowGitMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowProjectMenu(false);
        setShowGitMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handlePickNewProjectFolder = async () => {
    setShowProjectMenu(false);
    try {
      const folder = await invoke<string | null>('cmd_dialog_pick_folder');
      if (folder) {
        const name = folder.split(/[/\\]/).filter(Boolean).pop() || 'Проект';
        setActiveProject(name, folder, name);
        setProjectPath(folder);
        // Also register in recent projects
        invoke('cmd_welcome_open_project_folder', { folderPath: folder }).catch(() => {});
      }
    } catch (err) {
      console.warn('Ошибка выбора папки проекта:', err);
    }
  };

  const handleSelectRecentProject = (p: RecentProjectDto) => {
    setShowProjectMenu(false);
    setActiveProject(p.id || p.name, p.path, p.name);
    setProjectPath(p.path);
  };

  const handleCreateBranch = async () => {
    const trimmed = newBranchName.trim();
    if (!trimmed) return;
    const success = await checkoutBranch(trimmed, projectPath);
    if (success) {
      setNewBranchName('');
      setShowNewBranchInput(false);
    }
  };

  return (
    <div className="mb-2 flex items-center gap-2 select-none">
      <div className="flex items-center gap-1.5 rounded-lg bg-[#0E141C] px-2.5 py-1 text-xs text-[#94A3B8] border border-[#1E293B] shadow-sm">
        {/* 1. Project Switcher Element (Middle element made fully interactive) */}
        <div className="relative" ref={projectMenuRef}>
          <button
            type="button"
            onClick={() => setShowProjectMenu((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={showProjectMenu}
            aria-label="Выбрать или открыть проект"
            title={`Текущий проект: ${projectName}\nПуть: ${projectPath || 'не выбран'}`}
            className="flex items-center gap-1.5 hover:text-[#E2E8F0] transition-colors cursor-pointer"
          >
            <Folder className="h-3.5 w-3.5 text-[#5BF0B8]" />
            <span className="font-medium text-[#E2E8F0] max-w-[130px] truncate">{projectName}</span>
            <ChevronDown className="h-3 w-3 text-[#64748B]" />
          </button>

          {showProjectMenu && (
            <div
              role="menu"
              aria-label="Меню выбора проекта"
              className="absolute top-full left-0 mt-1.5 w-72 max-h-80 overflow-y-auto rounded-xl border border-[#1E293B] bg-[#141B24] p-1.5 shadow-2xl z-50 text-xs flex flex-col gap-1 backdrop-blur-md"
            >
              <div className="px-2 py-1 text-[10px] font-semibold text-[#94A3B8] uppercase tracking-wider flex items-center justify-between border-b border-[#1E293B] pb-1 mb-0.5">
                <span>Рабочий проект</span>
                <span className="text-[9px] text-[#5BF0B8] font-mono truncate max-w-[120px]">
                  {projectName}
                </span>
              </div>

              {/* Action: Open folder from disk */}
              <button
                type="button"
                onClick={handlePickNewProjectFolder}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
              >
                <FolderOpen className="h-4 w-4 text-[#38BDF8]" />
                <div className="flex flex-col">
                  <span className="font-medium">Открыть папку с диска...</span>
                  <span className="text-[10px] text-[#64748B]">
                    Выбрать другой локальный проект
                  </span>
                </div>
              </button>

              {/* Section: Recent Projects */}
              {recentProjects.length > 0 && (
                <>
                  <div className="px-2 pt-2 pb-1 text-[10px] font-semibold text-[#64748B] uppercase tracking-wider border-t border-[#1E293B]">
                    Недавние проекты
                  </div>
                  {recentProjects.map((p) => {
                    const isCurrent = p.path === projectPath;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectRecentProject(p)}
                        className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[#123B2E] text-[#5BF0B8] font-medium'
                            : 'text-[#CBD5E1] hover:bg-[#1E293B] hover:text-[#E2E8F0]'
                        }`}
                      >
                        <div className="flex flex-col truncate pr-2">
                          <span className="truncate">{p.name}</span>
                          <span className="text-[10px] text-[#64748B] font-mono truncate">
                            {p.path}
                          </span>
                        </div>
                        {isCurrent && <Check className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          )}
        </div>

        {/* Separator */}
        <div className="h-3 w-px bg-[#1E293B]" />

        {/* 2. Git Branch Element (Right element with branch selection, commits, push, pull, merge) */}
        <div className="relative" ref={gitMenuRef}>
          <button
            type="button"
            onClick={() => {
              clearMessage();
              setShowGitMenu((prev) => !prev);
              if (!showGitMenu) fetchGitInfo(projectPath);
            }}
            aria-haspopup="menu"
            aria-expanded={showGitMenu}
            aria-label="Управление веткой Git и репозиторием"
            title={`Git ветка: ${currentBranch}${dirtyCount > 0 ? ` (${dirtyCount} незакоммиченных)` : ''}`}
            className="flex items-center gap-1.5 hover:text-[#E2E8F0] transition-colors cursor-pointer"
          >
            <GitBranch className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span className="font-mono text-[#CBD5E1] max-w-[120px] truncate">
              {currentBranch || 'main'}
            </span>
            {dirtyCount > 0 && (
              <span
                title={`${dirtyCount} измененных файлов`}
                className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#F59E0B]/20 text-[#F59E0B] px-1 text-[10px] font-mono font-bold"
              >
                {dirtyCount}
              </span>
            )}
            <ChevronDown className="h-3 w-3 text-[#64748B]" />
          </button>

          {showGitMenu && (
            <div
              role="menu"
              aria-label="Меню Git"
              className="absolute top-full left-0 sm:left-auto sm:right-0 mt-1.5 w-80 max-h-96 overflow-y-auto rounded-xl border border-[#1E293B] bg-[#141B24] p-2 shadow-2xl z-50 text-xs flex flex-col gap-2 backdrop-blur-md"
            >
              {/* Header Status */}
              <div className="flex items-center justify-between border-b border-[#1E293B] pb-1.5">
                <div className="flex items-center gap-1.5">
                  <GitBranch className="h-4 w-4 text-[#38BDF8]" />
                  <span className="font-mono font-bold text-[#E2E8F0] text-xs">
                    {currentBranch}
                  </span>
                </div>
                <div className="flex items-center gap-1 text-[10px] text-[#94A3B8]">
                  {dirtyCount > 0 ? (
                    <span className="text-[#F59E0B] font-mono">{dirtyCount} изм.</span>
                  ) : (
                    <span className="text-[#5BF0B8]">Чисто</span>
                  )}
                  <button
                    type="button"
                    onClick={() => fetchGitInfo(projectPath)}
                    disabled={isGitLoading}
                    aria-label="Обновить Git статус"
                    className="p-1 rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#E2E8F0] cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${isGitLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Status Message / Notification */}
              {lastActionMessage && (
                <div className="rounded-lg bg-[#123B2E] border border-[#5BF0B8]/40 p-2 text-[11px] text-[#5BF0B8] flex items-center justify-between">
                  <span className="truncate">{lastActionMessage}</span>
                  <button
                    type="button"
                    onClick={clearMessage}
                    className="text-[#94A3B8] hover:text-white cursor-pointer ml-1"
                  >
                    ×
                  </button>
                </div>
              )}
              {gitError && (
                <div className="rounded-lg bg-[#4A1D24] border border-[#F87171]/40 p-2 text-[11px] text-[#F87171] flex items-center justify-between">
                  <span className="truncate">{gitError}</span>
                  <button
                    type="button"
                    onClick={clearMessage}
                    className="text-[#94A3B8] hover:text-white cursor-pointer ml-1"
                  >
                    ×
                  </button>
                </div>
              )}

              {/* Git Actions Bar: Pull, Push, Merge */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={isGitLoading}
                  onClick={() => executeGitAction('pull', undefined, projectPath)}
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] py-1.5 px-2 text-[11px] text-[#E2E8F0] font-medium transition-colors cursor-pointer disabled:opacity-50"
                  title="Получить изменения из удаленной ветки (git pull)"
                >
                  <Download className="h-3 w-3 text-[#38BDF8]" />
                  <span>Pull</span>
                </button>

                <button
                  type="button"
                  disabled={isGitLoading}
                  onClick={() => executeGitAction('push', undefined, projectPath)}
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] py-1.5 px-2 text-[11px] text-[#E2E8F0] font-medium transition-colors cursor-pointer disabled:opacity-50"
                  title="Отправить коммиты в удаленный репозиторий (git push)"
                >
                  <Upload className="h-3 w-3 text-[#5BF0B8]" />
                  <span>Push</span>
                </button>

                <button
                  type="button"
                  disabled={isGitLoading || branches.length <= 1}
                  onClick={() => {
                    const otherBranch = branches.find((b) => b !== currentBranch);
                    if (otherBranch) {
                      executeGitAction('merge', otherBranch, projectPath);
                    }
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] py-1.5 px-2 text-[11px] text-[#E2E8F0] font-medium transition-colors cursor-pointer disabled:opacity-50"
                  title={
                    branches.length > 1
                      ? `Слить ветку в текущую (${currentBranch})`
                      : 'Нет других веток для слияния'
                  }
                >
                  <GitMerge className="h-3 w-3 text-[#9B77F5]" />
                  <span>Merge</span>
                </button>
              </div>

              {/* Branches List */}
              <div className="flex flex-col gap-1 pt-1">
                <div className="flex items-center justify-between text-[10px] font-semibold text-[#64748B] uppercase tracking-wider">
                  <span>Ветки ({branches.length})</span>
                  <button
                    type="button"
                    onClick={() => setShowNewBranchInput((prev) => !prev)}
                    className="text-[#38BDF8] hover:underline flex items-center gap-0.5 cursor-pointer lowercase"
                  >
                    <Plus className="h-2.5 w-2.5" /> новая ветка
                  </button>
                </div>

                {showNewBranchInput && (
                  <div className="flex items-center gap-1.5 my-1">
                    <input
                      type="text"
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      placeholder="имя-ветки..."
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleCreateBranch();
                        if (e.key === 'Escape') setShowNewBranchInput(false);
                      }}
                      className="flex-1 rounded-md bg-[#0E141C] border border-[#334155] px-2 py-1 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:outline-none focus:border-[#38BDF8]"
                    />
                    <button
                      type="button"
                      onClick={handleCreateBranch}
                      disabled={!newBranchName.trim() || isGitLoading}
                      className="rounded-md bg-[#38BDF8] text-[#0E141C] px-2 py-1 text-xs font-semibold hover:bg-[#7DD3FC] cursor-pointer disabled:opacity-40"
                    >
                      Создать
                    </button>
                  </div>
                )}

                <div className="max-h-32 overflow-y-auto flex flex-col gap-0.5">
                  {branches.map((b) => {
                    const isCurrent = b === currentBranch;
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={async () => {
                          if (!isCurrent) {
                            await checkoutBranch(b, projectPath);
                          }
                        }}
                        disabled={isGitLoading}
                        className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs font-mono transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[#123B2E] text-[#5BF0B8] font-bold'
                            : 'text-[#CBD5E1] hover:bg-[#1E293B] hover:text-[#E2E8F0]'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <GitBranch className="h-3 w-3 shrink-0" />
                          <span className="truncate">{b}</span>
                        </div>
                        {isCurrent && <Check className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Recent Commits */}
              {commits.length > 0 && (
                <div className="border-t border-[#1E293B] pt-1.5 flex flex-col gap-1">
                  <div className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wider flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    <span>Последние коммиты</span>
                  </div>
                  <div className="max-h-28 overflow-y-auto flex flex-col gap-1">
                    {commits.map((c) => (
                      <div
                        key={c.hash}
                        className="rounded bg-[#0E141C] border border-[#1E293B] p-1.5 flex flex-col text-[11px]"
                      >
                        <div className="flex items-center justify-between font-mono text-[10px] text-[#94A3B8]">
                          <span className="text-[#38BDF8] flex items-center gap-1">
                            <GitCommit className="h-2.5 w-2.5" />
                            {c.shortHash}
                          </span>
                          <span>{c.date}</span>
                        </div>
                        <span className="truncate text-[#E2E8F0] mt-0.5">{c.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
