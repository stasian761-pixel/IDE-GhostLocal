import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRagInspectorStore } from '../../stores/ragInspectorStore';
import { RagInspectorTab } from './RagInspectorTab';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('RagInspectorTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useRagInspectorStore.setState({
      inspectedChunks: [
        {
          rowid_chunk: 1,
          chunk_id: 'cid-1',
          relative_path: 'src/store.ts',
          start_line: 1,
          end_line: 25,
          node_type: 'function',
          identifier_name: 'createStore',
          chunk_text: 'export const createStore = () => {}',
          vector_similarity: 0.94,
          fts_rank: 0.82,
          rrf_score: 0.033,
          token_count: 55,
        },
      ],
      contextBudget: {
        system_rules_tokens: 450,
        retrieved_chunks_tokens: 55,
        prompt_tokens: 25,
        max_context_limit: 16384,
        total_prompt_tokens: 530,
        usage_percentage: 3.2,
        is_safe: true,
      },
      ruleConflicts: [],
      selectedChunkIds: ['cid-1'],
      isLoading: false,
      error: null,
    });
  });

  it('renders context token budget gauge correctly', () => {
    render(<RagInspectorTab projectId="test_proj" />);

    expect(screen.getByText(/Бюджет контекстного окна:/i)).toBeInTheDocument();
    expect(screen.getByText(/530 \/ 16[\s,.]?384 токенов/i)).toBeInTheDocument();
    expect(screen.getByText(/3.2% \(Безопасно\)/i)).toBeInTheDocument();
  });

  it('switches to conflicts view and displays empty state when no conflicts', () => {
    render(<RagInspectorTab projectId="test_proj" />);

    const conflictsTabBtn = screen.getByRole('button', { name: 'Вкладка Конфликты правил' });
    fireEvent.click(conflictsTabBtn);

    expect(screen.getByText('Конфликтов не обнаружено')).toBeInTheDocument();
  });
});
