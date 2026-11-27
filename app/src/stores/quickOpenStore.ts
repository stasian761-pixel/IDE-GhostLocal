import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type { SemanticSearchResult } from './vectorIndexStore';

export type QuickOpenMode =
  | 'files'
  | 'commands'
  | 'slash'
  | 'rag'
  | 'symbols'
  | 'line'
  | 'checkpoints';

export interface QuickOpenFileMatch {
  relative_path: string;
  file_name: string;
  score: number;
  match_indices: number[];
  is_mru: boolean;
}

export interface PaletteCommandItem {
  id: string;
  title: string;
  category: string;
  shortcut: string | null;
  description: string | null;
}

export interface PaletteAstSymbol {
  name: string;
  kind: string;
  line_number: number;
  detail: string | null;
}

export interface PaletteCheckpointItem {
  id: string;
  title: string;
  file_count: number;
  is_pinned: boolean;
  trigger_type: string;
  created_at: string;
}

interface QuickOpenState {
  isOpen: boolean;
  query: string;
  mode: QuickOpenMode;
  selectedIndex: number;

  // Results per mode
  fileResults: QuickOpenFileMatch[];
  commandResults: PaletteCommandItem[];
  symbolResults: PaletteAstSymbol[];
  checkpointResults: PaletteCheckpointItem[];
  ragResults: SemanticSearchResult[];

  isLoading: boolean;
  error: string | null;

  open: (initialPrefix?: string) => void;
  close: () => void;
  setQuery: (
    projectId: string,
    query: string,
    activeFileContent?: string,
    activeFilePath?: string,
  ) => Promise<void>;
  setSelectedIndex: (idx: number) => void;
  recordFileOpened: (filePath: string) => Promise<void>;
}

export const useQuickOpenStore = create<QuickOpenState>((set) => ({
  isOpen: false,
  query: '',
  mode: 'files',
  selectedIndex: 0,

  fileResults: [],
  commandResults: [],
  symbolResults: [],
  checkpointResults: [],
  ragResults: [],

  isLoading: false,
  error: null,

  open: (initialPrefix = '') => {
    set({
      isOpen: true,
      query: initialPrefix,
      selectedIndex: 0,
      error: null,
    });
  },

  close: () => {
    set({
      isOpen: false,
      query: '',
      selectedIndex: 0,
    });
  },

  setSelectedIndex: (idx: number) => {
    set({ selectedIndex: idx });
  },

  setQuery: async (
    projectId: string,
    query: string,
    activeFileContent = '',
    activeFilePath = '',
  ) => {
    const trimmed = query.trimStart();
    let mode: QuickOpenMode = 'files';
    let cleanQuery = query;

    if (trimmed.startsWith('>')) {
      mode = 'commands';
      cleanQuery = trimmed.slice(1).trim();
    } else if (trimmed.startsWith('/')) {
      mode = 'slash';
      cleanQuery = trimmed.slice(1).trim();
    } else if (trimmed.startsWith('?')) {
      mode = 'rag';
      cleanQuery = trimmed.slice(1).trim();
    } else if (trimmed.startsWith('@')) {
      mode = 'symbols';
      cleanQuery = trimmed.slice(1).trim();
    } else if (trimmed.startsWith(':')) {
      mode = 'line';
      cleanQuery = trimmed.slice(1).trim();
    } else if (trimmed.startsWith('#')) {
      mode = 'checkpoints';
      cleanQuery = trimmed.slice(1).trim();
    }

    set({ query, mode, selectedIndex: 0, isLoading: true, error: null });

    try {
      switch (mode) {
        case 'files': {
          const matches = await invoke<QuickOpenFileMatch[]>('cmd_quick_open_match', {
            projectId,
            query: cleanQuery,
            maxResults: 25,
          });
          set({ fileResults: matches, isLoading: false });
          break;
        }
        case 'commands':
        case 'slash': {
          const allCommands = await invoke<PaletteCommandItem[]>(
            'cmd_palette_get_available_commands',
          );
          const filtered = allCommands.filter((cmd) => {
            if (mode === 'slash') {
              return (
                cmd.category === 'Subagent' &&
                (cmd.title.toLowerCase().includes(cleanQuery.toLowerCase()) ||
                  cmd.id.toLowerCase().includes(cleanQuery.toLowerCase()))
              );
            }
            return (
              cmd.title.toLowerCase().includes(cleanQuery.toLowerCase()) ||
              cmd.category.toLowerCase().includes(cleanQuery.toLowerCase()) ||
              cmd.id.toLowerCase().includes(cleanQuery.toLowerCase())
            );
          });
          set({ commandResults: filtered, isLoading: false });
          break;
        }
        case 'symbols': {
          if (!activeFileContent) {
            set({ symbolResults: [], isLoading: false });
            return;
          }
          const allSymbols = await invoke<PaletteAstSymbol[]>('cmd_palette_get_symbols', {
            fileContent: activeFileContent,
            filePath: activeFilePath,
          });
          const filtered = cleanQuery
            ? allSymbols.filter((s) => s.name.toLowerCase().includes(cleanQuery.toLowerCase()))
            : allSymbols;
          set({ symbolResults: filtered, isLoading: false });
          break;
        }
        case 'checkpoints': {
          const list = await invoke<PaletteCheckpointItem[]>('cmd_palette_search_checkpoints', {
            projectId,
            query: cleanQuery,
            limit: 20,
          });
          set({ checkpointResults: list, isLoading: false });
          break;
        }
        case 'rag': {
          if (!cleanQuery) {
            set({ ragResults: [], isLoading: false });
            return;
          }
          const results = await invoke<SemanticSearchResult[]>('cmd_indexer_semantic_search', {
            projectId,
            query: cleanQuery,
            topK: 10,
            minSimilarity: 0.3,
          });
          set({ ragResults: results, isLoading: false });
          break;
        }
        case 'line': {
          set({ isLoading: false });
          break;
        }
      }
    } catch (err: unknown) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  recordFileOpened: async (filePath: string) => {
    try {
      await invoke('cmd_quick_open_record_opened', { filePath });
    } catch {
      // Ignored
    }
  },
}));
