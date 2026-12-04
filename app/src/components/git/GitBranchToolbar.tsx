import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  CloudUpload,
  GitBranch,
  GitGraph,
  GitMerge,
  Globe,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { getLocalBranchNames, getMergeCandidateBranches } from '../../stores/gitSelectors';
import { useGitStore } from '../../stores/gitStore';

interface GitMergePopoverProps {
  menuRef: React.RefObject<HTMLDivElement | null>;
  currentBranch: string;
  candidates: string[];
  selectedTarget: string;
  isMerging: boolean;
  hasAnyRemote: boolean;
  hasGithubRemote: boolean;
  onSelectTarget: (target: string) => void;
  onConfirmMerge: () => void;
  onConfirmMergeAndPush: () => void;
}

const GitMergePopover: React.FC<GitMergePopoverProps> = ({
  menuRef,
  currentBranch,
  candidates,
  selectedTarget,
  isMerging,
  hasAnyRemote,
  hasGithubRemote,
  onSelectTarget,
  onConfirmMerge,
  onConfirmMergeAndPush,
}) => (
  <div
    ref={menuRef}
    role="menu"
    aria-label="Диалог слияния ветки"
    className="absolute top-full left-2 right-2 mt-1 rounded-xl border border-[#222f3e] bg-[#141b24] p-3 shadow-2xl z-50 text-xs flex flex-col gap-2 backdrop-blur-md"
  >
    <div className="flex items-center justify-between border-b border-[#222f3e] pb-1.5">
      <span className="font-semibold text-xs text-[#e2e8f0] flex items-center gap-1.5">
        <GitMerge className="w-3.5 h-3.5 text-[#9b77f5]" />
        Слить в {currentBranch}
      </span>
    </div>
    {candidates.length === 0 ? (
      <p className="text-[11px] text-[#64748b] py-2 text-center">
        Нет других веток для слияния. Создайте новую ветку для продолжения.
      </p>
    ) : (
      <div className="flex flex-col gap-1.5">
        <label htmlFor="merge-source-select" className="text-[11px] text-[#94a3b8]">
          Выберите ветку-источник:
        </label>
        <select
          id="merge-source-select"
          value={selectedTarget}
          onChange={(e) => onSelectTarget(e.target.value)}
          className="bg-[#0e141c] border border-[#222f3e] rounded px-2 py-1 text-xs text-[#e2e8f0] focus:outline-none focus:border-[#9b77f5]"
        >
          {candidates.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={isMerging || !selectedTarget}
          onClick={onConfirmMerge}
          className="mt-1 px-3 py-1.5 bg-[#9b77f5] hover:bg-[#8b5cf6] text-[#0e141c] font-semibold rounded text-xs transition cursor-pointer flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
        >
          <GitMerge className="w-3.5 h-3.5" />
          <span>Слить {selectedTarget}</span>
        </button>
        {hasAnyRemote && (
          <button
            type="button"
            disabled={isMerging || !selectedTarget}
            onClick={onConfirmMergeAndPush}
            className="px-3 py-1.5 bg-[#5bf0b8] hover:bg-[#48d39f] text-[#0e141c] font-semibold rounded text-xs transition cursor-pointer flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] disabled:opacity-50"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span>{hasGithubRemote ? 'Слить и отправить в GitHub' : 'Слить и Push'}</span>
          </button>
        )}
      </div>
    )}
  </div>
);

interface GitBranchRowProps {
  branch: string;
  isCurrent: boolean;
  onSelect: () => void;
  onDelete: () => void;
}

const GitBranchRow: React.FC<GitBranchRowProps> = ({ branch, isCurrent, onSelect, onDelete }) => (
  <div
    className={`flex items-center justify-between rounded px-2 py-1 transition group ${
      isCurrent ? 'bg-[#5bf0b8]/15 text-[#5bf0b8] font-bold' : 'text-[#cbd5e1] hover:bg-[#1a2332]'
    }`}
  >
    <button
      type="button"
      onClick={() => !isCurrent && onSelect()}
      className="flex items-center gap-1.5 flex-1 min-w-0 text-left cursor-pointer truncate rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
    >
      <GitBranch className="w-3 h-3 shrink-0" />
      <span className="truncate">{branch}</span>
      {isCurrent && <Check className="w-3.5 h-3.5 text-[#5bf0b8] shrink-0 ml-auto" />}
    </button>
    {!isCurrent && (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        aria-label={`Удалить ветку ${branch}`}
        title={`Удалить ветку ${branch}`}
        className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-1 text-[#64748b] hover:text-[#f87171] rounded transition-opacity cursor-pointer ml-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
      >
        <Trash2 className="w-3 h-3" />
      </button>
    )}
  </div>
);

interface GitBranchDropdownProps {
  branchNames: string[];
  currentBranch: string;
  newBranchInput: string;
  isLoading: boolean;
  onChangeNewBranch: (value: string) => void;
  onCreateBranch: () => void;
  onSelectBranch: (branch: string) => void;
  onDeleteBranch: (branch: string) => void;
}

const GitBranchDropdown: React.FC<GitBranchDropdownProps> = ({
  branchNames,
  currentBranch,
  newBranchInput,
  isLoading,
  onChangeNewBranch,
  onCreateBranch,
  onSelectBranch,
  onDeleteBranch,
}) => (
  <div
    role="menu"
    aria-label="Список веток"
    className="absolute top-full left-0 mt-1 w-64 rounded-xl border border-[#222f3e] bg-[#141b24] p-2 shadow-2xl z-50 text-xs flex flex-col gap-2 backdrop-blur-md"
  >
    <div className="flex flex-col gap-1.5 border-b border-[#222f3e] pb-2">
      <div className="text-[10px] font-semibold text-[#94a3b8] uppercase tracking-wider flex items-center justify-between">
        <span>Ветки ({branchNames.length})</span>
      </div>
      <div className="flex items-center gap-1">
        <input
          type="text"
          value={newBranchInput}
          onChange={(e) => onChangeNewBranch(e.target.value)}
          placeholder="новая-ветка..."
          aria-label="Имя новой ветки"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onCreateBranch();
            }
          }}
          className="flex-1 bg-[#0e141c] border border-[#222f3e] rounded px-2 py-1 text-xs text-[#e2e8f0] placeholder-[#64748b] focus:outline-none focus:border-[#5bf0b8]"
        />
        <button
          type="button"
          disabled={!newBranchInput.trim() || isLoading}
          onClick={onCreateBranch}
          aria-label="Создать ветку"
          className="px-2 py-1 bg-[#5bf0b8] hover:bg-[#48d39f] text-[#0e141c] font-semibold rounded text-xs cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
        >
          +
        </button>
      </div>
    </div>

    <div className="max-h-48 overflow-y-auto flex flex-col gap-0.5">
      {branchNames.map((b) => (
        <GitBranchRow
          key={b}
          branch={b}
          isCurrent={b === currentBranch}
          onSelect={() => onSelectBranch(b)}
          onDelete={() => onDeleteBranch(b)}
        />
      ))}
    </div>
  </div>
);

