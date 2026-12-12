import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  AiMergeResolutionResult,
  BranchItem,
  CommitDetails,
  CommitGraphNode,
  CommitHistoryPage,
  DiffHunkPatch,
  FileConflictData,
  GitActionResultDto,
  GitBranchesInfoDto,
  GitCommitDto,
  GitRemoteItem,
  GitRepositoryState,
  GitStatusEntry,
  MergeResultDto,
  MergeTestVerification,
  ParsedConventionalCommit,
  PreCommitShieldResult,
  RemoteSyncConfirmation,
  RemoteSyncOperation,
  SyncOperationResult,
} from '../core/ipc/types';

let latestInfoRequestId = 0;
let latestStatusRequestId = 0;

function formatSyncSuccessMessage(op: RemoteSyncOperation, bytes: number): string {
  const labels: Record<RemoteSyncOperation, string> = {
    push: 'Синхронизация (push -u) успешно завершена',
    push_all: 'Отправка всех локальных веток (push_all) успешно завершена',
    pull: 'Получение изменений (pull) успешно завершено',
    fetch: 'Проверка обновлений (fetch) успешно завершена',
  };
  return `${labels[op]}. Передано: ${bytes} байт. Сокет закрыт (100% Air-Gapped).`;
}

export interface ReviewDiffStats {
  additions: number;
  deletions: number;
}

function sumStatusLineStats(entries: GitStatusEntry[]): ReviewDiffStats {
  let additions = 0;
  let deletions = 0;
  for (const entry of entries) {
    additions += entry.linesAdded || 0;
    deletions += entry.linesDeleted || 0;
  }
  return { additions, deletions };
}

export interface InitAndPublishOptions {
  template?: 'node' | 'rust' | 'python';
  remoteUrl: string;
  commitMessage?: string;
  projectPath?: string | null;
}

export interface GitState {
  currentBranch: string;
  branches: string[];
  dirtyCount: number;
  commits: GitCommitDto[];
  isLoading: boolean;
  lastActionMessage: string | null;
  error: string | null;
  pendingRequests: number;

  // Staging manager state (TASK-026 / FEAT-SCR09-017)
  isRepo: boolean;
  repoState: GitRepositoryState | null;
  stagedFiles: GitStatusEntry[];
  unstagedFiles: GitStatusEntry[];
  untrackedFiles: GitStatusEntry[];
  reviewDiffStats: ReviewDiffStats;
  hasIndexLock: boolean;
  lockOwnerPid: number | null;

  // AI Commit Generator state (TASK-027 / FEAT-SCR09-018)
  commitMessage: string;
  commitHint: string;
  isGeneratingCommit: boolean;
  parsedCommit: ParsedConventionalCommit | null;

  // Commit Graph & Branch Navigator state (TASK-028 / FEAT-SCR09-019)
  graphNodes: CommitGraphNode[];
  selectedCommitSha: string | null;
  selectedCommitDetails: CommitDetails | null;
  branchesList: BranchItem[];
  isGraphLoading: boolean;
  aiExplanation: string | null;
  isExplaining: boolean;
  isFullGraphModalOpen: boolean;
  graphSearchQuery: string;

  // 3-Way Merge Conflict Resolver state (TASK-029 / FEAT-SCR09-020)
  isMergeModalOpen: boolean;
  activeConflictFile: string | null;
  conflictData: FileConflictData | null;
  isAiResolvingConflict: boolean;
  aiConflictResolution: AiMergeResolutionResult | null;
  mergeVerification: MergeTestVerification | null;
  isVerifyingTests: boolean;
  conflictedFiles: GitStatusEntry[];
  lastMergeReadyToPush: boolean;

  // Pre-Commit Secret Shield & Remote Sync state (TASK-030 / FEAT-SCR09-021)
  remotes: GitRemoteItem[];
  isSyncConfirmModalOpen: boolean;
  pendingSyncConfirmation: RemoteSyncConfirmation | null;
  syncOperationType: RemoteSyncOperation | null;
  isSyncing: boolean;
  secretScanResult: PreCommitShieldResult | null;
  isScanningSecrets: boolean;
  isSecretAlertModalOpen: boolean;

  setCommitMessage: (msg: string) => void;
  setCommitHint: (hint: string) => void;
  generateAiCommitMessage: (
    projectId?: string | null,
    hint?: string | null,
  ) => Promise<ParsedConventionalCommit | null>;
  cancelAiCommitGeneration: () => Promise<boolean>;
  commitChanges: (
    message?: string,
    amend?: boolean,
    projectId?: string | null,
  ) => Promise<string | null>;

