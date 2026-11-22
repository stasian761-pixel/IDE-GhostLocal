import { invoke } from '@tauri-apps/api/core';
import { type UnlistenFn, listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import type {
  CheckpointDetailsDto,
  CheckpointDto,
  CreateCheckpointPayload,
  RollbackResult,
} from '../core/ipc/types';
import { useWorkspaceStore } from './workspaceStore';

export interface CheckpointState {
  checkpoints: CheckpointDto[];
  activeCheckpoint: CheckpointDetailsDto | null;
  isRollingBack: boolean;
  isCreatingSnapshot: boolean;
  isLoading: boolean;
  lastRollbackResult: RollbackResult | null;
  conflictDialogOpen: boolean;
  targetRollbackId: string | null;
  hasUnsavedChanges: boolean;
  error: string | null;
  bannerVisible: boolean;

  fetchCheckpoints: (limit?: number) => Promise<void>;
  loadCheckpointDetails: (checkpointId: string) => Promise<void>;
  createSnapshot: (
    message: string,
    files?: string[],
    triggerType?: string,
  ) => Promise<CheckpointDto | null>;
  triggerInstantRollback: (targetCheckpointId?: string) => Promise<RollbackResult | null>;
  rollbackSingleFile: (targetCheckpointId: string, relativeFilePath: string) => Promise<boolean>;
  setConflictDialogOpen: (open: boolean, targetId?: string | null) => void;
  setHasUnsavedChanges: (hasUnsaved: boolean) => void;
  discardAndRollback: () => Promise<RollbackResult | null>;
  saveAndRollback: (saveFn?: () => Promise<void>) => Promise<RollbackResult | null>;
  dismissBanner: () => void;
  clearError: () => void;
  initEventListener: () => Promise<UnlistenFn>;
  reset: () => void;
}

const initialState = {
  checkpoints: [],
  activeCheckpoint: null,
  isRollingBack: false,
  isCreatingSnapshot: false,
  isLoading: false,
  lastRollbackResult: null,
  conflictDialogOpen: false,
  targetRollbackId: null,
  hasUnsavedChanges: false,
  error: null,
  bannerVisible: false,
};

export const useCheckpointStore = create<CheckpointState>((set, get) => ({
  ...initialState,

  fetchCheckpoints: async (limit = 50) => {
    set({ isLoading: true, error: null });
    try {
      const list = await invoke<CheckpointDto[]>('cmd_checkpoint_list', { limit });
      set({ checkpoints: Array.isArray(list) ? list : [], isLoading: false });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Не удалось загрузить чекпоинты: ${message}`, isLoading: false });
    }
  },

  loadCheckpointDetails: async (checkpointId: string) => {
    set({ isLoading: true, error: null });
    try {
      const details = await invoke<CheckpointDetailsDto>('cmd_checkpoint_get_details', {
        checkpointId,
      });
      set({ activeCheckpoint: details, isLoading: false });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Не удалось загрузить детали чекпоинта: ${message}`, isLoading: false });
    }
  },

  createSnapshot: async (message: string, files: string[] = [], triggerType = 'manual') => {
    set({ isCreatingSnapshot: true, error: null });
    try {
      const payload: CreateCheckpointPayload = {
        message,
        triggerType,
        files,
      };
      const dto = await invoke<CheckpointDto>('cmd_checkpoint_create', { payload });
      set((state) => ({
        checkpoints: [dto, ...state.checkpoints],
        isCreatingSnapshot: false,
      }));
      return dto;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка создания снимка: ${errorMsg}`, isCreatingSnapshot: false });
      return null;
    }
  },

  triggerInstantRollback: async (targetCheckpointId?: string) => {
    // Check unsaved changes in open tabs
    const workspace = useWorkspaceStore.getState();
    const hasDirtyTabs = workspace.openTabs.some((t) => t.isDirty);

    if (hasDirtyTabs) {
      set({
        conflictDialogOpen: true,
        targetRollbackId: targetCheckpointId || null,
        hasUnsavedChanges: true,
      });
      return null;
    }

    set({ isRollingBack: true, error: null });
    try {
      const result = await invoke<RollbackResult>('cmd_checkpoint_rollback_instant', {
        targetCheckpointId: targetCheckpointId || null,
        reason: 'Ctrl+Alt+Z',
      });

      set({
        lastRollbackResult: result,
        isRollingBack: false,
        bannerVisible: true,
      });

      await get().fetchCheckpoints();
      // Reload workspace tree to reflect restored files
      await workspace.loadDirectoryTree();
      await workspace.reloadOpenTabs();

      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка отката: ${message}`, isRollingBack: false });
      return null;
    }
  },

  rollbackSingleFile: async (targetCheckpointId: string, relativeFilePath: string) => {
    set({ isRollingBack: true, error: null });
    try {
      const success = await invoke<boolean>('cmd_checkpoint_rollback_single_file', {
        targetCheckpointId,
        relativeFilePath,
      });

      await get().fetchCheckpoints();
      const workspace = useWorkspaceStore.getState();
      await workspace.loadDirectoryTree();
      await workspace.reloadOpenTabs();

      set({ isRollingBack: false });
      return success;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка отката файла: ${message}`, isRollingBack: false });
      return false;
    }
  },

  setConflictDialogOpen: (open: boolean, targetId: string | null = null) => {
    set({ conflictDialogOpen: open, targetRollbackId: targetId });
  },

  setHasUnsavedChanges: (hasUnsaved: boolean) => {
    set({ hasUnsavedChanges: hasUnsaved });
  },

  discardAndRollback: async () => {
    const { targetRollbackId } = get();
    set({ conflictDialogOpen: false, isRollingBack: true, error: null });

    try {
      const result = await invoke<RollbackResult>('cmd_checkpoint_rollback_instant', {
        targetCheckpointId: targetRollbackId || null,
        reason: 'discard_unsaved_and_rollback',
      });

      set({
        lastRollbackResult: result,
        isRollingBack: false,
        bannerVisible: true,
        targetRollbackId: null,
        hasUnsavedChanges: false,
      });

      await get().fetchCheckpoints();
      const workspace = useWorkspaceStore.getState();
      await workspace.loadDirectoryTree();
      await workspace.reloadOpenTabs();

      return result;
    } catch (err) {
      const workspace = useWorkspaceStore.getState();
      workspace.discardDirtyTabs();
      await workspace.reloadOpenTabs();

      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка отката: ${message}`, isRollingBack: false });
      return null;
    }
  },

  saveAndRollback: async (saveFn?: () => Promise<void>) => {
    const { targetRollbackId } = get();
    set({ conflictDialogOpen: false, isRollingBack: true, error: null });

    try {
      const workspace = useWorkspaceStore.getState();
      if (saveFn) {
        await saveFn();
      } else {
        await workspace.saveActiveFile();
      }

      const result = await invoke<RollbackResult>('cmd_checkpoint_rollback_instant', {
        targetCheckpointId: targetRollbackId || null,
        reason: 'save_and_rollback',
      });

      set({
        lastRollbackResult: result,
        isRollingBack: false,
        bannerVisible: true,
        targetRollbackId: null,
        hasUnsavedChanges: false,
      });

      await get().fetchCheckpoints();
      await workspace.loadDirectoryTree();
      await workspace.reloadOpenTabs();

      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка сохранения и отката: ${message}`, isRollingBack: false });
      return null;
    }
  },

  dismissBanner: () => {
    set({ bannerVisible: false });
  },

  clearError: () => {
    set({ error: null });
  },

  initEventListener: async () => {
    try {
      return await listen<RollbackResult>('project-rolled-back', (event) => {
        set({ lastRollbackResult: event.payload, bannerVisible: true });
      });
    } catch {
      return () => {};
    }
  },

  reset: () => {
    set({ ...initialState });
  },
}));

// Selectors
export const selectCheckpoints = (state: CheckpointState) => state.checkpoints;
export const selectActiveCheckpoint = (state: CheckpointState) => state.activeCheckpoint;
export const selectIsRollingBack = (state: CheckpointState) => state.isRollingBack;
export const selectIsCreatingSnapshot = (state: CheckpointState) => state.isCreatingSnapshot;
export const selectLastRollbackResult = (state: CheckpointState) => state.lastRollbackResult;
export const selectConflictDialogOpen = (state: CheckpointState) => state.conflictDialogOpen;
export const selectBannerVisible = (state: CheckpointState) => state.bannerVisible;
export const selectCheckpointError = (state: CheckpointState) => state.error;
