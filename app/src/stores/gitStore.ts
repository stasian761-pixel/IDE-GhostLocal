import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type { GitActionResultDto, GitBranchesInfoDto, GitCommitDto } from '../core/ipc/types';

export interface GitState {
  currentBranch: string;
  branches: string[];
  dirtyCount: number;
  commits: GitCommitDto[];
  isLoading: boolean;
  lastActionMessage: string | null;
  error: string | null;

  fetchGitInfo: (projectPath?: string | null) => Promise<void>;
  checkoutBranch: (branch: string, projectPath?: string | null) => Promise<boolean>;
  executeGitAction: (
    action: 'pull' | 'push' | 'merge',
    targetBranch?: string,
    projectPath?: string | null,
  ) => Promise<GitActionResultDto | null>;
  clearMessage: () => void;
  reset: () => void;
}

const initialState = {
  currentBranch: 'main',
  branches: ['main'],
  dirtyCount: 0,
  commits: [],
  isLoading: false,
  lastActionMessage: null,
  error: null,
};

export const useGitStore = create<GitState>((set, get) => ({
  ...initialState,

  fetchGitInfo: async (projectPath) => {
    try {
      set({ isLoading: true, error: null });
      const info = await invoke<GitBranchesInfoDto>('cmd_git_get_branches_info', {
        projectPath: projectPath || null,
      });
      set({
        currentBranch: info.currentBranch || 'main',
        branches: info.branches?.length ? info.branches : ['main'],
        dirtyCount: info.dirtyCount ?? 0,
        commits: info.commits || [],
        isLoading: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({
        isLoading: false,
        error: `Ошибка чтения Git: ${msg}`,
      });
    }
  },

  checkoutBranch: async (branch, projectPath) => {
    try {
      set({ isLoading: true, error: null, lastActionMessage: null });
      const msg = await invoke<string>('cmd_git_checkout_branch', {
        projectPath: projectPath || null,
        branch,
      });
      set({
        currentBranch: branch,
        lastActionMessage: msg,
        isLoading: false,
      });
      await get().fetchGitInfo(projectPath);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({
        isLoading: false,
        error: `Сбой переключения ветки: ${msg}`,
      });
      return false;
    }
  },

  executeGitAction: async (action, targetBranch, projectPath) => {
    try {
      set({ isLoading: true, error: null, lastActionMessage: null });
      const res = await invoke<GitActionResultDto>('cmd_git_action', {
        projectPath: projectPath || null,
        action,
        targetBranch: targetBranch || null,
      });
      set({
        isLoading: false,
        lastActionMessage: res.message,
      });
      await get().fetchGitInfo(projectPath);
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({
        isLoading: false,
        error: `Ошибка операции ${action}: ${msg}`,
      });
      return null;
    }
  },

  clearMessage: () => set({ lastActionMessage: null, error: null }),

  reset: () => set({ ...initialState }),
}));