  loadCommitGraph: (
    projectPath?: string | null,
    maxCount?: number,
    skip?: number,
  ) => Promise<CommitHistoryPage | null>;
  selectCommit: (sha: string, projectPath?: string | null) => Promise<CommitDetails | null>;
  loadBranches: (projectPath?: string | null) => Promise<BranchItem[]>;
  createNewBranch: (
    branchName: string,
    targetSha?: string | null,
    projectPath?: string | null,
  ) => Promise<boolean>;
  createAndCheckoutBranch: (branchName: string, projectPath?: string | null) => Promise<boolean>;
  deleteBranch: (branchName: string, projectPath?: string | null) => Promise<boolean>;
  loadRemotes: (projectPath?: string | null) => Promise<GitRemoteItem[]>;
  addRemote: (name: string, url: string, projectPath?: string | null) => Promise<boolean>;
  removeRemote: (name: string, projectPath?: string | null) => Promise<boolean>;
  isAddRemoteModalOpen: boolean;
  setAddRemoteModalOpen: (open: boolean) => void;
  checkoutRef: (refName: string, projectPath?: string | null) => Promise<boolean>;
  explainCommitWithAi: (sha: string, projectPath?: string | null) => Promise<string | null>;
  setFullGraphModalOpen: (open: boolean) => void;
  setGraphSearchQuery: (query: string) => void;

  setMergeModalOpen: (open: boolean) => void;
  setActiveConflictFile: (filePath: string | null) => void;
  mergeBranch: (branchName: string, projectPath?: string | null) => Promise<MergeResultDto | null>;
  loadConflictData: (
    filePath: string,
    projectPath?: string | null,
  ) => Promise<FileConflictData | null>;
  resolveConflictChoice: (
    filePath: string,
    hunkId: number,
    choice: 'ours' | 'theirs' | 'base',
    projectPath?: string | null,
  ) => Promise<FileConflictData | null>;
  aiResolveConflict: (
    filePath: string,
    hunkId?: number | null,
    userGuidance?: string | null,
    projectPath?: string | null,
  ) => Promise<AiMergeResolutionResult | null>;
  runMergeTests: (
    testCommand?: string | null,
    projectPath?: string | null,
  ) => Promise<MergeTestVerification | null>;
  completeConflictResolution: (filePath: string, projectPath?: string | null) => Promise<boolean>;
  abortMerge: (projectPath?: string | null) => Promise<boolean>;

  fetchGitInfo: (projectPath?: string | null) => Promise<void>;
  checkoutBranch: (branch: string, projectPath?: string | null) => Promise<boolean>;
  executeGitAction: (
    action: 'pull' | 'push' | 'merge',
    targetBranch?: string,
    projectPath?: string | null,
  ) => Promise<GitActionResultDto | null>;
  loadRepoStatus: (projectPath?: string | null) => Promise<GitRepositoryState | null>;
  stagePaths: (paths: string[], projectPath?: string | null) => Promise<boolean>;
  unstagePaths: (paths: string[], projectPath?: string | null) => Promise<boolean>;
  stageHunk: (patch: DiffHunkPatch, projectPath?: string | null) => Promise<boolean>;
  safeDiscardPath: (filePath: string, projectPath?: string | null) => Promise<string | null>;
  initRepository: (template?: string, projectPath?: string | null) => Promise<boolean>;
  initAndPublishToGithub: (options: InitAndPublishOptions) => Promise<boolean>;
  unlockIndex: (force?: boolean, projectPath?: string | null) => Promise<boolean>;
  scanStagedSecrets: (projectId?: string | null) => Promise<PreCommitShieldResult>;
  prepareRemoteSync: (
    operation: RemoteSyncOperation,
    projectId?: string | null,
  ) => Promise<RemoteSyncConfirmation | null>;
  confirmAndExecuteSync: (projectId?: string | null) => Promise<SyncOperationResult | null>;
  cancelRemoteSync: () => void;
  setSyncConfirmModalOpen: (open: boolean) => void;
  setSecretAlertModalOpen: (open: boolean) => void;
  clearSecretViolations: () => void;
  setReviewDiffStats: (stats: ReviewDiffStats) => void;
  clearMessage: () => void;
  reset: () => void;
}

