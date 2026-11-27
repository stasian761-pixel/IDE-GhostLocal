import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';

export interface RagChunkInspection {
  rowid_chunk: number;
  chunk_id: string;
  relative_path: string;
  start_line: number;
  end_line: number;
  node_type: string;
  identifier_name: string | null;
  chunk_text: string;
  vector_similarity: number;
  fts_rank: number;
  rrf_score: number;
  token_count: number;
}

export interface ContextBudgetEstimate {
  system_rules_tokens: number;
  retrieved_chunks_tokens: number;
  prompt_tokens: number;
  max_context_limit: number;
  total_prompt_tokens: number;
  usage_percentage: number;
  is_safe: boolean;
}

export interface RuleConflictItem {
  id: string;
  rule_a_id: string;
  rule_a_title: string;
  rule_b_id: string;
  rule_b_title: string;
  conflict_type: string;
  description: string;
  suggested_resolutions: string[];
  resolved: boolean;
}

interface RagInspectorState {
  inspectedChunks: RagChunkInspection[];
  contextBudget: ContextBudgetEstimate | null;
  ruleConflicts: RuleConflictItem[];
  selectedChunkIds: string[];
  isLoading: boolean;
  error: string | null;

  inspectQuery: (projectId: string, query: string, topK?: number) => Promise<void>;
  toggleChunkSelection: (projectId: string, query: string, chunkId: string) => Promise<void>;
  estimateBudget: (projectId: string, query: string, chunkIds?: string[]) => Promise<void>;
  detectConflicts: (projectId: string) => Promise<void>;
  resolveConflict: (
    projectId: string,
    conflictId: string,
    strategy: string,
    chosenRuleId?: string,
  ) => Promise<void>;
}

export const useRagInspectorStore = create<RagInspectorState>((set, get) => ({
  inspectedChunks: [],
  contextBudget: null,
  ruleConflicts: [],
  selectedChunkIds: [],
  isLoading: false,
  error: null,

  inspectQuery: async (projectId: string, query: string, topK = 10) => {
    if (!query.trim()) {
      set({ inspectedChunks: [], selectedChunkIds: [], contextBudget: null });
      return;
    }
    set({ isLoading: true, error: null });
    try {
      const chunks = await invoke<RagChunkInspection[]>('cmd_rag_inspect_query', {
        projectId,
        query,
        topK,
      });
      const selectedIds = chunks.slice(0, 3).map((c) => c.chunk_id);
      set({ inspectedChunks: chunks, selectedChunkIds: selectedIds, isLoading: false });
      await get().estimateBudget(projectId, query, selectedIds);
    } catch (err: unknown) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  toggleChunkSelection: async (projectId: string, query: string, chunkId: string) => {
    const current = get().selectedChunkIds;
    const next = current.includes(chunkId)
      ? current.filter((id) => id !== chunkId)
      : [...current, chunkId];

    set({ selectedChunkIds: next });
    await get().estimateBudget(projectId, query, next);
  },

  estimateBudget: async (projectId: string, query: string, chunkIds?: string[]) => {
    const ids = chunkIds ?? get().selectedChunkIds;
    try {
      const estimate = await invoke<ContextBudgetEstimate>('cmd_rag_estimate_context_budget', {
        projectId,
        query,
        selectedChunkIds: ids,
      });
      set({ contextBudget: estimate });
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  detectConflicts: async (projectId: string) => {
    try {
      const conflicts = await invoke<RuleConflictItem[]>('cmd_rules_detect_conflicts', {
        projectId,
      });
      set({ ruleConflicts: conflicts });
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  resolveConflict: async (
    projectId: string,
    conflictId: string,
    strategy: string,
    chosenRuleId?: string,
  ) => {
    try {
      await invoke('cmd_rules_resolve_conflict', {
        projectId,
        conflictId,
        resolutionStrategy: strategy,
        chosenRuleId,
      });
      // Mark local conflict resolved
      set((state) => ({
        ruleConflicts: state.ruleConflicts.map((c) =>
          c.id === conflictId ? { ...c, resolved: true } : c,
        ),
      }));
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },
}));
