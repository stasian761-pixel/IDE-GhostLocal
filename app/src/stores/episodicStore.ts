import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';

export interface EpisodicEventDto {
  id: string;
  event_type: string;
  rule_id: string | null;
  rule_title: string | null;
  source_type: string;
  source_ref: string | null;
  details: string;
  utility_delta: number;
  created_at: string;
}

export interface EpisodicEventInput {
  event_type: string;
  rule_id?: string | null;
  rule_title?: string | null;
  source_type: string;
  source_ref?: string | null;
  details: string;
  utility_delta: number;
}

interface EpisodicState {
  events: EpisodicEventDto[];
  isLoading: boolean;
  error: string | null;
  syncStatus: string | null;

  fetchEvents: (projectId: string, limit?: number, offset?: number) => Promise<void>;
  recordEvent: (projectId: string, event: EpisodicEventInput) => Promise<void>;
  voteRule: (projectId: string, ruleId: string, isUpvote: boolean) => Promise<void>;
  syncGit: (projectId: string, commitMessage?: string) => Promise<string>;
}

export const useEpisodicStore = create<EpisodicState>((set, get) => ({
  events: [],
  isLoading: false,
  error: null,
  syncStatus: null,

  fetchEvents: async (projectId: string, limit = 50, offset = 0) => {
    set({ isLoading: true, error: null });
    try {
      const items = await invoke<EpisodicEventDto[]>('cmd_episodic_get_events', {
        projectId,
        limit,
        offset,
      });
      set({ events: items, isLoading: false });
    } catch (err: unknown) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  recordEvent: async (projectId: string, event: EpisodicEventInput) => {
    try {
      const created = await invoke<EpisodicEventDto>('cmd_episodic_record_event', {
        projectId,
        event: {
          ...event,
          rule_id: event.rule_id ?? null,
          rule_title: event.rule_title ?? null,
          source_ref: event.source_ref ?? null,
        },
      });
      set((state) => ({ events: [created, ...state.events] }));
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  voteRule: async (projectId: string, ruleId: string, isUpvote: boolean) => {
    try {
      await invoke('cmd_rules_vote', { projectId, ruleId, isUpvote });
      // Refresh episodic events
      await get().fetchEvents(projectId);
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  syncGit: async (projectId: string, commitMessage?: string) => {
    set({ syncStatus: null, error: null });
    try {
      const res = await invoke<string>('cmd_rules_sync_git', {
        projectId,
        commitMessage,
      });
      set({ syncStatus: res });
      return res;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ error: msg });
      throw new Error(msg);
    }
  },
}));