const initialState = {
  currentBranch: '',
  branches: [],
  dirtyCount: 0,
  commits: [],
  isLoading: false,
  pendingRequests: 0,
  lastActionMessage: null,
  error: null,

  isRepo: false,
  repoState: null,
  stagedFiles: [],
  unstagedFiles: [],
  untrackedFiles: [],
  reviewDiffStats: { additions: 0, deletions: 0 },
  hasIndexLock: false,
  lockOwnerPid: null,

  commitMessage: '',
  commitHint: '',
  isGeneratingCommit: false,
  parsedCommit: null,

  graphNodes: [],
  selectedCommitSha: null,
  selectedCommitDetails: null,
  branchesList: [],
  isGraphLoading: false,
  aiExplanation: null,
  isExplaining: false,
  isFullGraphModalOpen: false,
  graphSearchQuery: '',

  isMergeModalOpen: false,
  activeConflictFile: null,
  conflictData: null,
  isAiResolvingConflict: false,
  aiConflictResolution: null,
  mergeVerification: null,
  isVerifyingTests: false,
  conflictedFiles: [],
  lastMergeReadyToPush: false,

  remotes: [] as GitRemoteItem[],
  isSyncConfirmModalOpen: false,
  pendingSyncConfirmation: null,
  syncOperationType: null,
  isSyncing: false,
  secretScanResult: null,
  isScanningSecrets: false,
  isSecretAlertModalOpen: false,
  isAddRemoteModalOpen: false,
};

