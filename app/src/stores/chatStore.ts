import { Channel, invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  AgentChatMode,
  AgentMessage,
  ChatHistoryMessage,
  PipelineStatus,
  PipelineStepUpdate,
  TestExecutionReport,
} from '../core/ipc/types';
import { useCustomizationsStore } from './customizationsStore';
import { useDiffViewerStore } from './diffViewerStore';
import { useWorkspaceStore } from './workspaceStore';

export interface ContextAttachment {
  id: string;
  type: 'file' | 'folder' | 'code_snippet' | 'image';
  path: string;
  name: string;
  lineRange?: { start: number; end: number };
  previewText?: string;
  previewDataUrl?: string;
}

export interface QuoteReference {
  messageId: string;
  authorRole: 'user' | 'coder' | 'reviewer' | 'assistant' | 'system';
  snippetText: string;
}

export interface QueuedMessage {
  id: string;
  prompt: string;
  mentions: string[];
  attachments: ContextAttachment[];
  quotes: QuoteReference[];
  createdAt: number;
}

export interface ChatSession {
  id: string;
  title: string;
  projectPath: string | null;
  projectName: string;
  messages: AgentMessage[];
  isPinned: boolean;
  isUnread?: boolean;
  isArchived?: boolean;
  createdAt: number;
  updatedAt: number;
}

const SESSIONS_STORAGE_KEY = 'localghost_chat_sessions_v1';

function loadPersistedSessions(): ChatSession[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatSession[]) : [];
  } catch {
    return [];
  }
}

function savePersistedSessions(sessions: ChatSession[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    // Strip heavy base64 previewDataUrl before persisting to keep localStorage lightweight
    const compact = sessions.slice(0, 40).map((s) => ({
      ...s,
      messages: s.messages.map((m) => ({
        ...m,
        attachments: m.attachments?.map(({ previewDataUrl: _drop, ...rest }) => rest),
      })),
    }));
    window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore quota or storage errors in restricted environments
  }
}

