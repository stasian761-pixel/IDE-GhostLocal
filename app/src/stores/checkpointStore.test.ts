import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCheckpointStore } from './checkpointStore';
import { useWorkspaceStore } from './workspaceStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

describe('useCheckpointStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCheckpointStore.getState().reset();
    useWorkspaceStore.setState({
      openTabs: [],
      loadDirectoryTree: vi.fn().mockResolvedValue(undefined),
      saveActiveFile: vi.fn().mockResolvedValue(true),
      reloadOpenTabs: vi.fn().mockResolvedValue(undefined),
      discardDirtyTabs: vi.fn(),
    });
  });

  it('initializes with default state', () => {
    const state = useCheckpointStore.getState();
    expect(state.checkpoints).toEqual([]);
    expect(state.activeCheckpoint).toBeNull();
    expect(state.isRollingBack).toBe(false);
    expect(state.conflictDialogOpen).toBe(false);
    expect(state.lastRollbackResult).toBeNull();
    expect(state.bannerVisible).toBe(false);
    expect(state.error).toBeNull();
  });

  it('fetchCheckpoints updates checkpoints list on success', async () => {
    const mockList = [
      {
        id: 'cp-1',
        message: 'First snapshot',
        triggerType: 'manual',
        totalFiles: 2,
        compressedSizeBytes: 512,
        createdAt: '2026-11-21T12:00:00Z',
      },
    ];
    vi.mocked(invoke).mockResolvedValueOnce(mockList);

    await useCheckpointStore.getState().fetchCheckpoints(10);

    expect(invoke).toHaveBeenCalledWith('cmd_checkpoint_list', { limit: 10 });
    expect(useCheckpointStore.getState().checkpoints).toEqual(mockList);
    expect(useCheckpointStore.getState().isLoading).toBe(false);
  });

  it('fetchCheckpoints sets error on failure', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('DB Lock'));

    await useCheckpointStore.getState().fetchCheckpoints();

    expect(useCheckpointStore.getState().error).toContain('DB Lock');
    expect(useCheckpointStore.getState().isLoading).toBe(false);
  });

  it('loadCheckpointDetails loads details for a specific checkpoint', async () => {
    const mockDetails = {
      id: 'cp-1',
      message: 'First snapshot',
      triggerType: 'manual',
      totalFiles: 1,
      compressedSizeBytes: 256,
      createdAt: '2026-11-21T12:00:00Z',
      files: [
        {
          id: 'cpf-1',
          checkpointId: 'cp-1',
          filePath: 'src/main.rs',
          fileHashSha256: 'abc123',
          originalSizeBytes: 100,
          compressedSizeBytes: 60,
        },
      ],
    };
    vi.mocked(invoke).mockResolvedValueOnce(mockDetails);

    await useCheckpointStore.getState().loadCheckpointDetails('cp-1');

    expect(invoke).toHaveBeenCalledWith('cmd_checkpoint_get_details', { checkpointId: 'cp-1' });
    expect(useCheckpointStore.getState().activeCheckpoint).toEqual(mockDetails);
  });

  it('createSnapshot adds new snapshot to the front of checkpoints', async () => {
    const mockDto = {
      id: 'cp-new',
      message: 'New step',
      triggerType: 'ai_step',
      totalFiles: 1,
      compressedSizeBytes: 120,
      createdAt: '2026-11-21T12:05:00Z',
    };
    vi.mocked(invoke).mockResolvedValueOnce(mockDto);

    const res = await useCheckpointStore
      .getState()
      .createSnapshot('New step', ['app.ts'], 'ai_step');

    expect(invoke).toHaveBeenCalledWith('cmd_checkpoint_create', {
      payload: {
        message: 'New step',
        triggerType: 'ai_step',
        files: ['app.ts'],
      },
    });
    expect(res).toEqual(mockDto);
    expect(useCheckpointStore.getState().checkpoints[0]).toEqual(mockDto);
  });

  it('triggerInstantRollback opens conflict dialog if tabs are dirty', async () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'tab-1',
          filePath: 'src/app.ts',
          fileName: 'app.ts',
          isDirty: true,
          content: 'dirty',
          savedContent: 'clean',
          mtimeMs: 1000,
        },
      ],
    });

    const res = await useCheckpointStore.getState().triggerInstantRollback('cp-target');

    expect(res).toBeNull();
    expect(useCheckpointStore.getState().conflictDialogOpen).toBe(true);
    expect(useCheckpointStore.getState().targetRollbackId).toBe('cp-target');
    expect(useCheckpointStore.getState().hasUnsavedChanges).toBe(true);
    expect(invoke).not.toHaveBeenCalledWith('cmd_checkpoint_rollback_instant', expect.anything());
  });

  it('triggerInstantRollback executes immediately if all tabs are clean', async () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'tab-1',
          filePath: 'src/app.ts',
          fileName: 'app.ts',
          isDirty: false,
          content: 'clean',
          savedContent: 'clean',
          mtimeMs: 1000,
        },
      ],
    });

    const mockRollbackRes = {
      success: true,
      restoredFilesCount: 3,
      elapsedMs: 24,
      safetyCheckpointId: 'cp-safety-1',
      rolledBackToCheckpointId: 'cp-target',
    };
    vi.mocked(invoke)
      .mockResolvedValueOnce(mockRollbackRes) // cmd_checkpoint_rollback_instant
      .mockResolvedValueOnce([]); // fetchCheckpoints cmd_checkpoint_list

    const res = await useCheckpointStore.getState().triggerInstantRollback('cp-target');

    expect(invoke).toHaveBeenCalledWith('cmd_checkpoint_rollback_instant', {
      targetCheckpointId: 'cp-target',
      reason: 'Ctrl+Alt+Z',
    });
    expect(res).toEqual(mockRollbackRes);
    expect(useCheckpointStore.getState().lastRollbackResult).toEqual(mockRollbackRes);
    expect(useCheckpointStore.getState().bannerVisible).toBe(true);
  });

  it('discardAndRollback closes dialog and executes rollback', async () => {
    useCheckpointStore.setState({
      conflictDialogOpen: true,
      targetRollbackId: 'cp-target-2',
      hasUnsavedChanges: true,
    });

    const mockRollbackRes = {
      success: true,
      restoredFilesCount: 2,
      elapsedMs: 35,
      safetyCheckpointId: 'cp-safety-2',
      rolledBackToCheckpointId: 'cp-target-2',
    };
    vi.mocked(invoke).mockResolvedValueOnce(mockRollbackRes).mockResolvedValueOnce([]);

    const res = await useCheckpointStore.getState().discardAndRollback();

    expect(useCheckpointStore.getState().conflictDialogOpen).toBe(false);
    expect(res).toEqual(mockRollbackRes);
    expect(useCheckpointStore.getState().lastRollbackResult).toEqual(mockRollbackRes);
    expect(useCheckpointStore.getState().bannerVisible).toBe(true);
  });

  it('discardAndRollback calls discardDirtyTabs and reloadOpenTabs on error', async () => {
    useCheckpointStore.setState({
      conflictDialogOpen: true,
      targetRollbackId: 'cp-target-err',
      hasUnsavedChanges: true,
    });

    const discardSpy = vi.fn();
    const reloadSpy = vi.fn().mockResolvedValue(undefined);
    useWorkspaceStore.setState({
      discardDirtyTabs: discardSpy,
      reloadOpenTabs: reloadSpy,
    });

    vi.mocked(invoke).mockRejectedValueOnce(new Error('No checkpoints available'));

    const res = await useCheckpointStore.getState().discardAndRollback();

    expect(res).toBeNull();
    expect(discardSpy).toHaveBeenCalled();
    expect(reloadSpy).toHaveBeenCalled();
    expect(useCheckpointStore.getState().error).toContain('No checkpoints available');
  });

  it('saveAndRollback saves active file and executes rollback', async () => {
    useCheckpointStore.setState({
      conflictDialogOpen: true,
      targetRollbackId: 'cp-target-3',
    });

    const customSaveFn = vi.fn().mockResolvedValue(undefined);

    const mockRollbackRes = {
      success: true,
      restoredFilesCount: 1,
      elapsedMs: 18,
      safetyCheckpointId: 'cp-safety-3',
      rolledBackToCheckpointId: 'cp-target-3',
    };
    vi.mocked(invoke).mockResolvedValueOnce(mockRollbackRes).mockResolvedValueOnce([]);

    const res = await useCheckpointStore.getState().saveAndRollback(customSaveFn);

    expect(customSaveFn).toHaveBeenCalled();
    expect(useCheckpointStore.getState().conflictDialogOpen).toBe(false);
    expect(res).toEqual(mockRollbackRes);
  });

  it('rollbackSingleFile calls single file IPC', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(true) // cmd_checkpoint_rollback_single_file
      .mockResolvedValueOnce([]); // fetchCheckpoints

    const success = await useCheckpointStore.getState().rollbackSingleFile('cp-1', 'src/lib.rs');

    expect(invoke).toHaveBeenCalledWith('cmd_checkpoint_rollback_single_file', {
      targetCheckpointId: 'cp-1',
      relativeFilePath: 'src/lib.rs',
    });
    expect(success).toBe(true);
  });

  it('dismissBanner and clearError update state appropriately', () => {
    useCheckpointStore.setState({ bannerVisible: true, error: 'Some error' });
    useCheckpointStore.getState().dismissBanner();
    expect(useCheckpointStore.getState().bannerVisible).toBe(false);

    useCheckpointStore.getState().clearError();
    expect(useCheckpointStore.getState().error).toBeNull();
  });

  it('initEventListener subscribes to project-rolled-back event', async () => {
    let handler: (event: { payload: unknown }) => void = () => {};
    vi.mocked(listen).mockImplementationOnce((_event, cb) => {
      handler = cb as (event: { payload: unknown }) => void;
      return Promise.resolve(() => {});
    });

    await useCheckpointStore.getState().initEventListener();

    expect(listen).toHaveBeenCalledWith('project-rolled-back', expect.any(Function));

    // Simulate event
    const eventPayload = {
      success: true,
      restoredFilesCount: 5,
      elapsedMs: 40,
      safetyCheckpointId: 'cp-safe-event',
      rolledBackToCheckpointId: 'cp-target-event',
    };
    handler({ payload: eventPayload });

    expect(useCheckpointStore.getState().lastRollbackResult).toEqual(eventPayload);
    expect(useCheckpointStore.getState().bannerVisible).toBe(true);
  });
});