export const useGitStore = create<GitState>((set, get) => {
  const beginLoading = (clearLastMessage = false) => {
    set((state) => ({
      pendingRequests: state.pendingRequests + 1,
      isLoading: true,
      error: null,
      ...(clearLastMessage ? { lastActionMessage: null } : {}),
    }));
  };

  const endLoading = () => {
    set((state) => {
      const next = Math.max(0, state.pendingRequests - 1);
      return { pendingRequests: next, isLoading: next > 0 };
    });
  };

  return {
    ...initialState,

    fetchGitInfo: async (projectPath) => {
      const reqId = ++latestInfoRequestId;
      beginLoading();
      try {
        const info = await invoke<GitBranchesInfoDto>('cmd_git_get_branches_info', {
          projectPath: projectPath || null,
        });
        if (reqId !== latestInfoRequestId || !info) return;
        set((state) => ({
          isRepo: true,
          currentBranch: info.currentBranch || state.currentBranch,
          branches: info.branches?.length ? info.branches : state.branches,
          dirtyCount: info.dirtyCount ?? 0,
          commits: info.commits || [],
        }));
      } catch (err) {
        if (reqId !== latestInfoRequestId) return;
        const msg = err instanceof Error ? err.message : String(err);
        set({
          isRepo: false,
          currentBranch: '',
          branches: [],
          branchesList: [],
          remotes: [],
          commits: [],
          dirtyCount: 0,
          error: `Ошибка чтения Git: ${msg}`,
        });
      } finally {
        endLoading();
      }
    },

    checkoutBranch: async (branch, projectPath) => {
      beginLoading(true);
      try {
        const msg = await invoke<string>('cmd_git_checkout_branch', {
          projectPath: projectPath || null,
          branch,
        });
        set({
          currentBranch: branch,
          lastActionMessage: msg,
        });
        await get().fetchGitInfo(projectPath);
        await get().loadBranches(projectPath);
        await get().loadRepoStatus(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          error: `Сбой переключения ветки: ${msg}`,
        });
        return false;
      } finally {
        endLoading();
      }
    },

    executeGitAction: async (action, targetBranch, projectPath) => {
      beginLoading(true);
      try {
        const res = await invoke<GitActionResultDto>('cmd_git_action', {
          projectPath: projectPath || null,
          action,
          targetBranch: targetBranch || null,
        });
        set({
          lastActionMessage: res.message,
        });
        if (res.success) {
          await get().fetchGitInfo(projectPath);
          await get().loadRepoStatus(projectPath);
          await get().loadBranches(projectPath);
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          error: `Ошибка операции ${action}: ${msg}`,
        });
        return null;
      } finally {
        endLoading();
      }
    },

    loadRepoStatus: async (projectPath) => {
      const reqId = ++latestStatusRequestId;
      beginLoading();
      try {
        const state = await invoke<GitRepositoryState>('cmd_git_get_status', {
          projectPath: projectPath || null,
        });
        if (reqId !== latestStatusRequestId) return null;

        if (!state.isRepo) {
          set({
            isRepo: false,
            repoState: state,
            currentBranch: '',
            branches: [],
            branchesList: [],
            remotes: [],
            commits: [],
            stagedFiles: [],
            unstagedFiles: [],
            untrackedFiles: [],
            conflictedFiles: [],
            reviewDiffStats: { additions: 0, deletions: 0 },
            hasIndexLock: false,
            lockOwnerPid: null,
            dirtyCount: 0,
          });
          return state;
        }

        const dirty =
          (state.stagedFiles?.length || 0) +
          (state.unstagedFiles?.length || 0) +
          (state.untrackedFiles?.length || 0);

        const conflicted = (state.unstagedFiles || []).filter((f) => f.status === 'conflicted');
        const resolvedBranch = state.isDetachedHead
          ? 'HEAD'
          : state.currentBranch || get().currentBranch;

        const staged = state.stagedFiles || [];
        const unstaged = state.unstagedFiles || [];
        const untracked = state.untrackedFiles || [];
        const statusStats = sumStatusLineStats([...staged, ...unstaged, ...untracked]);
        const nextReviewStats =
          dirty === 0
            ? { additions: 0, deletions: 0 }
            : statusStats.additions > 0 || statusStats.deletions > 0
              ? statusStats
              : get().reviewDiffStats;

        set({
          isRepo: true,
          repoState: state,
          currentBranch: resolvedBranch,
          stagedFiles: staged,
          unstagedFiles: unstaged,
          untrackedFiles: untracked,
          conflictedFiles: conflicted,
          reviewDiffStats: nextReviewStats,
          hasIndexLock: state.hasIndexLock,
          lockOwnerPid: state.lockOwnerPid ?? null,
          dirtyCount: dirty,
        });
        return state;
      } catch (err) {
        if (reqId !== latestStatusRequestId) return null;
        const msg = err instanceof Error ? err.message : String(err);
        set({
          error: `Ошибка сбора статуса Git: ${msg}`,
        });
        return null;
      } finally {
        endLoading();
      }
    },

    stagePaths: async (paths, projectPath) => {
      beginLoading();
      try {
        await invoke<void>('cmd_git_stage_paths', {
          projectPath: projectPath || null,
          paths,
        });
        await get().loadRepoStatus(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Ошибка стейджинга: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    unstagePaths: async (paths, projectPath) => {
      beginLoading();
      try {
        await invoke<void>('cmd_git_unstage_paths', {
          projectPath: projectPath || null,
          paths,
        });
        await get().loadRepoStatus(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Ошибка анстейджинга: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    stageHunk: async (patch, projectPath) => {
      beginLoading();
      try {
        await invoke<void>('cmd_git_stage_hunk', {
          projectPath: projectPath || null,
          patch,
        });
        await get().loadRepoStatus(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Ошибка применения hunk-патча: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    safeDiscardPath: async (filePath, projectPath) => {
      beginLoading();
      try {
        const chkId = await invoke<string>('cmd_git_safe_discard_path', {
          projectPath: projectPath || null,
          filePath,
        });
        set({
          lastActionMessage: `Изменения файла ${filePath} сброшены. Создан снимок безопасности ${chkId}`,
        });
        await get().loadRepoStatus(projectPath);
        return chkId;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой безопасного отката: ${msg}` });
        return null;
      } finally {
        endLoading();
      }
    },

    initRepository: async (template, projectPath) => {
      beginLoading();
      try {
        await invoke<void>('cmd_git_init_repository', {
          projectPath: projectPath || null,
          template: template || 'node',
        });
        set({
          isRepo: true,
          branches: [],
          branchesList: [],
          commits: [],
          lastActionMessage: 'Git-репозиторий успешно инициализирован',
        });
        await get().loadRepoStatus(projectPath);
        await get().loadBranches(projectPath);
        await get().fetchGitInfo(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой инициализации Git: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    initAndPublishToGithub: async (options) => {
      const trimmedUrl = options.remoteUrl.trim();
      if (!trimmedUrl) {
        set({ error: 'Укажите URL репозитория GitHub' });
        return false;
      }

      const inited = await get().initRepository(options.template || 'node', options.projectPath);
      if (!inited) return false;

      const paths = [...get().unstagedFiles, ...get().untrackedFiles].map((f) => f.path);
      if (paths.length > 0) {
        const staged = await get().stagePaths(paths, options.projectPath);
        if (!staged) return false;
      }

      const sha = await get().commitChanges(
        options.commitMessage || 'chore: initial commit',
        false,
        options.projectPath,
      );
      if (!sha) return false;

      const remoteOk = await get().addRemote('origin', trimmedUrl, options.projectPath);
      if (!remoteOk) return false;

      const prep = await get().prepareRemoteSync('push', options.projectPath);
      return prep !== null;
    },

    unlockIndex: async (force, projectPath) => {
      beginLoading();
      try {
        const unlocked = await invoke<boolean>('cmd_git_unlock_index', {
          projectPath: projectPath || null,
          force: force ?? true,
        });
        set({
          hasIndexLock: !unlocked,
          lastActionMessage: unlocked
            ? 'Блокировка .git/index.lock снята'
            : 'Блокировка не обнаружена',
        });
        await get().loadRepoStatus(projectPath);
        return unlocked;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой снятия блокировки: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    setCommitMessage: (msg: string) => set({ commitMessage: msg }),

    setCommitHint: (hint: string) => set({ commitHint: hint }),

    generateAiCommitMessage: async (projectId, hint) => {
      try {
        set({ isGeneratingCommit: true, error: null });
        const contextHint = hint !== undefined ? hint : get().commitHint;
        const parsed = await invoke<ParsedConventionalCommit>('cmd_git_generate_commit_message', {
          projectId: projectId || null,
          hint: contextHint?.trim() ? contextHint.trim() : null,
        });
        set({
          isGeneratingCommit: false,
          parsedCommit: parsed,
          commitMessage: parsed.rawMessage,
          lastActionMessage: 'Сообщение коммита сгенерировано',
        });
        return parsed;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          isGeneratingCommit: false,
          error: `Сбой генерации сообщения коммита: ${msg}`,
        });
        return null;
      }
    },

    cancelAiCommitGeneration: async () => {
      try {
        await invoke<boolean>('cmd_git_cancel_commit_generation');
        set({
          isGeneratingCommit: false,
          lastActionMessage: 'Генерация отменена',
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          isGeneratingCommit: false,
          error: `Сбой отмены генерации: ${msg}`,
        });
        return false;
      }
    },

    commitChanges: async (message, amend, projectId) => {
      const isAmend = Boolean(amend);
      const msgToUse = message !== undefined ? message : get().commitMessage;
      if (!msgToUse || !msgToUse.trim()) {
        set({ error: 'Сообщение коммита не может быть пустым' });
        return null;
      }
      beginLoading();
      try {
        // Pre-Commit Secret Shield scan (TASK-030 / FEAT-SCR09-021)
        const scanResult = await get().scanStagedSecrets(projectId);
        if (!scanResult.isAllowed) {
          set({
            isSecretAlertModalOpen: true,
            error: `Коммит заблокирован Secret Shield: обнаружено секретов: ${scanResult.violations.length}`,
          });
          return null;
        }

        const commitOid = await invoke<string>('cmd_git_commit', {
          projectId: projectId || null,
          message: msgToUse.trim(),
          amend: isAmend,
        });
        set({
          commitMessage: '',
          parsedCommit: null,
          lastActionMessage: `Коммит успешно зафиксирован: ${commitOid.slice(0, 7)}`,
        });
        await get().loadRepoStatus(projectId);
        return commitOid;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Ошибка фиксации коммита: ${msg}` });
        return null;
      } finally {
        endLoading();
      }
    },

    loadCommitGraph: async (projectPath, maxCount = 100, skip = 0) => {
      try {
        set({ isGraphLoading: true, error: null });
        const page = await invoke<CommitHistoryPage>('cmd_git_get_commit_graph', {
          projectId: projectPath || null,
          maxCount,
          skip,
        });
        set({
          graphNodes: page?.nodes || [],
          isGraphLoading: false,
        });
        return page;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          isGraphLoading: false,
          error: `Ошибка загрузки графа Git: ${msg}`,
        });
        return null;
      }
    },

    selectCommit: async (sha, projectPath) => {
      try {
        set({ selectedCommitSha: sha, aiExplanation: null });
        const details = await invoke<CommitDetails>('cmd_git_get_commit_details', {
          projectId: projectPath || null,
          sha,
        });
        set({ selectedCommitDetails: details });
        return details;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой загрузки деталей коммита: ${msg}` });
        return null;
      }
    },

    loadBranches: async (projectPath) => {
      try {
        const list = await invoke<BranchItem[]>('cmd_git_get_branches', {
          projectId: projectPath || null,
        });
        const safeList = list || [];
        const localNames = safeList.filter((b) => !b.isRemote).map((b) => b.name);
        const headBranch = safeList.find((b) => b.isCurrentHead)?.name;
        set((state) => ({
          branchesList: safeList,
          branches: localNames.length > 0 ? localNames : state.branches,
          currentBranch: headBranch || state.currentBranch,
        }));
        return safeList;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой загрузки веток Git: ${msg}` });
        return [];
      }
    },

    createNewBranch: async (branchName, targetSha, projectPath) => {
      beginLoading();
      try {
        const cleanBranch = branchName.trim().replace(/\s+/g, '-');
        await invoke<void>('cmd_git_create_branch', {
          projectId: projectPath || null,
          branchName: cleanBranch,
          targetSha: targetSha || null,
        });
        set({ lastActionMessage: `Ветка '${cleanBranch}' успешно создана` });
        await get().loadBranches(projectPath);
        await get().loadCommitGraph(projectPath);
        await get().fetchGitInfo(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой создания ветки: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    createAndCheckoutBranch: async (branchName, projectPath) => {
      const trimmed = branchName.trim();
      if (!trimmed) return false;
      const clean = trimmed.replace(/\s+/g, '-');
      const ok = await get().createNewBranch(clean, null, projectPath);
      if (!ok) return false;
      return get().checkoutRef(clean, projectPath);
    },

    deleteBranch: async (branchName, projectPath) => {
      beginLoading();
      try {
        await invoke<void>('cmd_git_delete_branch', {
          projectId: projectPath || null,
          branchName: branchName.trim(),
          force: false,
        });
        set({ lastActionMessage: `Ветка '${branchName}' успешно удалена` });
        await get().loadBranches(projectPath);
        await get().loadCommitGraph(projectPath);
        await get().fetchGitInfo(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой удаления ветки: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    loadRemotes: async (projectPath) => {
      try {
        const remotes = await invoke<GitRemoteItem[]>('cmd_git_get_remotes', {
          projectId: projectPath || null,
        });
        const safeRemotes = Array.isArray(remotes) ? remotes : [];
        set({ remotes: safeRemotes });
        return safeRemotes;
      } catch {
        set({ remotes: [] });
        return [];
      }
    },

    addRemote: async (name, url, projectPath) => {
      beginLoading();
      try {
        const remoteName = name.trim() || 'origin';
        const trimmedUrl = url.trim();
        await invoke<void>('cmd_git_add_remote', {
          projectId: projectPath || null,
          name: remoteName,
          url: trimmedUrl,
        });
        set({
          isAddRemoteModalOpen: false,
          lastActionMessage: `Удаленный сервер '${remoteName}' (${trimmedUrl}) успешно подключен`,
        });
        await get().loadRemotes(projectPath);
        await get().loadRepoStatus(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Ошибка добавления remote: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    removeRemote: async (name, projectPath) => {
      const trimmedName = name.trim();
      if (!trimmedName) return false;
      beginLoading();
      try {
        await invoke<void>('cmd_git_remove_remote', {
          projectId: projectPath || null,
          name: trimmedName,
        });
        set({
          lastActionMessage: `Удаленный сервер '${trimmedName}' отключен`,
        });
        await get().loadRemotes(projectPath);
        await get().loadRepoStatus(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Ошибка удаления remote: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    setAddRemoteModalOpen: (open) =>
      set((state) => ({
        isAddRemoteModalOpen: open,
        syncOperationType: !open && !state.isSyncConfirmModalOpen ? null : state.syncOperationType,
      })),

    checkoutRef: async (refName, projectPath) => {
      beginLoading();
      try {
        await invoke<void>('cmd_git_checkout', {
          projectId: projectPath || null,
          refName: refName.trim(),
        });
        set({
          currentBranch: refName,
          lastActionMessage: `Переключено на '${refName}'`,
        });
        await get().loadBranches(projectPath);
        await get().loadCommitGraph(projectPath);
        await get().loadRepoStatus(projectPath);
        await get().fetchGitInfo(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой переключения (checkout): ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    explainCommitWithAi: async (sha, projectPath) => {
      try {
        set({ isExplaining: true, aiExplanation: null, error: null });
        const summary = await invoke<string>('cmd_git_explain_commit', {
          projectId: projectPath || null,
          sha,
        });
        set({ isExplaining: false, aiExplanation: summary });
        return summary;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          isExplaining: false,
          error: `Сбой анализа коммита: ${msg}`,
        });
        return null;
      }
    },

    setFullGraphModalOpen: (open: boolean) => set({ isFullGraphModalOpen: open }),

    setGraphSearchQuery: (query: string) => set({ graphSearchQuery: query }),

    setMergeModalOpen: (open: boolean) => set({ isMergeModalOpen: open }),

    setActiveConflictFile: (filePath: string | null) => set({ activeConflictFile: filePath }),

    mergeBranch: async (branchName, projectPath) => {
      beginLoading();
      try {
        const result = await invoke<MergeResultDto>('cmd_git_merge_branch', {
          projectId: projectPath || null,
          targetBranch: branchName,
        });
        set({
          lastActionMessage: result.message,
          lastMergeReadyToPush: Boolean(result.success && !result.hasConflicts),
        });
        await get().loadRepoStatus(projectPath);
        await get().loadBranches(projectPath);
        await get().loadCommitGraph(projectPath);
        await get().fetchGitInfo(projectPath);
        if (result.hasConflicts && result.conflictedFiles.length > 0) {
          set({
            isMergeModalOpen: true,
            activeConflictFile: result.conflictedFiles[0],
          });
          await get().loadConflictData(result.conflictedFiles[0], projectPath);
        }
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой слияния веток: ${msg}` });
        return null;
      } finally {
        endLoading();
      }
    },

    loadConflictData: async (filePath, projectPath) => {
      beginLoading();
      try {
        const data = await invoke<FileConflictData>('cmd_git_get_conflict_data', {
          projectId: projectPath || null,
          filePath,
        });
        set({
          conflictData: data,
          activeConflictFile: filePath,
        });
        return data;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой загрузки данных конфликта: ${msg}` });
        return null;
      } finally {
        endLoading();
      }
    },

    resolveConflictChoice: async (filePath, hunkId, choice, projectPath) => {
      beginLoading();
      try {
        const updated = await invoke<FileConflictData>('cmd_git_resolve_conflict_hunk', {
          projectId: projectPath || null,
          filePath,
          hunkId,
          choice,
        });
        set({ conflictData: updated });
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой применения резолва: ${msg}` });
        return null;
      } finally {
        endLoading();
      }
    },

    aiResolveConflict: async (filePath, hunkId, userGuidance, projectPath) => {
      try {
        set({ isAiResolvingConflict: true, error: null });
        const res = await invoke<AiMergeResolutionResult>('cmd_git_ai_resolve_conflict', {
          projectId: projectPath || null,
          filePath,
          hunkId: hunkId ?? null,
          userGuidance: userGuidance ?? null,
        });
        set({
          isAiResolvingConflict: false,
          aiConflictResolution: res,
        });
        await get().loadConflictData(filePath, projectPath);
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          isAiResolvingConflict: false,
          error: `Сбой AI резолва конфликтов: ${msg}`,
        });
        return null;
      }
    },

    runMergeTests: async (testCommand, projectPath) => {
      try {
        set({ isVerifyingTests: true, error: null });
        const verification = await invoke<MergeTestVerification>('cmd_git_verify_merge_tests', {
          projectId: projectPath || null,
          testCommand: testCommand || null,
        });
        set({
          isVerifyingTests: false,
          mergeVerification: verification,
        });
        return verification;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          isVerifyingTests: false,
          error: `Сбой прогона тестов слияния: ${msg}`,
        });
        return null;
      }
    },

    completeConflictResolution: async (filePath, projectPath) => {
      beginLoading();
      try {
        await invoke<void>('cmd_git_complete_conflict_resolution', {
          projectId: projectPath || null,
          filePath,
        });
        set({ lastActionMessage: `Конфликт в '${filePath}' успешно разрешен и застейджен` });
        await get().loadRepoStatus(projectPath);
        const remaining = get().conflictedFiles.filter((f) => f.path !== filePath);
        set({ conflictedFiles: remaining });
        if (remaining.length > 0) {
          await get().loadConflictData(remaining[0].path, projectPath);
        } else {
          set({
            isMergeModalOpen: false,
            conflictData: null,
            activeConflictFile: null,
            lastMergeReadyToPush: true,
            lastActionMessage: 'Конфликт разрешен, merge-коммит создан и готов к отправке',
          });
          await get().loadBranches(projectPath);
          await get().loadCommitGraph(projectPath);
          await get().fetchGitInfo(projectPath);
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой фиксации разрешения конфликта: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    abortMerge: async (projectPath) => {
      beginLoading();
      try {
        await invoke<void>('cmd_git_abort_merge', {
          projectId: projectPath || null,
        });
        set({
          isMergeModalOpen: false,
          conflictData: null,
          activeConflictFile: null,
          aiConflictResolution: null,
          mergeVerification: null,
          lastMergeReadyToPush: false,
          lastActionMessage: 'Слияние успешно отменено (Abort)',
        });
        await get().loadRepoStatus(projectPath);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ error: `Сбой отмены слияния: ${msg}` });
        return false;
      } finally {
        endLoading();
      }
    },

    scanStagedSecrets: async (projectId) => {
      try {
        set({ isScanningSecrets: true });
        const result = await invoke<PreCommitShieldResult>('cmd_shield_scan_staged_diff', {
          projectId: projectId || null,
        });
        set({
          secretScanResult: result,
          isScanningSecrets: false,
          isSecretAlertModalOpen: !result.isAllowed,
        });
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          isScanningSecrets: false,
          error: `Сбой сканирования секретов: ${msg}`,
        });
        return { isAllowed: true, violations: [], scanTimeMicros: 0 };
      }
    },

    prepareRemoteSync: async (operation, projectId) => {
      beginLoading();
      try {
        const confirmation = await invoke<RemoteSyncConfirmation>(
          'cmd_shield_prepare_remote_sync',
          {
            projectId: projectId || null,
            operation,
          },
        );
        set({
          pendingSyncConfirmation: confirmation,
          syncOperationType: operation,
          isSyncConfirmModalOpen: true,
        });
        return confirmation;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('PRE_PUSH_SECRET_LEAK')) {
          set({
            isSyncConfirmModalOpen: false,
            pendingSyncConfirmation: null,
            error: msg,
          });
          return null;
        }
        if (
          msg.includes('не настроены удаленные серверы') ||
          msg.includes('Удаленный репозиторий') ||
          msg.includes('remote')
        ) {
          set({
            error: null,
            isAddRemoteModalOpen: true,
            syncOperationType: operation,
          });
          return null;
        }
        set({ error: `Сбой подготовки синхронизации: ${msg}` });
        return null;
      } finally {
        endLoading();
      }
    },

    confirmAndExecuteSync: async (projectId) => {
      const op = get().syncOperationType;
      if (!op) {
        set({ error: 'Операция синхронизации не выбрана' });
        return null;
      }
      try {
        set({ isSyncing: true, error: null });
        const result = await invoke<SyncOperationResult>('cmd_shield_execute_remote_sync', {
          projectId: projectId || null,
          operation: op,
          consentGiven: true,
        });
        set({
          isSyncing: false,
          isSyncConfirmModalOpen: false,
          pendingSyncConfirmation: null,
          syncOperationType: null,
          lastMergeReadyToPush:
            op === 'push' || op === 'push_all' ? false : get().lastMergeReadyToPush,
          lastActionMessage: formatSyncSuccessMessage(op, result.transferredBytes),
        });
        await get().loadRepoStatus(projectId);
        await get().loadBranches(projectId);
        await get().loadCommitGraph(projectId);
        await get().fetchGitInfo(projectId);
        await get().loadRemotes(projectId);
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({
          isSyncing: false,
          isSyncConfirmModalOpen: false,
          error: `Ошибка сетевой синхронизации: ${msg}`,
        });
        return null;
      }
    },

    cancelRemoteSync: () => {
      set({
        isSyncConfirmModalOpen: false,
        pendingSyncConfirmation: null,
        syncOperationType: null,
        lastActionMessage: 'Сетевая синхронизация отменена пользователем. Внешний трафик 0 байт.',
      });
    },

    setSyncConfirmModalOpen: (open: boolean) => set({ isSyncConfirmModalOpen: open }),

    setSecretAlertModalOpen: (open: boolean) => set({ isSecretAlertModalOpen: open }),

    clearSecretViolations: () => set({ secretScanResult: null, isSecretAlertModalOpen: false }),

    setReviewDiffStats: (stats: ReviewDiffStats) => set({ reviewDiffStats: stats }),

    clearMessage: () => set({ lastActionMessage: null, error: null, lastMergeReadyToPush: false }),

    reset: () => {
      latestInfoRequestId += 1;
      latestStatusRequestId += 1;
      set({ ...initialState });
    },
  };
});
