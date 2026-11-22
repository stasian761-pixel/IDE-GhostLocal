import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  CheckpointListItemDto,
  CheckpointStorageStatsDto,
  RetentionPolicyConfig,
} from '../core/ipc/types';

export interface TimelineState {
  checkpoints: CheckpointListItemDto[];
  selectedCheckpointId: string | null;
  searchQuery: string;
  filterTrigger: string;
  pinnedOnly: boolean;
  storageStats: CheckpointStorageStatsDto | null;
  isLoading: boolean;
  isPruning: boolean;
  page: number;
  hasMore: boolean;
  historyModalOpen: boolean;
  error: string | null;

  fetchPage: (reset?: boolean) => Promise<void>;
  setSearchQuery: (query: string) => void;
  setFilterTrigger: (trigger: string) => void;
  setPinnedOnly: (pinned: boolean) => void;
  togglePin: (id: string, isPinned: boolean) => Promise<boolean>;
  refreshStats: () => Promise<void>;
  runManualPrune: (policy?: RetentionPolicyConfig) => Promise<number>;
  deleteCheckpoint: (id: string) => Promise<boolean>;
  selectCheckpoint: (id: string | null) => void;
  setHistoryModalOpen: (open: boolean) => void;
  clearError: () => void;
  reset: () => void;
}

const PAGE_SIZE = 20;

export const useTimelineStore = create<TimelineState>((set, get) => ({
  checkpoints: [],
  selectedCheckpointId: null,
  searchQuery: '',
  filterTrigger: 'all',
  pinnedOnly: false,
  storageStats: null,
  isLoading: false,
  isPruning: false,
  page: 1,
  hasMore: true,
  historyModalOpen: false,
  error: null,

  fetchPage: async (reset = false) => {
    const currentPage = reset ? 1 : get().page;
    set({ isLoading: true, error: null });

    try {
      const { filterTrigger, searchQuery, pinnedOnly } = get();
      const list = await invoke<CheckpointListItemDto[]>('cmd_checkpoints_get_page', {
        page: currentPage,
        pageSize: PAGE_SIZE,
        filterTrigger: filterTrigger === 'all' ? null : filterTrigger,
        searchQuery: searchQuery.trim() ? searchQuery.trim() : null,
        pinnedOnly: pinnedOnly ? true : null,
      });

      const items = Array.isArray(list) ? list : [];
      set((state) => ({
        checkpoints: reset ? items : [...state.checkpoints, ...items],
        page: currentPage + 1,
        hasMore: items.length >= PAGE_SIZE,
        isLoading: false,
        error: null,
      }));
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      set({ isLoading: false });
    }
  },

  setSearchQuery: (query: string) => {
    set({ searchQuery: query });
    get().fetchPage(true);
  },

  setFilterTrigger: (trigger: string) => {
    set({ filterTrigger: trigger });
    get().fetchPage(true);
  },

  setPinnedOnly: (pinned: boolean) => {
    set({ pinnedOnly: pinned });
    get().fetchPage(true);
  },

  togglePin: async (id: string, isPinned: boolean) => {
    try {
      const res = await invoke<boolean>('cmd_checkpoints_toggle_pin', {
        checkpointId: id,
        isPinned,
      });

      set((state) => ({
        checkpoints: state.checkpoints.map((item) =>
          item.id === id ? { ...item, isPinned: res } : item,
        ),
      }));

      get().refreshStats();
      return res;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  refreshStats: async () => {
    try {
      const stats = await invoke<CheckpointStorageStatsDto>('cmd_checkpoints_get_storage_stats');
      set({ storageStats: stats });
    } catch (err) {
      console.warn('Failed to load storage stats:', err);
    }
  },

  runManualPrune: async (policy?: RetentionPolicyConfig) => {
    set({ isPruning: true, error: null });
    try {
      const freed = await invoke<number>('cmd_checkpoints_run_retention_prune', {
        policy: policy ?? null,
      });

      await get().fetchPage(true);
      await get().refreshStats();
      set({ isPruning: false });
      return freed;
    } catch (err) {
      set({
        isPruning: false,
        error: err instanceof Error ? err.message : String(err),
      });
      return 0;
    }
  },

  deleteCheckpoint: async (id: string) => {
    try {
      await invoke<boolean>('cmd_checkpoints_delete_single', {
        checkpointId: id,
      });

      set((state) => ({
        checkpoints: state.checkpoints.filter((item) => item.id !== id),
        selectedCheckpointId: state.selectedCheckpointId === id ? null : state.selectedCheckpointId,
      }));

      get().refreshStats();
      return true;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  selectCheckpoint: (id: string | null) => {
    set({ selectedCheckpointId: id });
  },

  setHistoryModalOpen: (open: boolean) => {
    set({ historyModalOpen: open });
    if (open) {
      get().fetchPage(true);
      get().refreshStats();
    }
  },

  clearError: () => {
    set({ error: null });
  },

  reset: () => {
    set({
      checkpoints: [],
      selectedCheckpointId: null,
      searchQuery: '',
      filterTrigger: 'all',
      pinnedOnly: false,
      storageStats: null,
      isLoading: false,
      isPruning: false,
      page: 1,
      hasMore: true,
      historyModalOpen: false,
      error: null,
    });
  },
}));