interface GitToolbarActionsProps {
  isLoading: boolean;
  mergeDropdownOpen: boolean;
  hasGithubRemote: boolean;
  hasAnyRemote: boolean;
  mergeButtonRef: React.RefObject<HTMLButtonElement | null>;
  onPull: () => void;
  onPush: () => void;
  onPushAll: () => void;
  onToggleMerge: () => void;
  onOpenRemote: () => void;
  onOpenGraph: () => void;
  onRefresh: () => void;
}

const TOOLBAR_ICON_BTN_CLS =
  'p-1 hover:bg-[#1a2332] text-[#94a3b8] hover:text-[#5bf0b8] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] disabled:opacity-50 cursor-pointer';

function getRemoteToolbarBtnClass(hasGithub: boolean, hasRemote: boolean): string {
  if (hasGithub) {
    return 'relative p-1 hover:bg-[#1a2332] text-[#5bf0b8] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] cursor-pointer';
  }
  if (hasRemote) {
    return 'relative p-1 hover:bg-[#1a2332] text-[#38bdf8] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] cursor-pointer';
  }
  return 'relative p-1 hover:bg-[#1a2332] text-[#94a3b8] hover:text-[#38bdf8] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] cursor-pointer';
}

const GitToolbarIconBtn: React.FC<{
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
  onClick: () => void;
  disabled?: boolean;
  ariaLabel: string;
  title: string;
  className?: string;
  children: React.ReactNode;
}> = ({
  buttonRef,
  onClick,
  disabled,
  ariaLabel,
  title,
  className = TOOLBAR_ICON_BTN_CLS,
  children,
}) => (
  <button
    ref={buttonRef}
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-label={ariaLabel}
    title={title}
    className={className}
  >
    {children}
  </button>
);

