import {
  Check,
  ChevronDown,
  Clock,
  CloudUpload,
  Download,
  GitBranch,
  GitCommit,
  GitMerge,
  Globe,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { GitCommitDto, RemoteSyncOperation } from '../../core/ipc/types';
import { getLocalBranchNames, getMergeCandidateBranches } from '../../stores/gitSelectors';
import { useGitStore } from '../../stores/gitStore';

interface StatusBannersProps {
  lastActionMessage: string | null;
  gitError: string | null;
  onClear: () => void;
}

const GitMenuStatusBanners: React.FC<StatusBannersProps> = ({
  lastActionMessage,
  gitError,
  onClear,
}) => (
  <>
    {lastActionMessage && (
      <div className="rounded-lg bg-[#123B2E] border border-[#5BF0B8]/40 p-2 text-[11px] text-[#5BF0B8] flex items-center justify-between">
        <span className="truncate">{lastActionMessage}</span>
        <button
          type="button"
          onClick={onClear}
          aria-label="Закрыть уведомление"
          className="text-[#94A3B8] hover:text-[#E2E8F0] cursor-pointer ml-1 rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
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
          onClick={onClear}
          aria-label="Закрыть уведомление"
          className="text-[#94A3B8] hover:text-[#E2E8F0] cursor-pointer ml-1 rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
        >
          ×
        </button>
      </div>
    )}
  </>
);

interface InitGitMenuProps {
  showGitMenu: boolean;
  isInitializingGit: boolean;
  lastActionMessage: string | null;
  gitError: string | null;
  onToggleMenu: () => void;
  onClearMessage: () => void;
  onInitRepo: () => void;
}

const ChatGitInitPopover: React.FC<InitGitMenuProps> = ({
  showGitMenu,
  isInitializingGit,
  lastActionMessage,
  gitError,
  onToggleMenu,
  onClearMessage,
  onInitRepo,
}) => (
  <>
    <button
      type="button"
      onClick={onToggleMenu}
      aria-haspopup="menu"
      aria-expanded={showGitMenu}
      aria-label="Git не инициализирован"
      title="Git-репозиторий не обнаружен. Нажмите для инициализации."
      className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 hover:border-amber-400 hover:bg-amber-500/20 active:scale-95 text-amber-300 transition-all cursor-pointer text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
    >
      <GitBranch className="h-3.5 w-3.5 text-amber-400" />
      <span className="font-mono text-xs max-w-[140px] truncate">Git: —</span>
      <ChevronDown
        className={`h-3 w-3 text-amber-400/70 transition-transform duration-200 ${
          showGitMenu ? 'rotate-180' : ''
        }`}
      />
    </button>

    {showGitMenu && (
      <div
        role="menu"
        aria-label="Меню инициализации Git"
        className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-amber-500/40 bg-[#141B24] p-3 shadow-2xl z-50 text-xs flex flex-col gap-2.5 backdrop-blur-md"
      >
        <div className="flex items-start gap-2.5">
          <div className="rounded-lg bg-amber-500/10 p-2 text-amber-400 shrink-0">
            <GitBranch className="h-4 w-4" />
          </div>
          <div className="flex flex-col">
            <span className="font-semibold text-[#E2E8F0] text-xs">
              Git-репозиторий не обнаружен
            </span>
            <span className="text-[11px] text-[#94A3B8] mt-0.5 leading-relaxed">
              Папка проекта еще не отслеживается Git. Инициализируйте репозиторий для безопасного
              контроля версий.
            </span>
          </div>
        </div>
        <GitMenuStatusBanners
          lastActionMessage={lastActionMessage}
          gitError={gitError}
          onClear={onClearMessage}
        />
        <button
          type="button"
          onClick={onInitRepo}
          disabled={isInitializingGit}
          className="flex items-center justify-center gap-2 rounded-lg bg-[#5BF0B8] hover:bg-[#4AE0A8] active:scale-95 py-2 px-3 text-xs font-semibold text-[#0E141C] shadow-lg transition-all cursor-pointer disabled:opacity-50 mt-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E2E8F0]"
        >
          {isInitializingGit ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <GitBranch className="h-3.5 w-3.5" />
          )}
          <span>{isInitializingGit ? 'Инициализация...' : 'Инициализировать Git-репозиторий'}</span>
        </button>
      </div>
    )}
  </>
);

interface ChatGitActionBtnProps {
  disabled?: boolean;
  onClick: () => void;
  title: string;
  ariaLabel?: string;
  ringClass: string;
  children: React.ReactNode;
}

const ChatGitActionBtn: React.FC<ChatGitActionBtnProps> = ({
  disabled,
  onClick,
  title,
  ariaLabel,
  ringClass,
  children,
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    aria-label={ariaLabel}
    title={title}
    className={`flex items-center justify-center gap-1 rounded-lg bg-[#1E293B] hover:bg-[#334155] py-1.5 px-1.5 text-[11px] text-[#E2E8F0] font-medium transition-colors cursor-pointer disabled:opacity-50 min-w-0 focus-visible:outline-none focus-visible:ring-1 ${ringClass}`}
  >
    {children}
  </button>
);

interface GitActionsBarProps {
  currentBranch: string;
  mergeCandidates: string[];
  hasGithubRemote: boolean;
  hasAnyRemote: boolean;
  isGitLoading: boolean;
  onPull: () => void;
  onPush: () => void;
  onPushAll: () => void;
  onMerge: () => void;
  onOpenRemote: () => void;
}

const ChatGitSyncGrid: React.FC<{
  isGitLoading: boolean;
  onPull: () => void;
  onPush: () => void;
  onPushAll: () => void;
}> = ({ isGitLoading, onPull, onPush, onPushAll }) => (
  <div className="grid grid-cols-3 gap-1.5">
    <ChatGitActionBtn
      disabled={isGitLoading}
      onClick={onPull}
      title="Получить изменения через защищенный шлюз (git pull)"
      ringClass="focus-visible:ring-[#38BDF8]"
    >
      <Download className="h-3 w-3 text-[#38BDF8] shrink-0" />
      <span className="truncate">Pull</span>
    </ChatGitActionBtn>
    <ChatGitActionBtn
      disabled={isGitLoading}
      onClick={onPush}
      title="Отправить текущую ветку с привязкой upstream (git push -u)"
      ringClass="focus-visible:ring-[#5BF0B8]"
    >
      <Upload className="h-3 w-3 text-[#5BF0B8] shrink-0" />
      <span className="truncate">Push</span>
    </ChatGitActionBtn>
    <ChatGitActionBtn
      disabled={isGitLoading}
      onClick={onPushAll}
      ariaLabel="Отправить все ветки (Push All)"
      title="Отправить все локальные ветки в GitHub / Remote (git push --all)"
      ringClass="focus-visible:ring-[#5BF0B8]"
    >
      <CloudUpload className="h-3 w-3 text-[#5BF0B8] shrink-0" />
      <span className="truncate">Все ветки</span>
    </ChatGitActionBtn>
  </div>
);

const ChatGitActionsBar: React.FC<GitActionsBarProps> = ({
  currentBranch,
  mergeCandidates,
  hasGithubRemote,
  hasAnyRemote,
  isGitLoading,
  onPull,
  onPush,
  onPushAll,
  onMerge,
  onOpenRemote,
}) => (
  <div className="flex flex-col gap-1.5">
    <ChatGitSyncGrid
      isGitLoading={isGitLoading}
      onPull={onPull}
      onPush={onPush}
      onPushAll={onPushAll}
    />
    <div className="grid grid-cols-2 gap-1.5">
      <ChatGitActionBtn
        disabled={isGitLoading || mergeCandidates.length === 0}
        onClick={onMerge}
        title={
          mergeCandidates.length > 0
            ? `Слить ветку ${mergeCandidates[0]} в текущую (${currentBranch})`
            : 'Нет других веток для слияния'
        }
        ringClass="focus-visible:ring-[#9B77F5]"
      >
        <GitMerge className="h-3 w-3 text-[#9B77F5] shrink-0" />
        <span className="truncate">Merge</span>
      </ChatGitActionBtn>
      <ChatGitActionBtn
        onClick={onOpenRemote}
        ariaLabel="Настроить GitHub / Remote"
        title="Подключить или обновить репозиторий GitHub / Remote"
        ringClass="focus-visible:ring-[#5BF0B8]"
      >
        <Globe
          className={`h-3 w-3 shrink-0 ${hasGithubRemote ? 'text-[#5BF0B8]' : 'text-[#38BDF8]'}`}
        />
        <span className="truncate">{hasAnyRemote ? 'GitHub ✓' : 'GitHub'}</span>
      </ChatGitActionBtn>
    </div>
  </div>
);

interface ChatGitBranchRowProps {
  branch: string;
  isCurrent: boolean;
  isGitLoading: boolean;
  onSelect: () => void;
  onDelete: () => void;
}

const ChatGitBranchRow: React.FC<ChatGitBranchRowProps> = ({
  branch,
  isCurrent,
  isGitLoading,
  onSelect,
  onDelete,
}) => (
  <div
    className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs font-mono transition-colors group ${
      isCurrent
        ? 'bg-[#123B2E] text-[#5BF0B8] font-bold'
        : 'text-[#CBD5E1] hover:bg-[#1E293B] hover:text-[#E2E8F0]'
    }`}
  >
    <button
      type="button"
      onClick={() => !isCurrent && onSelect()}
      disabled={isGitLoading}
      className="flex items-center gap-2 truncate flex-1 text-left cursor-pointer rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
    >
      <GitBranch className="h-3 w-3 shrink-0" />
      <span className="truncate">{branch}</span>
    </button>
    {isCurrent ? (
      <Check className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0 ml-1" />
    ) : (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        aria-label={`Удалить ветку ${branch}`}
        title={`Удалить ветку ${branch}`}
        className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-1 text-[#64748B] hover:text-[#F87171] transition-opacity cursor-pointer ml-1 rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
      >
        <Trash2 className="h-3 w-3" />
      </button>
    )}
  </div>
);

interface GitBranchesSectionProps {
  localBranches: string[];
  currentBranch: string;
  isGitLoading: boolean;
  showNewBranchInput: boolean;
  newBranchName: string;
  onToggleNewInput: () => void;
  onChangeNewName: (value: string) => void;
  onCloseNewInput: () => void;
  onCreateBranch: () => void;
  onSelectBranch: (branch: string) => void;
  onDeleteBranch: (branch: string) => void;
}

const ChatGitBranchesSection: React.FC<GitBranchesSectionProps> = ({
  localBranches,
  currentBranch,
  isGitLoading,
  showNewBranchInput,
  newBranchName,
  onToggleNewInput,
  onChangeNewName,
  onCloseNewInput,
  onCreateBranch,
  onSelectBranch,
  onDeleteBranch,
}) => (
  <div className="flex flex-col gap-1 pt-1">
    <div className="flex items-center justify-between text-[10px] font-semibold text-[#64748B] uppercase tracking-wider">
      <span>Ветки ({localBranches.length})</span>
      <button
        type="button"
        onClick={onToggleNewInput}
        className="text-[#38BDF8] hover:underline flex items-center gap-0.5 cursor-pointer lowercase rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38BDF8]"
      >
        <Plus className="h-2.5 w-2.5" /> новая ветка
      </button>
    </div>

    {showNewBranchInput && (
      <div className="flex items-center gap-1.5 my-1">
        <input
          type="text"
          value={newBranchName}
          onChange={(e) => onChangeNewName(e.target.value)}
          placeholder="имя-ветки..."
          aria-label="Имя новой ветки"
          onKeyDown={(e) => {
            if (e.key === 'Enter') onCreateBranch();
            if (e.key === 'Escape') onCloseNewInput();
          }}
          className="flex-1 rounded-md bg-[#0E141C] border border-[#334155] px-2 py-1 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:outline-none focus:border-[#38BDF8]"
        />
        <button
          type="button"
          onClick={onCreateBranch}
          disabled={!newBranchName.trim() || isGitLoading}
          className="rounded-md bg-[#38BDF8] text-[#0E141C] px-2 py-1 text-xs font-semibold hover:bg-[#7DD3FC] cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
        >
          Создать
        </button>
      </div>
    )}

    <div className="max-h-36 overflow-y-auto flex flex-col gap-0.5">
      {localBranches.map((b) => (
        <ChatGitBranchRow
          key={b}
          branch={b}
          isCurrent={b === currentBranch}
          isGitLoading={isGitLoading}
          onSelect={() => onSelectBranch(b)}
          onDelete={() => onDeleteBranch(b)}
        />
      ))}
    </div>
  </div>
);

const ChatGitCommitsList: React.FC<{ commits: GitCommitDto[] }> = ({ commits }) => {
  if (commits.length === 0) return null;
  return (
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
  );
};

interface ChatGitMenuTriggerProps {
  currentBranch: string;
  dirtyCount: number;
  showGitMenu: boolean;
  onClick: () => void;
}

const ChatGitMenuTrigger: React.FC<ChatGitMenuTriggerProps> = ({
  currentBranch,
  dirtyCount,
  showGitMenu,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-haspopup="menu"
    aria-expanded={showGitMenu}
    aria-label="Управление веткой Git и репозиторием"
    title={`Git ветка: ${currentBranch}${dirtyCount > 0 ? ` (${dirtyCount} незакоммиченных)` : ''}`}
    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38BDF8] ${
      showGitMenu
        ? 'bg-[#1E293B] border border-[#38BDF8] text-[#38BDF8] shadow-sm'
        : 'bg-[#141B24] border border-[#2D3F58]/80 text-[#CBD5E1] hover:bg-[#1E293B] hover:border-[#38BDF8]/60 active:scale-95'
    }`}
  >
    <GitBranch className="h-3.5 w-3.5 text-[#38BDF8] shrink-0" />
    <span className="max-w-[140px] truncate">{currentBranch || 'main'}</span>
    {dirtyCount > 0 && (
      <span
        title={`${dirtyCount} измененных файлов`}
        className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#F59E0B]/20 text-[#F59E0B] px-1 text-[10px] font-mono font-bold shrink-0"
      >
        {dirtyCount}
      </span>
    )}
    <ChevronDown
      className={`h-3 w-3 text-[#64748B] shrink-0 transition-transform duration-200 ${
        showGitMenu ? 'rotate-180 text-[#38BDF8]' : ''
      }`}
    />
  </button>
);

interface ChatGitMenuHeaderProps {
  currentBranch: string;
  dirtyCount: number;
  isGitLoading: boolean;
  onRefresh: () => void;
}

const ChatGitMenuHeader: React.FC<ChatGitMenuHeaderProps> = ({
  currentBranch,
  dirtyCount,
  isGitLoading,
  onRefresh,
}) => (
  <div className="flex items-center justify-between border-b border-[#1E293B] pb-1.5">
    <div className="flex items-center gap-1.5 min-w-0">
      <GitBranch className="h-4 w-4 text-[#38BDF8] shrink-0" />
      <span className="font-mono font-bold text-[#E2E8F0] text-xs truncate">{currentBranch}</span>
    </div>
    <div className="flex items-center gap-1 text-[10px] text-[#94A3B8] shrink-0">
      {dirtyCount > 0 ? (
        <span className="text-[#F59E0B] font-mono">{dirtyCount} изм.</span>
      ) : (
        <span className="text-[#5BF0B8]">Чисто</span>
      )}
      <button
        type="button"
        onClick={onRefresh}
        disabled={isGitLoading}
        aria-label="Обновить Git статус"
        className="p-1 rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#E2E8F0] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38BDF8]"
      >
        <RefreshCw className={`h-3 w-3 ${isGitLoading ? 'animate-spin' : ''}`} />
      </button>
    </div>
  </div>
);

export interface ChatGitMenuProps {
  projectPath: string | null;
}

export const ChatGitMenu: React.FC<ChatGitMenuProps> = ({ projectPath }) => {
  const [showGitMenu, setShowGitMenu] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [showNewBranchInput, setShowNewBranchInput] = useState(false);
  const [isInitializingGit, setIsInitializingGit] = useState(false);
  const gitMenuRef = useRef<HTMLDivElement>(null);

  const isRepo = useGitStore((s) => s.isRepo);
  const currentBranch = useGitStore((s) => s.currentBranch);
  const branches = useGitStore((s) => s.branches);
  const branchesList = useGitStore((s) => s.branchesList);
  const remotes = useGitStore((s) => s.remotes);
  const dirtyCount = useGitStore((s) => s.dirtyCount);
  const commits = useGitStore((s) => s.commits);
  const isGitLoading = useGitStore((s) => s.isLoading);
  const lastActionMessage = useGitStore((s) => s.lastActionMessage);
  const gitError = useGitStore((s) => s.error);
  const fetchGitInfo = useGitStore((s) => s.fetchGitInfo);
  const loadRepoStatus = useGitStore((s) => s.loadRepoStatus);
  const loadBranches = useGitStore((s) => s.loadBranches);
  const loadRemotes = useGitStore((s) => s.loadRemotes);
  const initRepository = useGitStore((s) => s.initRepository);
  const checkoutBranch = useGitStore((s) => s.checkoutBranch);
  const createAndCheckoutBranch = useGitStore((s) => s.createAndCheckoutBranch);
  const deleteBranch = useGitStore((s) => s.deleteBranch);
  const prepareRemoteSync = useGitStore((s) => s.prepareRemoteSync);
  const setAddRemoteModalOpen = useGitStore((s) => s.setAddRemoteModalOpen);
  const mergeBranch = useGitStore((s) => s.mergeBranch);
  const clearMessage = useGitStore((s) => s.clearMessage);

  const localBranches = getLocalBranchNames(branchesList, branches);
  const mergeCandidates = getMergeCandidateBranches(branchesList, branches, currentBranch);

  useEffect(() => {
    if (!projectPath) return;
    void fetchGitInfo(projectPath);
    void loadRepoStatus(projectPath);
    void loadBranches(projectPath);
    void loadRemotes(projectPath);
  }, [projectPath, fetchGitInfo, loadRepoStatus, loadBranches, loadRemotes]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (gitMenuRef.current && !gitMenuRef.current.contains(e.target as Node)) {
        setShowGitMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGitMenu(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleInitRepo = async () => {
    setIsInitializingGit(true);
    try {
      const ok = await initRepository('node', projectPath);
      if (ok) setShowGitMenu(false);
    } finally {
      setIsInitializingGit(false);
    }
  };

  const handleCreateBranch = async () => {
    const ok = await createAndCheckoutBranch(newBranchName, projectPath);
    if (ok) {
      setNewBranchName('');
      setShowNewBranchInput(false);
    }
  };

  const handleSyncAction = async (op: RemoteSyncOperation) => {
    const res = await prepareRemoteSync(op, projectPath);
    if (res || useGitStore.getState().isAddRemoteModalOpen) {
      setShowGitMenu(false);
    }
  };

  if (!isRepo) {
    return (
      <div className="shrink-0 min-w-0" ref={gitMenuRef}>
        <ChatGitInitPopover
          showGitMenu={showGitMenu}
          isInitializingGit={isInitializingGit}
          lastActionMessage={lastActionMessage}
          gitError={gitError}
          onToggleMenu={() => {
            clearMessage();
            setShowGitMenu((prev) => !prev);
          }}
          onClearMessage={clearMessage}
          onInitRepo={handleInitRepo}
        />
      </div>
    );
  }

  return (
    <div className="shrink-0 min-w-0" ref={gitMenuRef}>
      <ChatGitMenuTrigger
        currentBranch={currentBranch}
        dirtyCount={dirtyCount}
        showGitMenu={showGitMenu}
        onClick={() => {
          clearMessage();
          const nextOpen = !showGitMenu;
          setShowGitMenu(nextOpen);
          if (nextOpen) {
            void fetchGitInfo(projectPath);
            void loadBranches(projectPath);
            void loadRemotes(projectPath);
          }
        }}
      />

      {showGitMenu && (
        <div
          role="menu"
          aria-label="Меню Git"
          className="absolute bottom-full left-0 right-0 mb-2 max-h-96 overflow-y-auto rounded-xl border border-[#1E293B] bg-[#141B24] p-2.5 shadow-2xl z-50 text-xs flex flex-col gap-2 backdrop-blur-md"
        >
          <ChatGitMenuHeader
            currentBranch={currentBranch}
            dirtyCount={dirtyCount}
            isGitLoading={isGitLoading}
            onRefresh={() => {
              void fetchGitInfo(projectPath);
              void loadRemotes(projectPath);
            }}
          />
          <GitMenuStatusBanners
            lastActionMessage={lastActionMessage}
            gitError={gitError}
            onClear={clearMessage}
          />
          <ChatGitActionsBar
            currentBranch={currentBranch}
            mergeCandidates={mergeCandidates}
            hasGithubRemote={remotes.some((r) => r.isGithub)}
            hasAnyRemote={remotes.length > 0}
            isGitLoading={isGitLoading}
            onPull={() => void handleSyncAction('pull')}
            onPush={() => void handleSyncAction('push')}
            onPushAll={() => void handleSyncAction('push_all')}
            onMerge={() => {
              const target = mergeCandidates[0];
              if (target) void mergeBranch(target, projectPath);
            }}
            onOpenRemote={() => {
              setShowGitMenu(false);
              setAddRemoteModalOpen(true);
            }}
          />
          <ChatGitBranchesSection
            localBranches={localBranches}
            currentBranch={currentBranch}
            isGitLoading={isGitLoading}
            showNewBranchInput={showNewBranchInput}
            newBranchName={newBranchName}
            onToggleNewInput={() => setShowNewBranchInput((prev) => !prev)}
            onChangeNewName={setNewBranchName}
            onCloseNewInput={() => setShowNewBranchInput(false)}
            onCreateBranch={handleCreateBranch}
            onSelectBranch={async (branch) => {
              await checkoutBranch(branch, projectPath);
              setShowGitMenu(false);
            }}
            onDeleteBranch={(branch) => void deleteBranch(branch, projectPath)}
          />
          <ChatGitCommitsList commits={commits} />
        </div>
      )}
    </div>
  );
};
