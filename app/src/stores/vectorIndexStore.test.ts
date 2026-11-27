import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useVectorIndexStore } from './vectorIndexStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('vectorIndexStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useVectorIndexStore.setState({
      isIndexing: false,
      isPaused: false,
      isComplete: true,
      progress: 100,
      processedFiles: 0,
      totalFiles: 0,
      totalChunks: 0,
      currentFile: '',
      chunksPerSec: 0,
      error: null,
      searchResults: [],
      isSearching: false,
    });
  });

  it('initializes with default ready state', () => {
    const state = useVectorIndexStore.getState();
    expect(state.isIndexing).toBe(false);
    expect(state.progress).toBe(100);
    expect(state.searchResults).toEqual([]);
  });

  it('triggers startIndexing and updates state on success', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(undefined); // cmd_indexer_start
    vi.mocked(invoke).mockResolvedValueOnce({
      project_id: 'test_proj',
      total_files: 50,
      processed_files: 25,
      total_chunks: 120,
      current_file: 'src/app.ts',
      chunks_per_second: 15.5,
      is_indexing: true,
      is_paused: false,
      is_complete: false,
      error_message: null,
    });

    await useVectorIndexStore.getState().startIndexing('test_proj');

    expect(invoke).toHaveBeenCalledWith('cmd_indexer_start', {
      projectId: 'test_proj',
      forceReindex: false,
    });
    const state = useVectorIndexStore.getState();
    expect(state.isIndexing).toBe(true);
    expect(state.progress).toBe(50);
    expect(state.totalChunks).toBe(120);
  });

  it('handles pause and resume indexing', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    await useVectorIndexStore.getState().pauseIndexing('test_proj');
    expect(useVectorIndexStore.getState().isPaused).toBe(true);

    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    await useVectorIndexStore.getState().resumeIndexing('test_proj');
    expect(useVectorIndexStore.getState().isPaused).toBe(false);
  });

  it('executes searchSemantic and updates searchResults', async () => {
    const mockResults = [
      {
        rowid_chunk: 1,
        chunk_id: 'chunk-1',
        relative_path: 'src/index.ts',
        start_line: 1,
        end_line: 25,
        node_type: 'function',
        identifier_name: 'calculateMargin',
        chunk_text: 'export function calculateMargin() {}',
        cosine_similarity: 0.92,
        token_count: 45,
      },
    ];
    vi.mocked(invoke).mockResolvedValueOnce(mockResults);

    const res = await useVectorIndexStore.getState().searchSemantic('test_proj', 'margin');
    expect(res).toHaveLength(1);
    expect(res[0].identifier_name).toBe('calculateMargin');
    expect(useVectorIndexStore.getState().searchResults).toEqual(mockResults);
  });
});