const GitRemoteSyncButtons: React.FC<{
  isLoading: boolean;
  hasGithubRemote: boolean;
  hasAnyRemote: boolean;
  onPull: () => void;
  onPush: () => void;
  onPushAll: () => void;
  onOpenRemote: () => void;
}> = ({ isLoading, hasGithubRemote, hasAnyRemote, onPull, onPush, onPushAll, onOpenRemote }) => (
  <>
    <GitToolbarIconBtn
      onClick={onPull}
      disabled={isLoading}
      ariaLabel="Получить изменения из удаленного репозитория (Pull)"
      title="Получить изменения (Pull)"
    >
      <ArrowDownToLine className="w-3.5 h-3.5" />
    </GitToolbarIconBtn>
    <GitToolbarIconBtn
      onClick={onPush}
      disabled={isLoading}
      ariaLabel="Отправить коммиты в удаленный репозиторий (Push)"
      title="Отправить текущую ветку (Push -u)"
    >
      <ArrowUpFromLine className="w-3.5 h-3.5" />
    </GitToolbarIconBtn>
    <GitToolbarIconBtn
      onClick={onPushAll}
      disabled={isLoading}
      ariaLabel="Отправить все ветки в удаленный репозиторий (Push All)"
      title="Отправить все локальные ветки в GitHub / Remote (Push All)"
    >
      <CloudUpload className="w-3.5 h-3.5" />
    </GitToolbarIconBtn>
    <GitToolbarIconBtn
      onClick={onOpenRemote}
      ariaLabel="Настроить Remote URL"
      title={
        hasGithubRemote
          ? 'GitHub подключен — настроить Remote'
          : 'Настроить удаленный репозиторий (GitHub / Origin)'
      }
      className={getRemoteToolbarBtnClass(hasGithubRemote, hasAnyRemote)}
    >
      <Globe className="w-3.5 h-3.5" />
      {hasAnyRemote && (
        <span
          className={`absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full ${
            hasGithubRemote ? 'bg-[#5bf0b8]' : 'bg-[#38bdf8]'
          }`}
        />
      )}
    </GitToolbarIconBtn>
  </>
);

const GitToolbarActions: React.FC<GitToolbarActionsProps> = ({
  isLoading,
  mergeDropdownOpen,
  hasGithubRemote,
  hasAnyRemote,
  mergeButtonRef,
  onPull,
  onPush,
  onPushAll,
  onToggleMerge,
  onOpenRemote,
  onOpenGraph,
  onRefresh,
}) => (
  <div className="flex items-center gap-0.5 shrink-0">
    <GitRemoteSyncButtons
      isLoading={isLoading}
      hasGithubRemote={hasGithubRemote}
      hasAnyRemote={hasAnyRemote}
      onPull={onPull}
      onPush={onPush}
      onPushAll={onPushAll}
      onOpenRemote={onOpenRemote}
    />
    <GitToolbarIconBtn
      buttonRef={mergeButtonRef}
      onClick={onToggleMerge}
      disabled={isLoading}
      ariaLabel="Слияние веток (Merge)"
      title="Слияние веток (Merge)"
      className={`p-1 rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#9b77f5] cursor-pointer ${
        mergeDropdownOpen
          ? 'bg-[#1a2332] text-[#9b77f5]'
          : 'hover:bg-[#1a2332] text-[#94a3b8] hover:text-[#9b77f5]'
      }`}
    >
      <GitMerge className="w-3.5 h-3.5" />
    </GitToolbarIconBtn>
    <GitToolbarIconBtn
      onClick={onOpenGraph}
      ariaLabel="Открыть граф веток (Ctrl+Alt+G)"
      title="Открыть интерактивный граф коммитов и веток (Ctrl+Alt+G)"
    >
      <GitGraph className="w-3.5 h-3.5" />
    </GitToolbarIconBtn>
    <GitToolbarIconBtn
      onClick={onRefresh}
      disabled={isLoading}
      ariaLabel="Обновить статус Git"
      title="Обновить статус"
    >
      <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#5bf0b8]' : ''}`} />
    </GitToolbarIconBtn>
  </div>
);

interface GitBranchSwitcherProps {
  menuRef: React.RefObject<HTMLDivElement | null>;
  currentBranch: string;
  branchDropdownOpen: boolean;
  switcherBranchNames: string[];
  newBranchInput: string;
  isLoading: boolean;
  onToggle: () => void;
  onChangeNewBranch: (value: string) => void;
  onCreateBranch: () => void;
  onSelectBranch: (branch: string) => void;
  onDeleteBranch: (branch: string) => void;
}

