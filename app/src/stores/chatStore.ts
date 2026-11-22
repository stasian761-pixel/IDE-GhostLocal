import { Channel, invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  AgentMessage,
  PipelineStatus,
  PipelineStepUpdate,
  TestExecutionReport,
} from '../core/ipc/types';
import { useDiffViewerStore } from './diffViewerStore';
import { useWorkspaceStore } from './workspaceStore';

export interface ContextAttachment {
  id: string;
  type: 'file' | 'folder' | 'code_snippet';
  path: string;
  name: string;
  lineRange?: { start: number; end: number };
  previewText?: string;
}

export interface QuoteReference {
  messageId: string;
  authorRole: 'user' | 'coder' | 'reviewer' | 'assistant' | 'system';
  snippetText: string;
}

export interface ChatState {
  currentSessionId: string | null;
  messages: AgentMessage[];
  pipelineStatus: PipelineStatus;
  currentIteration: number;
  sidebarWidth: number;
  isSidebarOpen: boolean;
  isPairMode: boolean;
  activeTestReport: TestExecutionReport | null;
  lastPassedPatch: string | null;
  activeQuote: QuoteReference | null;
  attachedContext: ContextAttachment[];
  isLoading: boolean;
  error: string | null;

  sendMessage: (prompt: string, mentions?: string[], isPairMode?: boolean) => Promise<void>;
  abortPipeline: () => Promise<void>;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setIsPairMode: (enabled: boolean) => void;
  setQuote: (quote: QuoteReference | null) => void;
  addContextAttachment: (attachment: ContextAttachment) => void;
  removeContextAttachment: (id: string) => void;
  clearContext: () => void;
  pickFilesFromDisk: () => Promise<void>;
  pickFolderFromDisk: () => Promise<void>;
  openDiffForLastPassedRun: () => void;
  clearChat: () => void;
  reset: () => void;
}

const MIN_SIDEBAR_WIDTH = 280;
const MAX_SIDEBAR_WIDTH = 800;
const DEFAULT_SIDEBAR_WIDTH = 380;

const initialState = {
  currentSessionId: null,
  messages: [],
  pipelineStatus: 'idle' as PipelineStatus,
  currentIteration: 0,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  isSidebarOpen: true,
  isPairMode: true,
  activeTestReport: null,
  lastPassedPatch: null,
  activeQuote: null,
  attachedContext: [],
  isLoading: false,
  error: null,
};

function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

