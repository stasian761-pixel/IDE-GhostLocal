import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRagInspectorStore } from './ragInspectorStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('ragInspectorStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useRagInspectorStore.setState({
      inspectedChunks: [],
      contextBudget: null,
      ruleConflicts: [],
      selectedChunkIds: [],
      isLoading: false,
      error: null,
    });
  });

  it('runs inspectQuery and updates chunks and budget', async () => {
    const mockChunks = [
      {
        rowid_chunk: 1,
        chunk_id: 'cid-1',
        relative_path: 'src/store.ts',
        start_line: 1,
        end_line: 30,
        node_type: 'function',
        identifier_name: 'createStore',
        chunk_text: 'export const createStore = () => {}',
        vector_similarity: 0.95,
        fts_rank: 0.88,
        rrf_score: 0.032,
        token_count: 60,
      },
    ];

    const mockBudget = {
      system_rules_tokens: 300,
      retrieved_chunks_tokens: 60,
      prompt_tokens: 20,
      max_context_limit: 16384,
      total_prompt_tokens: 380,
      usage_percentage: 2.3,
      is_safe: true,
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockChunks); // cmd_rag_inspect_query
    vi.mocked(invoke).mockResolvedValueOnce(mockBudget); // cmd_rag_estimate_context_budget

    await useRagInspectorStore.getState().inspectQuery('test_proj', 'zustand store');

    expect(useRagInspectorStore.getState().inspectedChunks).toHaveLength(1);
    expect(useRagInspectorStore.getState().selectedChunkIds).toEqual(['cid-1']);
    expect(useRagInspectorStore.getState().contextBudget?.is_safe).toBe(true);
  });

  it('detects conflicts and resolves them', async () => {
    const mockConflicts = [
      {
        id: 'conf-1',
        rule_a_id: 'rule-1',
        rule_a_title: 'Использовать Zustand',
        rule_b_id: 'rule-2',
        rule_b_title: 'Использовать Redux',
        conflict_type: 'contradiction',
        description: 'Конфликт стейт-менеджеров',
        suggested_resolutions: ['Отключить rule-1', 'Отключить rule-2'],
        resolved: false,
      },
    ];

    vi.mocked(invoke).mockResolvedValueOnce(mockConflicts);
    await useRagInspectorStore.getState().detectConflicts('test_proj');
    expect(useRagInspectorStore.getState().ruleConflicts).toHaveLength(1);

    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    await useRagInspectorStore
      .getState()
      .resolveConflict('test_proj', 'conf-1', 'deactivate', 'rule-2');

    expect(useRagInspectorStore.getState().ruleConflicts[0].resolved).toBe(true);
  });
});
