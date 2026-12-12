import { invoke } from '@tauri-apps/api/core';
import { type UnlistenFn, listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import type {
  ChunkState,
  DownloadStartPayload,
  DownloadStatus,
  DownloadTaskState,
  HashProgressPayload,
  Sha256VerifyResult,
} from '../core/ipc/downloadTypes';
import { useModelHubStore } from './modelHubStore';

const ACTIVE_STATUSES: ReadonlySet<DownloadStatus> = new Set([
  'pending',
  'allocatingDisk',
  'downloading',
  'verifyingHash',
]);

const BADGE_STATUSES: ReadonlySet<DownloadStatus> = new Set([
  'pending',
  'allocatingDisk',
  'downloading',
  'verifyingHash',
  'paused',
]);

export interface DownloadStoreState {
  tasks: Record<string, DownloadTaskState>;
  hashProgress: Record<string, HashProgressPayload>;
  isLoadingTasks: boolean;
  busyTaskIds: Record<string, boolean>;
  error: string | null;
  pendingStartModelId: string | null;

  loadTasks: () => Promise<void>;
  startDownload: (payload: DownloadStartPayload) => Promise<DownloadTaskState | null>;
  pauseDownload: (taskId: string) => Promise<DownloadTaskState | null>;
  resumeDownload: (taskId: string) => Promise<DownloadTaskState | null>;
  cancelDownload: (taskId: string, deletePartFile: boolean) => Promise<boolean>;
  clearHistory: () => Promise<void>;
  verifyFileSha256: (
    filePath: string,
    expectedSha256: string,
    taskId?: string,
  ) => Promise<Sha256VerifyResult | null>;
  upsertTaskProgress: (task: DownloadTaskState) => void;
  updateHashProgress: (progress: HashProgressPayload) => void;
  initDownloadEventListeners: () => Promise<UnlistenFn>;
  clearError: () => void;
  reset: () => void;
}

const initialState = {
  tasks: {} as Record<string, DownloadTaskState>,
  hashProgress: {} as Record<string, HashProgressPayload>,
  isLoadingTasks: false,
  busyTaskIds: {} as Record<string, boolean>,
  error: null as string | null,
  pendingStartModelId: null as string | null,
};

function extractErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isShieldConsentError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('требуется явное согласие') ||
    lower.includes('no_user_consent') ||
    lower.includes('blocked_by_air_gapped_shield')
  );
}

function toTaskRecord(list: DownloadTaskState[]): Record<string, DownloadTaskState> {
  const record: Record<string, DownloadTaskState> = {};
  for (const item of list) {
    record[item.taskId] = item;
  }
  return record;
}

function setTaskBusy(
  prev: Record<string, boolean>,
  taskId: string,
  busy: boolean,
): Record<string, boolean> {
  if (busy) {
    return { ...prev, [taskId]: true };
  }
  const next = { ...prev };
  delete next[taskId];
  return next;
}

export function selectActiveDownloads(
  tasks: Record<string, DownloadTaskState>,
): DownloadTaskState[] {
  return Object.values(tasks).filter((task) => ACTIVE_STATUSES.has(task.status));
}

export function selectRecoverableDownloads(
  tasks: Record<string, DownloadTaskState>,
): DownloadTaskState[] {
  return Object.values(tasks).filter(
    (task) => task.status === 'paused' && task.downloadedBytes > 0,
  );
}

export function selectBadgeDownloadCount(tasks: Record<string, DownloadTaskState>): number {
  return Object.values(tasks).filter((task) => BADGE_STATUSES.has(task.status)).length;
}

