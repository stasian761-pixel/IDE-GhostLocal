import { Channel, invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  ContextFileSnippet,
  InlinePromptRequest,
  InlineStreamChunk,
  InlineTargetRange,
} from '../core/ipc/types';

export interface InlineAgentState {
  isOpen: boolean;
  targetRange: InlineTargetRange | null;
  selectedCode: string;
  promptText: string;
  streamedResult: string;
  isGenerating: boolean;
  tokensPerSec: number;
  tokensTotal: number;
  error: string | null;
  sessionId: string | null;
  mentionedFiles: string[];
  resolvedSnippets: ContextFileSnippet[];

  openOverlay: (range: InlineTargetRange, selectedCode: string) => void;
  closeOverlay: () => void;
  setPromptText: (text: string) => void;
  addMention: (mention: string) => void;
  removeMention: (mention: string) => void;
  startGeneration: (
    projectRoot?: string,
    filePath?: string,
    prefix?: string,
    suffix?: string,
  ) => Promise<void>;
  abortGeneration: () => Promise<void>;
  applyResult: () => string;
  sendToDiffViewer: () => { original: string; modified: string };
  reset: () => void;
}

const initialState = {
  isOpen: false,
  targetRange: null,
  selectedCode: '',
  promptText: '',
  streamedResult: '',
  isGenerating: false,
  tokensPerSec: 0,
  tokensTotal: 0,
  error: null,
  sessionId: null,
  mentionedFiles: [],
  resolvedSnippets: [],
};

export const useInlineAgentStore = create<InlineAgentState>((set, get) => ({
  ...initialState,

  openOverlay: (range: InlineTargetRange, selectedCode: string) => {
    set({
      isOpen: true,
      targetRange: range,
      selectedCode,
      promptText: '',
      streamedResult: '',
      isGenerating: false,
      error: null,
      tokensPerSec: 0,
      tokensTotal: 0,
      sessionId: null,
    });
  },

  closeOverlay: () => {
    if (get().isGenerating) {
      get().abortGeneration();
    }
    set({ isOpen: false });
  },

  setPromptText: (text: string) => {
    set({ promptText: text });
  },

  addMention: (mention: string) => {
    const clean = mention.trim();
    if (!clean || get().mentionedFiles.includes(clean)) return;
    set((state) => ({ mentionedFiles: [...state.mentionedFiles, clean] }));
  },

  removeMention: (mention: string) => {
    set((state) => ({
      mentionedFiles: state.mentionedFiles.filter((m) => m !== mention),
    }));
  },

  startGeneration: async (
    projectRoot?: string,
    filePath?: string,
    prefix?: string,
    suffix?: string,
  ) => {
    const { promptText, selectedCode, mentionedFiles, isGenerating } = get();
    if (!promptText.trim() || isGenerating) return;

    set({
      isGenerating: true,
      streamedResult: '',
      error: null,
      tokensTotal: 0,
      tokensPerSec: 0,
    });

    try {
      // Resolve context files if any
      let snippets: ContextFileSnippet[] = [];
      if (projectRoot && mentionedFiles.length > 0) {
        snippets = await invoke<ContextFileSnippet[]>('cmd_inline_resolve_context_files', {
          projectRoot,
          mentions: mentionedFiles,
        });
        set({ resolvedSnippets: snippets });
      }

      const payload: InlinePromptRequest = {
        projectId: null,
        filePath: filePath || 'untitled',
        userPrompt: promptText.trim(),
        selectedCode,
        prefixContext: prefix || '',
        suffixContext: suffix || '',
        mentionedFiles,
        maxTokens: 2048,
        temperature: 0.2,
      };

      const channel = new Channel<InlineStreamChunk>();
      channel.onmessage = (chunk: InlineStreamChunk) => {
        if (chunk.isFinished) {
          set((state) => ({
            isGenerating: false,
            tokensTotal: chunk.tokensGenerated,
            tokensPerSec: chunk.tokensPerSecond || state.tokensPerSec,
          }));
        } else {
          set((state) => ({
            streamedResult: state.streamedResult + chunk.deltaText,
            tokensTotal: chunk.tokensGenerated,
            tokensPerSec: chunk.tokensPerSecond,
          }));
        }
      };

      const sessionId = await invoke<string>('cmd_inline_start_generation', {
        payload,
        channel,
      });

      set({ sessionId });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({
        isGenerating: false,
        error: `Ошибка генерации: ${message}`,
      });
    }
  },

  abortGeneration: async () => {
    const { sessionId } = get();
    if (sessionId) {
      try {
        await invoke('cmd_inline_abort_generation', { sessionId });
      } catch {
        // ignore error during abort
      }
    }
    set({ isGenerating: false });
  },

  applyResult: () => {
    const result = get().streamedResult;
    set({ isOpen: false });
    return result;
  },

  sendToDiffViewer: () => {
    const original = get().selectedCode;
    const modified = get().streamedResult;
    set({ isOpen: false });
    return { original, modified };
  },

  reset: () => {
    set(initialState);
  },
}));
