import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DownloadStartPayload,
  DownloadTaskState,
  HashProgressPayload,
  Sha256VerifyResult,
} from '../core/ipc/downloadTypes';
import {
  computeChunkPercent,
  computeDownloadPercent,
  formatEta,
  formatSpeedMb,
  selectActiveDownloads,
  selectBadgeDownloadCount,
  selectRecoverableDownloads,
  useDownloadStore,
} from './downloadStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);
const mockedListen = vi.mocked(listen);

function makeTask(overrides: Partial<DownloadTaskState> = {}): DownloadTaskState {
  return {
    taskId: 'task-1',
    modelId: 'qwen-2.5-coder-7b-q4_k_m',
    fileName: 'qwen2.5-coder-7b-instruct-q4_k_m.gguf',
    targetPath: 'C:/models/qwen2.5-coder-7b-instruct-q4_k_m.gguf',
    totalBytes: 4_000_000_000,
    downloadedBytes: 1_000_000_000,
    speedBytesPerSec: 25 * 1024 * 1024,
    etaSeconds: 120,
    status: 'downloading',
    expectedSha256: 'a'.repeat(64),
    actualSha256: null,
    errorMessage: null,
    chunks: [
      {
        chunkIndex: 0,
        startByte: 0,
        endByte: 999_999_999,
        downloadedBytes: 1_000_000_000,
        isCompleted: true,
      },
      {
        chunkIndex: 1,
        startByte: 1_000_000_000,
        endByte: 1_999_999_999,
        downloadedBytes: 0,
        isCompleted: false,
      },
      {
        chunkIndex: 2,
        startByte: 2_000_000_000,
        endByte: 2_999_999_999,
        downloadedBytes: 0,
        isCompleted: false,
      },
      {
        chunkIndex: 3,
        startByte: 3_000_000_000,
        endByte: 3_999_999_999,
        downloadedBytes: 0,
        isCompleted: false,
      },
    ],
    ...overrides,
  };
}