const GitBranchSwitcher: React.FC<GitBranchSwitcherProps> = ({
  menuRef,
  currentBranch,
  branchDropdownOpen,
  switcherBranchNames,
  newBranchInput,
  isLoading,
  onToggle,
  onChangeNewBranch,
  onCreateBranch,
  onSelectBranch,
  onDeleteBranch,
}) => (
  <div className="px-3 py-1.5 bg-[#0e141c]/40">
    <div className="relative w-full" ref={menuRef}>
      <button
        type="button"
        onClick={onToggle}
        aria-label={`Текущая ветка: ${currentBranch}`}
        title="Переключить или создать ветку"
        className={`w-full flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
          branchDropdownOpen
            ? 'bg-[#1a2332] text-[#5bf0b8] border border-[#5bf0b8]'
            : 'bg-[#141b24] text-[#e2e8f0] hover:bg-[#1a2332] border border-[#222f3e] hover:border-[#5bf0b8]/50 active:scale-[0.99]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 truncate">
          <GitBranch className="w-3.5 h-3.5 text-[#5bf0b8] shrink-0" />
          <span className="truncate">{currentBranch}</span>
        </div>
        <ChevronDown
          className={`w-3 h-3 text-[#64748b] shrink-0 transition-transform ${
            branchDropdownOpen ? 'rotate-180' : ''
          }`}
        />
      </button>
      {branchDropdownOpen && (
        <GitBranchDropdown
          branchNames={switcherBranchNames}
          currentBranch={currentBranch}
          newBranchInput={newBranchInput}
          isLoading={isLoading}
          onChangeNewBranch={onChangeNewBranch}
          onCreateBranch={onCreateBranch}
          onSelectBranch={onSelectBranch}
          onDeleteBranch={onDeleteBranch}
        />
      )}
    </div>
  </div>
);

export interface GitBranchToolbarProps {
  effectiveProjectPath: string | null;
}

export const GitBranchToolbar: React.FC<GitBranchToolbarProps> = ({ effectiveProjectPath }) => {
  const currentBranch = useGitStore((s) => s.currentBranch);
  const branches = useGitStore((s) => s.branches);
  const branchesList = useGitStore((s) => s.branchesList);
  const remotes = useGitStore((s) => s.remotes);
  const isLoading = useGitStore((s) => s.isLoading);
  const loadRepoStatus = useGitStore((s) => s.loadRepoStatus);
  const loadBranches = useGitStore((s) => s.loadBranches);
  const loadRemotes = useGitStore((s) => s.loadRemotes);
  const checkoutRef = useGitStore((s) => s.checkoutRef);
  const createAndCheckoutBranch = useGitStore((s) => s.createAndCheckoutBranch);
  const deleteBranch = useGitStore((s) => s.deleteBranch);
  const setAddRemoteModalOpen = useGitStore((s) => s.setAddRemoteModalOpen);
  const mergeBranch = useGitStore((s) => s.mergeBranch);
  const setFullGraphModalOpen = useGitStore((s) => s.setFullGraphModalOpen);
  const prepareRemoteSync = useGitStore((s) => s.prepareRemoteSync);

  const [branchDropdownOpen, setBranchDropdownOpen] = useState(false);
  const [newBranchInput, setNewBranchInput] = useState('');
  const [mergeDropdownOpen, setMergeDropdownOpen] = useState(false);
  const [mergeBranchTarget, setMergeBranchTarget] = useState('');
  const [isMerging, setIsMerging] = useState(false);

  const branchMenuRef = useRef<HTMLDivElement>(null);
  const mergeMenuRef = useRef<HTMLDivElement>(null);
  const mergeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (effectiveProjectPath) {
      void loadRemotes(effectiveProjectPath);
    }
  }, [effectiveProjectPath, loadRemotes]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (branchMenuRef.current && !branchMenuRef.current.contains(target)) {
        setBranchDropdownOpen(false);
      }
      if (
        mergeMenuRef.current &&
        !mergeMenuRef.current.contains(target) &&
        mergeButtonRef.current &&
        !mergeButtonRef.current.contains(target)
      ) {
        setMergeDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBranchDropdownOpen(false);
        setMergeDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const localBranchNames = getLocalBranchNames(branchesList, branches);
  const switcherBranchNames =
    branchesList.length > 0 ? branchesList.map((b) => b.name) : localBranchNames;
  const mergeCandidateBranches = getMergeCandidateBranches(branchesList, branches, currentBranch);
  const resolvedMergeTarget =
    mergeBranchTarget && mergeCandidateBranches.includes(mergeBranchTarget)
      ? mergeBranchTarget
      : (mergeCandidateBranches[0] ?? '');

  const handleCreateBranchFromMenu = async () => {
    const ok = await createAndCheckoutBranch(newBranchInput, effectiveProjectPath);
    if (ok) {
      setNewBranchInput('');
      setBranchDropdownOpen(false);
    }
  };

  const handleConfirmMerge = async () => {
    if (!resolvedMergeTarget) return;
    setIsMerging(true);
    try {
      await mergeBranch(resolvedMergeTarget, effectiveProjectPath);
      setMergeDropdownOpen(false);
    } finally {
      setIsMerging(false);
    }
  };

  const handleConfirmMergeAndPush = async () => {
    if (!resolvedMergeTarget) return;
    setIsMerging(true);
    try {
      const res = await mergeBranch(resolvedMergeTarget, effectiveProjectPath);
      setMergeDropdownOpen(false);
      if (res?.success && !res.hasConflicts) {
        await prepareRemoteSync('push', effectiveProjectPath);
      }
    } finally {
      setIsMerging(false);
    }
  };

  const hasAnyRemote = remotes.length > 0;
  const hasGithubRemote = remotes.some((r) => r.isGithub);

  return (
    <div className="flex flex-col border-b border-[#222f3e] shrink-0 bg-[#141b24]">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#222f3e]/40 relative">
        <span className="font-semibold text-[11px] text-[#94a3b8] uppercase tracking-wider">
          Контроль версий
        </span>
        <GitToolbarActions
          isLoading={isLoading}
          mergeDropdownOpen={mergeDropdownOpen}
          hasGithubRemote={hasGithubRemote}
          hasAnyRemote={hasAnyRemote}
          mergeButtonRef={mergeButtonRef}
          onPull={() => void prepareRemoteSync('pull', effectiveProjectPath)}
          onPush={() => void prepareRemoteSync('push', effectiveProjectPath)}
          onPushAll={() => void prepareRemoteSync('push_all', effectiveProjectPath)}
          onToggleMerge={() => {
            const nextOpen = !mergeDropdownOpen;
            setMergeDropdownOpen(nextOpen);
            setBranchDropdownOpen(false);
            if (nextOpen) void loadBranches(effectiveProjectPath);
          }}
          onOpenRemote={() => setAddRemoteModalOpen(true)}
          onOpenGraph={() => setFullGraphModalOpen(true)}
          onRefresh={() => {
            void loadRepoStatus(effectiveProjectPath);
            void loadRemotes(effectiveProjectPath);
          }}
        />
        {mergeDropdownOpen && (
          <GitMergePopover
            menuRef={mergeMenuRef}
            currentBranch={currentBranch}
            candidates={mergeCandidateBranches}
            selectedTarget={resolvedMergeTarget}
            isMerging={isMerging}
            hasAnyRemote={hasAnyRemote}
            hasGithubRemote={hasGithubRemote}
            onSelectTarget={setMergeBranchTarget}
            onConfirmMerge={handleConfirmMerge}
            onConfirmMergeAndPush={handleConfirmMergeAndPush}
          />
        )}
      </div>

      <GitBranchSwitcher
        menuRef={branchMenuRef}
        currentBranch={currentBranch}
        branchDropdownOpen={branchDropdownOpen}
        switcherBranchNames={switcherBranchNames}
        newBranchInput={newBranchInput}
        isLoading={isLoading}
        onToggle={() => {
          const nextOpen = !branchDropdownOpen;
          setBranchDropdownOpen(nextOpen);
          setMergeDropdownOpen(false);
          if (nextOpen) void loadBranches(effectiveProjectPath);
        }}
        onChangeNewBranch={setNewBranchInput}
        onCreateBranch={handleCreateBranchFromMenu}
        onSelectBranch={async (b) => {
          await checkoutRef(b, effectiveProjectPath);
          setBranchDropdownOpen(false);
        }}
        onDeleteBranch={(b) => void deleteBranch(b, effectiveProjectPath)}
      />
    </div>
  );
};