export function formatSpeedMb(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return '0.0 МБ/с';
  }
  const mbPerSec = bytesPerSec / (1024 * 1024);
  return `${mbPerSec.toFixed(1)} МБ/с`;
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '—';
  }
  const totalSec = Math.round(seconds);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours} ч ${String(minutes).padStart(2, '0')} мин`;
  }
  if (minutes > 0) {
    return `${minutes} мин ${String(secs).padStart(2, '0')} сек`;
  }
  return `${secs} сек`;
}

export function computeDownloadPercent(downloadedBytes: number, totalBytes: number): number {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
    return 0;
  }
  const raw = (downloadedBytes / totalBytes) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function computeChunkPercent(chunk: ChunkState): number {
  if (chunk.isCompleted) {
    return 100;
  }
  const rangeSize = chunk.endByte >= chunk.startByte ? chunk.endByte - chunk.startByte + 1 : 0;
  return computeDownloadPercent(chunk.downloadedBytes, rangeSize);
}

export const useDownloadStore = create<DownloadStoreState>((set, get) => ({
  ...initialState,

  loadTasks: async () => {
    if (get().isLoadingTasks) {
      return;
    }
    set({ isLoadingTasks: true, error: null });
    try {
      const list = await invoke<DownloadTaskState[]>('cmd_download_get_tasks');
      const safeList = Array.isArray(list) ? list : [];
      set({ tasks: toTaskRecord(safeList), isLoadingTasks: false });
    } catch (err) {
      set({
        isLoadingTasks: false,
        error: `Не удалось загрузить список загрузок: ${extractErrorMessage(err)}`,
      });
    }
  },

  startDownload: async (payload) => {
    if (get().pendingStartModelId === payload.modelId) {
      return null;
    }
    set({ pendingStartModelId: payload.modelId, error: null });
    try {
      const task = await invoke<DownloadTaskState>('cmd_download_start', { request: payload });
      set((state) => ({
        pendingStartModelId: null,
        tasks: task ? { ...state.tasks, [task.taskId]: task } : state.tasks,
      }));
      return task ?? null;
    } catch (err) {
      set({
        pendingStartModelId: null,
        error: `Не удалось запустить загрузку модели: ${extractErrorMessage(err)}`,
      });
      return null;
    }
  },

  pauseDownload: async (taskId) => {
    if (get().busyTaskIds[taskId]) {
      return null;
    }
    set((state) => ({ busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, true), error: null }));
    try {
      const updated = await invoke<DownloadTaskState>('cmd_download_pause', { taskId });
      set((state) => ({
        busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, false),
        tasks: updated ? { ...state.tasks, [updated.taskId]: updated } : state.tasks,
      }));
      return updated ?? null;
    } catch (err) {
      set((state) => ({
        busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, false),
        error: `Не удалось приостановить загрузку: ${extractErrorMessage(err)}`,
      }));
      return null;
    }
  },

  resumeDownload: async (taskId) => {
    if (get().busyTaskIds[taskId]) {
      return null;
    }
    set((state) => ({ busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, true), error: null }));
    try {
      const updated = await invoke<DownloadTaskState>('cmd_download_resume', { taskId });
      set((state) => ({
        busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, false),
        tasks: updated ? { ...state.tasks, [updated.taskId]: updated } : state.tasks,
      }));
      return updated ?? null;
    } catch (err) {
      const message = extractErrorMessage(err);
      const task = get().tasks[taskId];
      if (task && isShieldConsentError(message)) {
        set((state) => ({
          busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, false),
          error: null,
        }));
        await useModelHubStore.getState().requestResumeConsent(task);
        return null;
      }
      set((state) => ({
        busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, false),
        error: `Не удалось возобновить загрузку: ${message}`,
      }));
      return null;
    }
  },

  cancelDownload: async (taskId, deletePartFile) => {
    if (get().busyTaskIds[taskId]) {
      return false;
    }
    set((state) => ({ busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, true), error: null }));
    try {
      await invoke<void>('cmd_download_cancel', { taskId, deletePartFile });
      set((state) => {
        const existing = state.tasks[taskId];
        const nextHash = { ...state.hashProgress };
        delete nextHash[taskId];
        const nextTasks = existing
          ? {
              ...state.tasks,
              [taskId]: {
                ...existing,
                status: 'cancelled' as const,
                speedBytesPerSec: 0,
                etaSeconds: 0,
                downloadedBytes: deletePartFile ? 0 : existing.downloadedBytes,
              },
            }
          : state.tasks;
        return {
          busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, false),
          tasks: nextTasks,
          hashProgress: nextHash,
        };
      });
      return true;
    } catch (err) {
      set((state) => ({
        busyTaskIds: setTaskBusy(state.busyTaskIds, taskId, false),
        error: `Не удалось отменить загрузку: ${extractErrorMessage(err)}`,
      }));
      return false;
    }
  },

  verifyFileSha256: async (filePath, expectedSha256, taskId) => {
    set({ error: null });
    try {
      return await invoke<Sha256VerifyResult>('cmd_download_verify_sha256', {
        filePath,
        expectedSha256,
        taskId: taskId ?? null,
      });
    } catch (err) {
      set({
        error: `Ошибка проверки контрольной суммы SHA-256: ${extractErrorMessage(err)}`,
      });
      return null;
    }
  },

  upsertTaskProgress: (task) => {
    set((state) => {
      const nextHash = { ...state.hashProgress };
      if (task.status !== 'verifyingHash') {
        delete nextHash[task.taskId];
      }
      return {
        tasks: { ...state.tasks, [task.taskId]: task },
        hashProgress: nextHash,
      };
    });
  },

  updateHashProgress: (progress) => {
    set((state) => ({
      hashProgress: { ...state.hashProgress, [progress.taskId]: progress },
    }));
  },

  initDownloadEventListeners: async () => {
    let unlistenProgress: UnlistenFn | null = null;
    try {
      unlistenProgress = await listen<DownloadTaskState>('download:progress', (event) => {
        get().upsertTaskProgress(event.payload);
      });
      const unlistenHash = await listen<HashProgressPayload>('download:hash-progress', (event) => {
        get().updateHashProgress(event.payload);
      });
      return () => {
        unlistenProgress?.();
        unlistenHash();
      };
    } catch {
      unlistenProgress?.();
      return () => {};
    }
  },

  clearError: () => {
    set({ error: null });
  },

  clearHistory: async () => {
    try {
      await invoke<number>('cmd_download_clear_history');
      set((state) => {
        const remaining: Record<string, DownloadTaskState> = {};
        for (const [id, task] of Object.entries(state.tasks)) {
          if (
            task.status !== 'completed' &&
            task.status !== 'cancelled' &&
            task.status !== 'failed'
          ) {
            remaining[id] = task;
          }
        }
        return { tasks: remaining, error: null };
      });
    } catch (err) {
      set({ error: `Не удалось очистить очередь загрузок: ${extractErrorMessage(err)}` });
    }
  },

  reset: () => {
    set({ ...initialState });
  },
}));