describe('downloadStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useDownloadStore.getState().reset();
  });

  it('loads download tasks via cmd_download_get_tasks and handles error', async () => {
    const task = makeTask();
    mockedInvoke.mockResolvedValueOnce([task]);

    await useDownloadStore.getState().loadTasks();
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_get_tasks');
    expect(useDownloadStore.getState().tasks['task-1']?.fileName).toBe(task.fileName);
    expect(useDownloadStore.getState().isLoadingTasks).toBe(false);

    mockedInvoke.mockRejectedValueOnce(new Error('SQLite busy'));
    await useDownloadStore.getState().loadTasks();
    expect(useDownloadStore.getState().error).toContain('SQLite busy');
    expect(useDownloadStore.getState().isLoadingTasks).toBe(false);
  });

  it('starts download via cmd_download_start and guards re-entrancy for same modelId', async () => {
    const payload: DownloadStartPayload = {
      modelId: 'qwen-2.5-coder-7b-q4_k_m',
      downloadUrl: 'https://huggingface.co/Qwen/model.gguf',
      expectedSha256: 'a'.repeat(64),
      fileName: 'model.gguf',
    };
    const started = makeTask({ status: 'allocatingDisk', downloadedBytes: 0 });
    mockedInvoke.mockResolvedValueOnce(started);

    const res = await useDownloadStore.getState().startDownload(payload);
    expect(res?.taskId).toBe('task-1');
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_start', { request: payload });
    expect(useDownloadStore.getState().tasks['task-1']?.status).toBe('allocatingDisk');

    // Re-entrancy guard when pendingStartModelId matches
    useDownloadStore.setState({ pendingStartModelId: payload.modelId });
    const blocked = await useDownloadStore.getState().startDownload(payload);
    expect(blocked).toBeNull();
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
  });

  it('pauses, resumes and cancels download with busyTaskIds re-entrancy guards', async () => {
    const initial = makeTask();
    useDownloadStore.setState({ tasks: { [initial.taskId]: initial } });

    const paused = makeTask({ status: 'paused', speedBytesPerSec: 0, etaSeconds: 0 });
    mockedInvoke.mockResolvedValueOnce(paused);
    const pauseRes = await useDownloadStore.getState().pauseDownload('task-1');
    expect(pauseRes?.status).toBe('paused');
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_pause', { taskId: 'task-1' });

    const resumed = makeTask({ status: 'downloading' });
    mockedInvoke.mockResolvedValueOnce(resumed);
    const resumeRes = await useDownloadStore.getState().resumeDownload('task-1');
    expect(resumeRes?.status).toBe('downloading');
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_resume', { taskId: 'task-1' });

    mockedInvoke.mockResolvedValueOnce(undefined);
    const cancelled = await useDownloadStore.getState().cancelDownload('task-1', true);
    expect(cancelled).toBe(true);
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_cancel', {
      taskId: 'task-1',
      deletePartFile: true,
    });
    expect(useDownloadStore.getState().tasks['task-1']?.status).toBe('cancelled');
    expect(useDownloadStore.getState().tasks['task-1']?.downloadedBytes).toBe(0);

    // Re-entrancy guards when taskId is busy
    useDownloadStore.setState({ busyTaskIds: { 'task-1': true } });
    expect(await useDownloadStore.getState().pauseDownload('task-1')).toBeNull();
    expect(await useDownloadStore.getState().resumeDownload('task-1')).toBeNull();
    expect(await useDownloadStore.getState().cancelDownload('task-1', true)).toBe(false);
    expect(mockedInvoke).toHaveBeenCalledTimes(3);
  });

  it('verifies file SHA-256 via cmd_download_verify_sha256', async () => {
    const verifyResult: Sha256VerifyResult = {
      matched: true,
      actualSha256: 'b'.repeat(64),
      expectedSha256: 'b'.repeat(64),
    };
    mockedInvoke.mockResolvedValueOnce(verifyResult);

    const res = await useDownloadStore
      .getState()
      .verifyFileSha256('C:/models/a.gguf', 'b'.repeat(64), 'task-1');
    expect(res?.matched).toBe(true);
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_verify_sha256', {
      filePath: 'C:/models/a.gguf',
      expectedSha256: 'b'.repeat(64),
      taskId: 'task-1',
    });

    mockedInvoke.mockRejectedValueOnce(new Error('File not found'));
    const failed = await useDownloadStore
      .getState()
      .verifyFileSha256('C:/missing.gguf', 'b'.repeat(64));
    expect(failed).toBeNull();
    expect(useDownloadStore.getState().error).toContain('File not found');
  });

  it('upserts task progress and clears stale hashProgress when leaving verifyingHash', () => {
    const hashPayload: HashProgressPayload = {
      taskId: 'task-1',
      bytesHashed: 500_000_000,
      totalBytes: 1_000_000_000,
      speedMbS: 420.5,
      percent: 50,
    };
    useDownloadStore.getState().upsertTaskProgress(makeTask({ status: 'verifyingHash' }));
    useDownloadStore.getState().updateHashProgress(hashPayload);
    expect(useDownloadStore.getState().hashProgress['task-1']?.speedMbS).toBe(420.5);

    useDownloadStore.getState().upsertTaskProgress(makeTask({ status: 'completed' }));
    expect(useDownloadStore.getState().tasks['task-1']?.status).toBe('completed');
    expect(useDownloadStore.getState().hashProgress['task-1']).toBeUndefined();
  });

  it('subscribes to download:progress and download:hash-progress and cleans up on unlisten()', async () => {
    const unlistenProgress = vi.fn();
    const unlistenHash = vi.fn();
    let progressHandler: ((event: { payload: DownloadTaskState }) => void) | undefined;
    let hashHandler: ((event: { payload: HashProgressPayload }) => void) | undefined;

    mockedListen
      .mockImplementationOnce(async (_name, handler) => {
        progressHandler = handler as (event: { payload: DownloadTaskState }) => void;
        return unlistenProgress;
      })
      .mockImplementationOnce(async (_name, handler) => {
        hashHandler = handler as (event: { payload: HashProgressPayload }) => void;
        return unlistenHash;
      });

    const unlisten = await useDownloadStore.getState().initDownloadEventListeners();
    expect(mockedListen).toHaveBeenCalledWith('download:progress', expect.any(Function));
    expect(mockedListen).toHaveBeenCalledWith('download:hash-progress', expect.any(Function));

    progressHandler?.({ payload: makeTask({ status: 'verifyingHash' }) });
    hashHandler?.({
      payload: {
        taskId: 'task-1',
        bytesHashed: 200,
        totalBytes: 400,
        speedMbS: 380.2,
        percent: 50,
      },
    });

    expect(useDownloadStore.getState().tasks['task-1']?.status).toBe('verifyingHash');
    expect(useDownloadStore.getState().hashProgress['task-1']?.percent).toBe(50);

    unlisten();
    expect(unlistenProgress).toHaveBeenCalledTimes(1);
    expect(unlistenHash).toHaveBeenCalledTimes(1);
  });

  it('computes selectors and formatting helpers accurately', () => {
    const tasks: Record<string, DownloadTaskState> = {
      t1: makeTask({ taskId: 't1', status: 'downloading', downloadedBytes: 500 }),
      t2: makeTask({ taskId: 't2', status: 'paused', downloadedBytes: 1200 }),
      t3: makeTask({ taskId: 't3', status: 'paused', downloadedBytes: 0 }),
      t4: makeTask({ taskId: 't4', status: 'completed', downloadedBytes: 4000 }),
    };

    expect(selectActiveDownloads(tasks).map((t) => t.taskId)).toEqual(['t1']);
    expect(selectRecoverableDownloads(tasks).map((t) => t.taskId)).toEqual(['t2']);
    expect(selectBadgeDownloadCount(tasks)).toBe(3);

    expect(formatSpeedMb(0)).toBe('0.0 МБ/с');
    expect(formatSpeedMb(10.5 * 1024 * 1024)).toBe('10.5 МБ/с');
    expect(formatEta(0)).toBe('—');
    expect(formatEta(45)).toBe('45 сек');
    expect(formatEta(125)).toBe('2 мин 05 сек');
    expect(formatEta(3665)).toBe('1 ч 01 мин');
    expect(computeDownloadPercent(50, 200)).toBe(25);
    expect(computeDownloadPercent(50, 0)).toBe(0);
    expect(
      computeChunkPercent({
        chunkIndex: 0,
        startByte: 0,
        endByte: 99,
        downloadedBytes: 50,
        isCompleted: false,
      }),
    ).toBe(50);
  });
});
