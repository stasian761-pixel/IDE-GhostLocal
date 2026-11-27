import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';

export interface SemanticSearchResult {
  rowid_chunk: number;
  chunk_id: string;
  relative_path: string;
  start_line: number;
  end_line: number;
  node_type: string;
  identifier_name: string | null;
  chunk_text: string;
  cosine_similarity: number;
  token_count: number;
}

export interface IndexingProgressEvent {
  project_id: string;
  total_files: number;
  processed_files: number;
  total_chunks: number;
  current_file: string;
  chunks_per_second: number;
  is_indexing: boolean;
  is_paused: boolean;
  is_complete: boolean;
  error_message: string | null;
}

interface VectorIndexState {
  isIndexing: boolean;
  isPaused: boolean;
  isComplete: boolean;
  progress: number; // 0..100%
  processedFiles: number;
  totalFiles: number;
  totalChunks: number;
  currentFile: string;
  chunksPerSec: number;
  error: string | null;
  searchResults: SemanticSearchResult[];
  isSearching: boolean;

  startIndexing: (projectId: string, force?: boolean) => Promise<void>;
  pauseIndexing: (projectId: string) => Promise<void>;
  resumeIndexing: (projectId: string) => Promise<void>;
  refreshStatus: (projectId: string) => Promise<void>;
  searchSemantic: (
    projectId: string,
    query: string,
    topK?: number,
    minSim?: number,
  ) => Promise<SemanticSearchResult[]>;
  clearSearch: () => void;
}

export const useVectorIndexStore = create<VectorIndexState>((set, get) => ({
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

  startIndexing: async (projectId: string, force = false) => {
    set({ isIndexing: true, isPaused: false, isComplete: false, error: null, progress: 0 });
    try {
      await invoke('cmd_indexer_start', { projectId, forceReindex: force });
      // Poll initially
      await get().refreshStatus(projectId);
    } catch (err: unknown) {
      set({
        isIndexing: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  pauseIndexing: async (projectId: string) => {
    try {
      await invoke('cmd_indexer_pause', { projectId });
      set({ isPaused: true });
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  resumeIndexing: async (projectId: string) => {
    try {
      await invoke('cmd_indexer_resume', { projectId });
      set({ isPaused: false });
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  refreshStatus: async (projectId: string) => {
    try {
      const status = await invoke<IndexingProgressEvent>('cmd_indexer_get_status', { projectId });
      const pct =
        status.total_files > 0
          ? Math.min(100, Math.round((status.processed_files / status.total_files) * 100))
          : status.is_complete
            ? 100
            : 0;

      set({
        isIndexing: status.is_indexing,
        isPaused: status.is_paused,
        isComplete: status.is_complete,
        progress: pct,
        processedFiles: status.processed_files,
        totalFiles: status.total_files,
        totalChunks: status.total_chunks,
        currentFile: status.current_file,
        chunksPerSec: status.chunks_per_second,
        error: status.error_message,
      });
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  searchSemantic: async (projectId: string, query: string, topK = 10, minSim = 0.5) => {
    if (!query.trim()) {
      set({ searchResults: [], isSearching: false });
      return [];
    }
    set({ isSearching: true, error: null });
    try {
      const results = await invoke<SemanticSearchResult[]>('cmd_indexer_semantic_search', {
        projectId,
        query,
        topK,
        minSimilarity: minSim,
      });
      set({ searchResults: results, isSearching: false });
      return results;
    } catch (err: unknown) {
      set({
        isSearching: false,
        error: err instanceof Error ? err.message : String(err),
      });
      return [];
    }
  },

  clearSearch: () => {
    set({ searchResults: [], isSearching: false });
  },
}));