function deriveSessionTitle(messages: AgentMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user');
  if (!firstUser) return 'Новый чат';
  const clean = firstUser.content
    .replace(/>\s*\[Цитата:[\s\S]*?\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'Новый чат';
  return clean.length > 46 ? `${clean.slice(0, 46)}…` : clean;
}

function buildDerivedSession(
  source: ChatSession,
  titleSuffix: string,
  sliceMessages: AgentMessage[],
): ChatSession {
  const newId = generateId();
  const now = Date.now();
  const clonedMessages: AgentMessage[] = sliceMessages.map((m) => ({
    ...m,
    id: generateId(),
    sessionId: newId,
    attachments: m.attachments ? m.attachments.map((a) => ({ ...a })) : undefined,
  }));
  return {
    id: newId,
    title: `${source.title} ${titleSuffix}`,
    projectPath: source.projectPath,
    projectName: source.projectName,
    messages: clonedMessages,
    isPinned: false,
    isUnread: false,
    isArchived: false,
    createdAt: now,
    updatedAt: now,
  };
}

export interface ChatState {
  currentSessionId: string | null;
  sessions: ChatSession[];
  draftRewindPrompt: string | null;
  messages: AgentMessage[];
  pipelineStatus: PipelineStatus;
  currentIteration: number;
  sidebarWidth: number;
  isSidebarOpen: boolean;
  isPairMode: boolean;
  chatMode: AgentChatMode;
  activeTestReport: TestExecutionReport | null;
  lastPassedPatch: string | null;
  activeQuote: QuoteReference | null;
  activeQuotes: QuoteReference[];
  attachedContext: ContextAttachment[];
  queuedMessages: QueuedMessage[];
  activeToolStatus: string | null;
  toolActivityLog: string[];
  isLoading: boolean;
  error: string | null;

  sendMessage: (
    prompt: string,
    mentions?: string[],
    isPairMode?: boolean,
    queuedContextOverride?: { attachments: ContextAttachment[]; quotes: QuoteReference[] },
  ) => Promise<void>;
  enqueueMessage: (prompt: string, mentions?: string[]) => void;
  editQueuedMessage: (id: string, nextPrompt: string) => void;
  removeQueuedMessage: (id: string) => void;
  sendQueuedMessageNow: (id: string) => Promise<void>;
  abortPipeline: () => Promise<void>;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setIsPairMode: (enabled: boolean) => void;
  setChatMode: (mode: AgentChatMode) => void;
  setQuote: (quote: QuoteReference | null) => void;
  addQuote: (quote: QuoteReference) => void;
  removeQuote: (index: number) => void;
  clearQuotes: () => void;
  addContextAttachment: (attachment: ContextAttachment) => void;
  removeContextAttachment: (id: string) => void;
  clearContext: () => void;
  pickFilesFromDisk: () => Promise<void>;
  pickFolderFromDisk: () => Promise<void>;
  openDiffForLastPassedRun: () => void;
  rewindToMessage: (messageId: string) => string | null;
  clearDraftRewindPrompt: () => void;
  createNewSession: (projectPath?: string | null, projectName?: string | null) => string;
  switchSession: (sessionId: string) => void;
  renameSession: (sessionId: string, newTitle: string) => void;
  togglePinSession: (sessionId: string) => void;
  toggleUnreadSession: (sessionId: string) => void;
  forkSession: (sessionId: string) => string | null;
  splitSession: (sessionId: string) => string | null;
  toggleArchiveSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => void;
  syncCurrentSession: () => void;
  clearChat: () => void;
  reset: () => void;
}

const MIN_SIDEBAR_WIDTH = 280;
const MAX_SIDEBAR_WIDTH = 800;
const DEFAULT_SIDEBAR_WIDTH = 380;

const initialState = {
  currentSessionId: null,
  sessions: loadPersistedSessions(),
  draftRewindPrompt: null as string | null,
  messages: [],
  pipelineStatus: 'idle' as PipelineStatus,
  currentIteration: 0,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  isSidebarOpen: true,
  isPairMode: true,
  chatMode: 'auto' as AgentChatMode,
  activeTestReport: null,
  lastPassedPatch: null,
  activeQuote: null,
  activeQuotes: [],
  attachedContext: [],
  queuedMessages: [] as QueuedMessage[],
  activeToolStatus: null as string | null,
  toolActivityLog: [] as string[],
  isLoading: false,
  error: null,
};

let activeRunSeq = 0;

function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

function normalizeSlashCommandPrompt(trimmed: string, finalPrompt: string): string {
  const slashCmdMatch = /^\/([a-zA-Z0-9_\-]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!slashCmdMatch) return finalPrompt;

  const commandName = slashCmdMatch[1];
  const existingSkill = useCustomizationsStore.getState().findSkillByCommand(commandName);
  if (!existingSkill) {
    // Unknown slash tokens (e.g. "/api упал", "/health возвращает 500") pass straight through to Rust/LLM.
    return finalPrompt;
  }
  const normalizedCmd = existingSkill.command.startsWith('/')
    ? existingSkill.command
    : `/${existingSkill.name}`;
  if (normalizedCmd !== `/${commandName}`) {
    return finalPrompt.replace(`/${commandName}`, normalizedCmd);
  }
  return finalPrompt;
}

export const useChatStore = create<ChatState>((set, get) => {
  const abortActivePipelineIfLoading = () => {
    const { isLoading, currentSessionId } = get();
    if (isLoading && currentSessionId) {
      void Promise.resolve(invoke('cmd_pipeline_abort', { sessionId: currentSessionId })).catch(
        () => {},
      );
    }
  };

  const drainNextQueuedMessage = () => {
    const pending = get().queuedMessages;
    if (pending.length === 0) return;
    const [next, ...rest] = pending;
    set({ queuedMessages: rest });
    void get().sendMessage(next.prompt, next.mentions, undefined, {
      attachments: [...next.attachments],
      quotes: [...next.quotes],
    });
  };

  return {
    ...initialState,

    sendMessage: async (
      prompt: string,
      mentions?: string[],
      overridePairMode?: boolean,
      queuedContextOverride?: { attachments: ContextAttachment[]; quotes: QuoteReference[] },
    ) => {
      if (get().isLoading) {
        get().enqueueMessage(prompt, mentions);
        return;
      }

      const { activeQuote, activeQuotes, attachedContext } = get();
      const isQueuedDispatch = Boolean(queuedContextOverride);
      const effectiveAttachments = queuedContextOverride
        ? queuedContextOverride.attachments
        : attachedContext;
      const draftResetPatch = isQueuedDispatch
        ? {}
        : {
            activeQuote: null,
            activeQuotes: [] as QuoteReference[],
            attachedContext: [] as ContextAttachment[],
          };

      const rawTrimmed = prompt.trim();
      if (!rawTrimmed && effectiveAttachments.length === 0) return;
      const trimmed =
        rawTrimmed ||
        (effectiveAttachments.some((a) => a.type === 'image')
          ? 'Проанализируй прикреплённые скриншоты.'
          : 'Проанализируй прикреплённые файлы.');

      // Combine mentions with attached context file paths
      const attachedPaths = effectiveAttachments.map((c) => c.path);
      const files = Array.from(new Set([...(mentions ?? []), ...attachedPaths]));

      // Build prompt with quote references if present
      let finalPrompt = trimmed;
      const quotesToInclude = queuedContextOverride
        ? queuedContextOverride.quotes
        : activeQuotes && activeQuotes.length > 0
          ? activeQuotes
          : activeQuote
            ? [activeQuote]
            : [];

      if (quotesToInclude.length > 0) {
        // If the prompt already embeds the quote snippet (inline placement from ChatInputArea),
        // keep it exactly where it was placed rather than prepending at the top!
        const alreadyEmbedded = quotesToInclude.some((q) =>
          finalPrompt.includes(q.snippetText.trim()),
        );
        if (!alreadyEmbedded) {
          const quoteBlocks = quotesToInclude
            .map((q) => `> [Цитата: ${q.snippetText.trim()}]`)
            .join('\n\n');
          finalPrompt = `${quoteBlocks}\n\n${trimmed}`;
        }
      }

      const pairMode = overridePairMode ?? get().isPairMode;
      const effectiveChatMode: AgentChatMode =
        overridePairMode !== undefined ? (overridePairMode ? 'pipeline' : 'chat') : get().chatMode;
      const recentHistory: ChatHistoryMessage[] = get()
        .messages.filter(
          (m): m is AgentMessage & { role: 'user' | 'assistant' } =>
            m.role === 'user' || m.role === 'assistant',
        )
        .slice(-24)
        .map((m) => ({ role: m.role, content: m.content }));
      const sessionId = get().currentSessionId || generateId();
      const userMsgId = generateId();

      finalPrompt = normalizeSlashCommandPrompt(trimmed, finalPrompt);

      const userMessage: AgentMessage = {
        id: userMsgId,
        sessionId,
        role: 'user',
        content: finalPrompt,
        timestamp: Date.now(),
        attachments: [...effectiveAttachments],
      };

      const runId = ++activeRunSeq;

      set((state) => ({
        currentSessionId: sessionId,
        messages: [...state.messages, userMessage],
        ...draftResetPatch,
        pipelineStatus: 'coder_generating',
        currentIteration: 1,
        isLoading: true,
        error: null,
        activeTestReport: null,
        activeToolStatus: null,
        toolActivityLog: [],
      }));

      try {
        const channel = new Channel<PipelineStepUpdate>();
        let activeAssistantMsgId: string | null = null;
        let lastActiveRole: string | null = null;

        channel.onmessage = (update: PipelineStepUpdate) => {
          if (runId !== activeRunSeq) return;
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

            const nextIsLoading =
              update.status === 'coder_generating' || update.status === 'reviewer_verifying';
            const trimmedExplanation = update.explanation?.trim() || null;
            const nextToolActivityLog =
              trimmedExplanation &&
              state.toolActivityLog[state.toolActivityLog.length - 1] !== trimmedExplanation
                ? [...state.toolActivityLog, trimmedExplanation]
                : state.toolActivityLog;
            const nextActiveToolStatus = nextIsLoading
              ? (trimmedExplanation ?? state.activeToolStatus)
              : null;

            return {
              messages: updatedMessages,
              pipelineStatus: update.status,
              currentIteration: update.currentIteration,
              activeTestReport: update.testReport ?? state.activeTestReport,
              lastPassedPatch: update.patchDiff ?? state.lastPassedPatch,
              activeToolStatus: nextActiveToolStatus,
              toolActivityLog: nextToolActivityLog,
              isLoading: nextIsLoading,
            };
          });
        };

        const { useAppStore } = await import('./appStore');
        const projectPath =
          useWorkspaceStore.getState().projectPath ||
          useAppStore.getState().activeProjectPath ||
          undefined;

        await invoke<string>('cmd_pipeline_start', {
          sessionId,
          userPrompt: finalPrompt,
          contextFiles: files,
          isPairMode: pairMode,
          projectPath,
          chatMode: effectiveChatMode,
          history: recentHistory,
          channel,
        });

        if (runId !== activeRunSeq || get().pipelineStatus === 'aborted') {
          return;
        }

        if (get().isLoading) {
          set({ isLoading: false, activeToolStatus: null });
        }
        get().syncCurrentSession();
        drainNextQueuedMessage();
      } catch (err) {
        if (runId !== activeRunSeq) return;
        const message = err instanceof Error ? err.message : String(err);
        set((state) => ({
          isLoading: false,
          activeToolStatus: null,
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
        get().syncCurrentSession();
        drainNextQueuedMessage();
      }
    },

    enqueueMessage: (prompt: string, mentions?: string[]) => {
      const { activeQuote, activeQuotes, attachedContext } = get();
      const trimmed = prompt.trim();
      const quotesToInclude =
        activeQuotes && activeQuotes.length > 0 ? activeQuotes : activeQuote ? [activeQuote] : [];
      if (!trimmed && attachedContext.length === 0 && quotesToInclude.length === 0) return;

      const item: QueuedMessage = {
        id: generateId(),
        prompt:
          trimmed ||
          (attachedContext.some((a) => a.type === 'image')
            ? 'Проанализируй прикреплённые скриншоты.'
            : attachedContext.length > 0
              ? 'Проанализируй прикреплённые файлы.'
              : quotesToInclude.map((q) => `> [Цитата: ${q.snippetText.trim()}]`).join('\n\n')),
        mentions: [...(mentions ?? [])],
        attachments: [...attachedContext],
        quotes: [...quotesToInclude],
        createdAt: Date.now(),
      };

      set((state) => ({
        queuedMessages: [...state.queuedMessages, item],
        attachedContext: [],
        activeQuote: null,
        activeQuotes: [],
      }));
    },

    editQueuedMessage: (id: string, nextPrompt: string) => {
      const trimmed = nextPrompt.trim();
      if (!trimmed) return;
      set((state) => ({
        queuedMessages: state.queuedMessages.map((item) =>
          item.id === id ? { ...item, prompt: trimmed } : item,
        ),
      }));
    },

    removeQueuedMessage: (id: string) => {
      set((state) => ({
        queuedMessages: state.queuedMessages.filter((item) => item.id !== id),
      }));
    },

    sendQueuedMessageNow: async (id: string) => {
      const item = get().queuedMessages.find((q) => q.id === id);
      if (!item) return;

      const targetSessionId = get().currentSessionId;

      set((state) => ({
        queuedMessages: state.queuedMessages.filter((q) => q.id !== id),
      }));

      let expectedSeq = activeRunSeq;
      if (get().isLoading) {
        expectedSeq = activeRunSeq + 1;
        await get().abortPipeline();
      }

      if (get().currentSessionId !== targetSessionId || activeRunSeq !== expectedSeq) {
        return;
      }

      await get().sendMessage(item.prompt, item.mentions, undefined, {
        attachments: [...item.attachments],
        quotes: [...item.quotes],
      });
    },

    abortPipeline: async () => {
      activeRunSeq += 1;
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
        activeToolStatus: null,
        toolActivityLog: [],
      });
      get().syncCurrentSession();
    },

    toggleSidebar: () => {
      set((state) => ({ isSidebarOpen: !state.isSidebarOpen }));
    },

    setSidebarWidth: (width: number) => {
      const clamped = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width));
      set({ sidebarWidth: clamped });
    },

    setIsPairMode: (enabled: boolean) => {
      set({ isPairMode: enabled, chatMode: enabled ? 'pipeline' : 'chat' });
    },

    setChatMode: (mode: AgentChatMode) => {
      set({
        chatMode: mode,
        isPairMode: mode !== 'chat',
      });
    },

    setQuote: (quote: QuoteReference | null) => {
      if (quote === null) {
        set({ activeQuote: null, activeQuotes: [] });
      } else {
        set((state) => {
          const existing = state.activeQuotes || [];
          const filtered = existing.filter((q) => q.snippetText !== quote.snippetText);
          const updated = [...filtered, quote];
          return {
            activeQuote: quote,
            activeQuotes: updated,
          };
        });
      }
    },

    addQuote: (quote: QuoteReference) => {
      set((state) => {
        const existing = state.activeQuotes || [];
        const filtered = existing.filter((q) => q.snippetText !== quote.snippetText);
        const updated = [...filtered, quote];
        return {
          activeQuote: quote,
          activeQuotes: updated,
        };
      });
    },

    removeQuote: (index: number) => {
      set((state) => {
        const existing = state.activeQuotes || [];
        const updated = existing.filter((_, i) => i !== index);
        return {
          activeQuotes: updated,
          activeQuote: updated.length > 0 ? updated[updated.length - 1] : null,
        };
      });
    },

    clearQuotes: () => {
      set({ activeQuote: null, activeQuotes: [] });
    },

    addContextAttachment: (attachment: ContextAttachment) => {
      set((state) => {
        const exists = state.attachedContext.some(
          (a) =>
            a.id === attachment.id || (a.path === attachment.path && a.type === attachment.type),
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
      set({ attachedContext: [], activeQuote: null, activeQuotes: [] });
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

    rewindToMessage: (messageId: string) => {
      const { messages } = get();
      const idx = messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return null;
      const targetMsg = messages[idx];
      const truncated = messages.slice(0, idx);

      // Extract any embedded quotes (`> [Цитата: ...]`) back into QuoteReference chips
      const restoredQuotes: QuoteReference[] = [];
      const quoteRe = />\s*\[Цитата:\s*([\s\S]*?)\]/g;
      let match = quoteRe.exec(targetMsg.content);
      while (match !== null) {
        const snippet = match[1]?.trim();
        if (snippet) {
          restoredQuotes.push({
            messageId: `rewind-${targetMsg.id}-${restoredQuotes.length}`,
            authorRole: 'assistant',
            snippetText: snippet,
          });
        }
        match = quoteRe.exec(targetMsg.content);
      }
      const cleanPrompt = targetMsg.content
        .replace(/>\s*\[Цитата:\s*[\s\S]*?\]/g, '')
        .replace(/^\s+|\s+$/g, '');

      const restoredAttachments = targetMsg.attachments ? [...targetMsg.attachments] : [];

      set({
        messages: truncated,
        draftRewindPrompt: cleanPrompt || targetMsg.content,
        attachedContext: restoredAttachments,
        activeQuotes: restoredQuotes,
        activeQuote: restoredQuotes.length > 0 ? restoredQuotes[restoredQuotes.length - 1] : null,
        pipelineStatus: 'idle',
        isLoading: false,
        error: null,
      });
      get().syncCurrentSession();
      return cleanPrompt || targetMsg.content;
    },

    clearDraftRewindPrompt: () => {
      set({ draftRewindPrompt: null });
    },

    syncCurrentSession: () => {
      const { currentSessionId, messages, sessions } = get();
      if (!currentSessionId || messages.length === 0) return;
      const wsPath = useWorkspaceStore.getState().projectPath || null;
      const wsName = (wsPath ? wsPath.split(/[/\\]/).filter(Boolean).pop() : null) || 'Без проекта';
      const now = Date.now();
      const existing = sessions.find((s) => s.id === currentSessionId);
      const updatedSession: ChatSession = existing
        ? {
            ...existing,
            title: existing.title === 'Новый чат' ? deriveSessionTitle(messages) : existing.title,
            projectPath: existing.projectPath || wsPath,
            projectName: existing.projectPath ? existing.projectName : wsName,
            messages,
            updatedAt: now,
          }
        : {
            id: currentSessionId,
            title: deriveSessionTitle(messages),
            projectPath: wsPath,
            projectName: wsName,
            messages,
            isPinned: false,
            createdAt: now,
            updatedAt: now,
          };

      const nextSessions = [updatedSession, ...sessions.filter((s) => s.id !== currentSessionId)];
      savePersistedSessions(nextSessions);
      set({ sessions: nextSessions });
    },

    createNewSession: (projectPath?: string | null, projectName?: string | null) => {
      abortActivePipelineIfLoading();
      get().syncCurrentSession();
      const newId = generateId();
      const wsPath = projectPath ?? useWorkspaceStore.getState().projectPath ?? null;
      const wsName =
        projectName ||
        (wsPath ? wsPath.split(/[/\\]/).filter(Boolean).pop() : null) ||
        'Без проекта';
      const now = Date.now();
      const fresh: ChatSession = {
        id: newId,
        title: 'Новый чат',
        projectPath: wsPath,
        projectName: wsName,
        messages: [],
        isPinned: false,
        createdAt: now,
        updatedAt: now,
      };
      const nextSessions = [fresh, ...get().sessions.filter((s) => s.messages.length > 0)];
      savePersistedSessions(nextSessions);
      activeRunSeq += 1;
      set({
        currentSessionId: newId,
        sessions: nextSessions,
        messages: [],
        pipelineStatus: 'idle',
        currentIteration: 0,
        activeTestReport: null,
        lastPassedPatch: null,
        activeQuote: null,
        activeQuotes: [],
        attachedContext: [],
        queuedMessages: [],
        activeToolStatus: null,
        toolActivityLog: [],
        error: null,
        isLoading: false,
      });
      return newId;
    },

    switchSession: (sessionId: string) => {
      const target = get().sessions.find((s) => s.id === sessionId);
      if (!target) return;
      abortActivePipelineIfLoading();
      get().syncCurrentSession();
      const sessions = get().sessions;
      const nextSessions = target.isUnread
        ? sessions.map((s) => (s.id === sessionId ? { ...s, isUnread: false } : s))
        : sessions;
      if (target.isUnread) {
        savePersistedSessions(nextSessions);
      }
      activeRunSeq += 1;
      set({
        currentSessionId: target.id,
        sessions: nextSessions,
        messages: [...target.messages],
        pipelineStatus: 'idle',
        currentIteration: 0,
        activeTestReport: null,
        lastPassedPatch: null,
        activeQuote: null,
        activeQuotes: [],
        attachedContext: [],
        queuedMessages: [],
        activeToolStatus: null,
        toolActivityLog: [],
        error: null,
        isLoading: false,
      });
    },

    renameSession: (sessionId: string, newTitle: string) => {
      const trimmed = newTitle.trim();
      if (!trimmed) return;
      const now = Date.now();
      const nextSessions = get().sessions.map((s) =>
        s.id === sessionId ? { ...s, title: trimmed, updatedAt: now } : s,
      );
      savePersistedSessions(nextSessions);
      set({ sessions: nextSessions });
    },

    togglePinSession: (sessionId: string) => {
      const now = Date.now();
      const nextSessions = get().sessions.map((s) =>
        s.id === sessionId ? { ...s, isPinned: !s.isPinned, updatedAt: now } : s,
      );
      savePersistedSessions(nextSessions);
      set({ sessions: nextSessions });
    },

    toggleUnreadSession: (sessionId: string) => {
      const now = Date.now();
      const nextSessions = get().sessions.map((s) =>
        s.id === sessionId ? { ...s, isUnread: !s.isUnread, updatedAt: now } : s,
      );
      savePersistedSessions(nextSessions);
      set({ sessions: nextSessions });
    },

    forkSession: (sessionId: string) => {
      const existingSource = get().sessions.find((s) => s.id === sessionId);
      if (!existingSource) return null;
      abortActivePipelineIfLoading();
      get().syncCurrentSession();
      const source = get().sessions.find((s) => s.id === sessionId);
      if (!source) return null;
      const forked = buildDerivedSession(source, '(ветка)', source.messages);
      const nextSessions = [forked, ...get().sessions];
      savePersistedSessions(nextSessions);
      activeRunSeq += 1;
      set({
        currentSessionId: forked.id,
        sessions: nextSessions,
        messages: forked.messages,
        pipelineStatus: 'idle',
        currentIteration: 0,
        activeTestReport: null,
        lastPassedPatch: null,
        activeQuote: null,
        activeQuotes: [],
        attachedContext: [],
        queuedMessages: [],
        activeToolStatus: null,
        toolActivityLog: [],
        error: null,
        isLoading: false,
      });
      return forked.id;
    },

    splitSession: (sessionId: string) => {
      const existingSource = get().sessions.find((s) => s.id === sessionId);
      if (!existingSource) return null;
      abortActivePipelineIfLoading();
      get().syncCurrentSession();
      const source = get().sessions.find((s) => s.id === sessionId);
      if (!source) return null;
      let sliceMessages = source.messages;
      if (source.messages.length > 2) {
        let lastUserIdx = -1;
        for (let i = source.messages.length - 1; i >= 0; i -= 1) {
          if (source.messages[i].role === 'user') {
            lastUserIdx = i;
            break;
          }
        }
        if (lastUserIdx !== -1) {
          sliceMessages = source.messages.slice(lastUserIdx);
        }
      }
      const split = buildDerivedSession(source, '(часть 2)', sliceMessages);
      const nextSessions = [split, ...get().sessions];
      savePersistedSessions(nextSessions);
      activeRunSeq += 1;
      set({
        currentSessionId: split.id,
        sessions: nextSessions,
        messages: split.messages,
        pipelineStatus: 'idle',
        currentIteration: 0,
        activeTestReport: null,
        lastPassedPatch: null,
        activeQuote: null,
        activeQuotes: [],
        attachedContext: [],
        queuedMessages: [],
        activeToolStatus: null,
        toolActivityLog: [],
        error: null,
        isLoading: false,
      });
      return split.id;
    },

    toggleArchiveSession: (sessionId: string) => {
      const now = Date.now();
      const nextSessions = get().sessions.map((s) =>
        s.id === sessionId ? { ...s, isArchived: !s.isArchived, updatedAt: now } : s,
      );
      savePersistedSessions(nextSessions);
      set({ sessions: nextSessions });
    },

    deleteSession: (sessionId: string) => {
      const { currentSessionId, sessions } = get();
      if (currentSessionId === sessionId) {
        abortActivePipelineIfLoading();
      }
      const nextSessions = sessions.filter((s) => s.id !== sessionId);
      savePersistedSessions(nextSessions);
      if (currentSessionId === sessionId) {
        activeRunSeq += 1;
        set({
          sessions: nextSessions,
          currentSessionId: null,
          messages: [],
          pipelineStatus: 'idle',
          activeQuote: null,
          activeQuotes: [],
          attachedContext: [],
          queuedMessages: [],
          activeToolStatus: null,
          toolActivityLog: [],
          isLoading: false,
        });
      } else {
        set({ sessions: nextSessions });
      }
    },

    clearChat: () => {
      abortActivePipelineIfLoading();
      get().syncCurrentSession();
      activeRunSeq += 1;
      set({
        messages: [],
        currentSessionId: null,
        pipelineStatus: 'idle',
        currentIteration: 0,
        activeTestReport: null,
        lastPassedPatch: null,
        activeQuote: null,
        activeQuotes: [],
        attachedContext: [],
        queuedMessages: [],
        activeToolStatus: null,
        toolActivityLog: [],
        error: null,
        isLoading: false,
      });
    },

    reset: () => {
      activeRunSeq += 1;
      set({ ...initialState, queuedMessages: [], activeToolStatus: null, toolActivityLog: [] });
    },
  };
});