export const useChatStore = create<ChatState>((set, get) => ({
  ...initialState,

  sendMessage: async (prompt: string, mentions?: string[], overridePairMode?: boolean) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;

    const { activeQuote, attachedContext } = get();

    // Combine mentions with attached context file paths
    const attachedPaths = attachedContext.map((c) => c.path);
    const files = Array.from(new Set([...(mentions ?? []), ...attachedPaths]));

    // Build prompt with quote reference if present
    let finalPrompt = trimmed;
    if (activeQuote) {
      finalPrompt = `> [Цитата: ${activeQuote.snippetText.trim()}]\n\n${trimmed}`;
    }

    const pairMode = overridePairMode ?? get().isPairMode;
    const sessionId = get().currentSessionId || generateId();
    const userMsgId = generateId();

    const userMessage: AgentMessage = {
      id: userMsgId,
      sessionId,
      role: 'user',
      content: finalPrompt,
      timestamp: Date.now(),
      attachments: [...attachedContext],
    };

    set((state) => ({
      currentSessionId: sessionId,
      messages: [...state.messages, userMessage],
      activeQuote: null,
      attachedContext: [],
      pipelineStatus: 'coder_generating',
      currentIteration: 1,
      isLoading: true,
      error: null,
      activeTestReport: null,
    }));

    try {
      const channel = new Channel<PipelineStepUpdate>();
      let activeAssistantMsgId: string | null = null;
      let lastActiveRole: string | null = null;

      channel.onmessage = (update: PipelineStepUpdate) => {
        set((state) => {
          let updatedMessages = [...state.messages];

          // If active role changed (e.g. Coder -> Reviewer), start a new message bubble
          if (lastActiveRole && lastActiveRole !== update.activeRole) {
            activeAssistantMsgId = null;
          }
          lastActiveRole = update.activeRole;

          if (update.streamDelta) {
            if (!activeAssistantMsgId) {
              activeAssistantMsgId = generateId();
              updatedMessages.push({
                id: activeAssistantMsgId,
                sessionId,
                role: update.activeRole,
                content: update.streamDelta,
                timestamp: Date.now(),
                iteration: update.currentIteration,
                status: update.status,
                testReport: update.testReport,
                patchDiff: update.patchDiff,
              });
            } else {
              updatedMessages = updatedMessages.map((m) => {
                if (m.id === activeAssistantMsgId) {
                  return {
                    ...m,
                    content: m.content + update.streamDelta,
                    status: update.status,
                    role: update.activeRole,
                    testReport: update.testReport ?? m.testReport,
                    patchDiff: update.patchDiff ?? m.patchDiff,
                  };
                }
                return m;
              });
            }
          }

          return {
            messages: updatedMessages,
            pipelineStatus: update.status,
            currentIteration: update.currentIteration,
            activeTestReport: update.testReport ?? state.activeTestReport,
            lastPassedPatch: update.patchDiff ?? state.lastPassedPatch,
            isLoading:
              update.status === 'coder_generating' || update.status === 'reviewer_verifying',
          };
        });
      };

      const projectPath = useWorkspaceStore.getState().projectPath || undefined;

      await invoke<string>('cmd_pipeline_start', {
        sessionId,
        userPrompt: finalPrompt,
        contextFiles: files,
        isPairMode: pairMode,
        projectPath,
        channel,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set((state) => ({
        isLoading: false,
        error: message,
        pipelineStatus: 'idle',
        messages: [
          ...state.messages,
          {
            id: generateId(),
            sessionId,
            role: 'system',
            content: `Ошибка конвейера: ${message}`,
            timestamp: Date.now(),
            status: 'review_failed',
          },
        ],
      }));
    }
  },

  abortPipeline: async () => {
    const { currentSessionId } = get();
    if (currentSessionId) {
      try {
        await invoke('cmd_pipeline_abort', { sessionId: currentSessionId });
      } catch {
        // ignore abort errors
      }
    }
    set({
      isLoading: false,
      pipelineStatus: 'aborted',
    });
  },

  toggleSidebar: () => {
    set((state) => ({ isSidebarOpen: !state.isSidebarOpen }));
  },

  setSidebarWidth: (width: number) => {
    const clamped = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width));
    set({ sidebarWidth: clamped });
  },

  setIsPairMode: (enabled: boolean) => {
    set({ isPairMode: enabled });
  },

  setQuote: (quote: QuoteReference | null) => {
    set({ activeQuote: quote });
  },

  addContextAttachment: (attachment: ContextAttachment) => {
    set((state) => {
      const exists = state.attachedContext.some(
        (a) => a.id === attachment.id || (a.path === attachment.path && a.type === attachment.type),
      );
      if (exists) return state;
      return { attachedContext: [...state.attachedContext, attachment] };
    });
  },

  removeContextAttachment: (id: string) => {
    set((state) => ({
      attachedContext: state.attachedContext.filter((a) => a.id !== id),
    }));
  },

  clearContext: () => {
    set({ attachedContext: [], activeQuote: null });
  },

  pickFilesFromDisk: async () => {
    try {
      const files = await invoke<string[]>('cmd_dialog_pick_files');
      if (files && files.length > 0) {
        for (const filePath of files) {
          const fileName = filePath.split(/[/\\]/).pop() || filePath;
          get().addContextAttachment({
            id: `file-disk-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            type: 'file',
            path: filePath,
            name: fileName,
          });
        }
      }
    } catch (err) {
      console.error('Ошибка выбора файлов:', err);
    }
  },

  pickFolderFromDisk: async () => {
    try {
      const folderPath = await invoke<string | null>('cmd_dialog_pick_folder');
      if (folderPath) {
        const folderName = folderPath.split(/[/\\]/).filter(Boolean).pop() || folderPath;
        get().addContextAttachment({
          id: `folder-disk-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          type: 'folder',
          path: folderPath,
          name: folderName,
        });
      }
    } catch (err) {
      console.error('Ошибка выбора папки:', err);
    }
  },

  openDiffForLastPassedRun: () => {
    const { lastPassedPatch } = get();
    if (!lastPassedPatch) return;

    const workspaceStore = useWorkspaceStore.getState();
    const activeTab = workspaceStore.openTabs.find((t) => t.id === workspaceStore.activeTabId);
    if (!activeTab) return;

    useDiffViewerStore.getState().openDiff(
      [
        {
          filePath: activeTab.filePath,
          originalContent: activeTab.content,
          modifiedContent: lastPassedPatch,
        },
      ],
      {
        triggerSource: 'subagent_pipeline',
        promptSummary: 'Автономный конвейер «Кодер + Ревьюер» (Киллер-фича №5)',
      },
    );
  },

  clearChat: () => {
    set({
      messages: [],
      currentSessionId: null,
      pipelineStatus: 'idle',
      currentIteration: 0,
      activeTestReport: null,
      lastPassedPatch: null,
      activeQuote: null,
      attachedContext: [],
      error: null,
      isLoading: false,
    });
  },

  reset: () => {
    set({ ...initialState });
  },
}));
