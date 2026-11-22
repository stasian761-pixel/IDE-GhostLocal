import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckpointListItemDto, CheckpointStorageStatsDto } from '../core/ipc/types';
import { useTimelineStore } from './timelineStore';

const mockCheckpoints: CheckpointListItemDto[] = [
  {
    id: 'cp-1',
    message: 'Initial project snapshot',
    triggerType: 'manual',
    totalFiles: 4,
    compressedSizeBytes: 1024,
    isPinned: false,
    tags: ['v1'],
    createdAt: '2026-11-20T10:00:00Z',
  },
  {
    id: 'cp-2',
    message: 'AI code refactoring',
    triggerType: 'ai_step',
    totalFiles: 2,
    compressedSizeBytes: 512,
    isPinned: true,
    tags: ['refactor'],
    createdAt: '2026-11-20T11:00:00Z',
  },
];

const mockStats: CheckpointStorageStatsDto = {
  totalCheckpointsCount: 2,
  totalPinnedCount: 1,
  databaseFileSizeBytes: 50 * 1024 * 1024,
  checkpointsBlobSizeBytes: 10 * 1024 * 1024,
  quotaLimitBytes: 1024 * 1024 * 1024,
  storageHealth: 'normal',
};

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockImplementation(async (cmd: string, args: unknown) => {
    if (cmd === 'cmd_checkpoints_get_page') {
      const { page, pinnedOnly } = (args || {}) as {
        page?: number;
        pinnedOnly?: boolean;
      };
      if (pinnedOnly) {
        return mockCheckpoints.filter((c) => c.isPinned);
      }
      if (page === 1) return mockCheckpoints;
      return [];
    }
    if (cmd === 'cmd_checkpoints_toggle_pin') {
      const { isPinned } = (args || {}) as { isPinned?: boolean };
      return isPinned;
    }
    if (cmd === 'cmd_checkpoints_get_storage_stats') {
      return mockStats;
    }
    if (cmd === 'cmd_checkpoints_run_retention_prune') {
      return 1;
    }
    if (cmd === 'cmd_checkpoints_delete_single') {
      return true;
    }
    return null;
  }),
}));

describe('timelineStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTimelineStore.getState().reset();
  });

  it('initializes with default empty state', () => {
    const state = useTimelineStore.getState();
    expect(state.checkpoints).toEqual([]);
    expect(state.selectedCheckpointId).toBeNull();
    expect(state.searchQuery).toBe('');
    expect(state.filterTrigger).toBe('all');
    expect(state.pinnedOnly).toBe(false);
    expect(state.storageStats).toBeNull();
    expect(state.isLoading).toBe(false);
    expect(state.isPruning).toBe(false);
    expect(state.historyModalOpen).toBe(false);
  });

  it('fetchPage loads checkpoints and updates state', async () => {
    await useTimelineStore.getState().fetchPage(true);

    const state = useTimelineStore.getState();
    expect(state.checkpoints).toEqual(mockCheckpoints);
    expect(state.isLoading).toBe(false);
    expect(state.hasMore).toBe(false); // mock has 2 items (< 20)
  });

  it('setSearchQuery updates query and reloads page', async () => {
    useTimelineStore.getState().setSearchQuery('refactor');
    expect(useTimelineStore.getState().searchQuery).toBe('refactor');
  });

  it('setFilterTrigger updates trigger filter and reloads page', async () => {
    useTimelineStore.getState().setFilterTrigger('ai_step');
    expect(useTimelineStore.getState().filterTrigger).toBe('ai_step');
  });

  it('setPinnedOnly updates filter and fetches pinned checkpoints', async () => {
    useTimelineStore.getState().setPinnedOnly(true);
    await new Promise((r) => setTimeout(r, 5));

    const state = useTimelineStore.getState();
    expect(state.pinnedOnly).toBe(true);
    expect(state.checkpoints.length).toBe(1);
    expect(state.checkpoints[0].isPinned).toBe(true);
  });

  it('togglePin updates checkpoint isPinned status reactively', async () => {
    useTimelineStore.setState({ checkpoints: [...mockCheckpoints] });

    const res = await useTimelineStore.getState().togglePin('cp-1', true);
    expect(res).toBe(true);

    const updated = useTimelineStore.getState().checkpoints.find((c) => c.id === 'cp-1');
    expect(updated?.isPinned).toBe(true);
  });

  it('refreshStats loads and updates storage stats', async () => {
    await useTimelineStore.getState().refreshStats();
    expect(useTimelineStore.getState().storageStats).toEqual(mockStats);
  });

  it('runManualPrune executes prune, refetches page and updates stats', async () => {
    const freed = await useTimelineStore.getState().runManualPrune();
    expect(freed).toBe(1);
    expect(useTimelineStore.getState().isPruning).toBe(false);
    expect(useTimelineStore.getState().storageStats).toEqual(mockStats);
  });

  it('deleteCheckpoint deletes item and removes it from store', async () => {
    useTimelineStore.setState({
      checkpoints: [...mockCheckpoints],
      selectedCheckpointId: 'cp-1',
    });

    const res = await useTimelineStore.getState().deleteCheckpoint('cp-1');
    expect(res).toBe(true);

    const state = useTimelineStore.getState();
    expect(state.checkpoints.find((c) => c.id === 'cp-1')).toBeUndefined();
    expect(state.selectedCheckpointId).toBeNull();
  });

  it('selectCheckpoint updates selectedCheckpointId', () => {
    useTimelineStore.getState().selectCheckpoint('cp-2');
    expect(useTimelineStore.getState().selectedCheckpointId).toBe('cp-2');

    useTimelineStore.getState().selectCheckpoint(null);
    expect(useTimelineStore.getState().selectedCheckpointId).toBeNull();
  });

  it('setHistoryModalOpen toggles modal and loads initial data when opened', async () => {
    useTimelineStore.getState().setHistoryModalOpen(true);
    await new Promise((r) => setTimeout(r, 5));

    const state = useTimelineStore.getState();
    expect(state.historyModalOpen).toBe(true);
    expect(state.checkpoints.length).toBe(2);
    expect(state.storageStats).toEqual(mockStats);

    useTimelineStore.getState().setHistoryModalOpen(false);
    expect(useTimelineStore.getState().historyModalOpen).toBe(false);
  });

  it('clearError resets error state to null', () => {
    useTimelineStore.setState({ error: 'Some error' });
    expect(useTimelineStore.getState().error).toBe('Some error');
    useTimelineStore.getState().clearError();
    expect(useTimelineStore.getState().error).toBeNull();
  });
});
