import { Channel, invoke } from '@tauri-apps/api/core';
import {
  ArrowRight,
  Bot,
  ChevronDown,
  FileCode,
  Folder,
  GitBranch,
  MessageSquarePlus,
  Mic,
  Paperclip,
  Plus,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { ChatHistoryMessage, PipelineStepUpdate } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import type { ContextAttachment } from '../../stores/chatStore';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { MarkdownViewer } from '../customizations/MarkdownViewer';
import { ContextPillsBar } from './ContextPillsBar';
import { InlineQuoteCanvas, type InlineQuoteCanvasHandle } from './InlineQuoteCanvas';

export interface SideQuestionMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  quoteSnippet?: string;
  attachments?: ContextAttachment[];
  timestamp: number;
}

export interface SideQuestionPaneProps {
  tabId: string;
  initialQuote?: string;
  onClose: () => void;
}

function upsertAssistantMessage(
  prev: SideQuestionMessage[],
  id: string,
  content: string,
): SideQuestionMessage[] {
  if (prev.some((m) => m.id === id)) {
    return prev.map((m) => (m.id === id ? { ...m, content } : m));
  }
  return [...prev, { id, role: 'assistant', content, timestamp: Date.now() }];
}

function buildSideQuestionPrompts(
  inputText: string,
  activeQuote: string | undefined,
  serializedPrompt: string | undefined,
  canvasPrompt: string | undefined,
): { userContent: string; userQuoteSnippet: string | undefined; finalPrompt: string } {
  if (activeQuote) {
    const plainUserText = (inputText.trim() || canvasPrompt || '')
      .replace(/>\s*\[Цитата:.*?\]/g, '')
      .trim();
    const userContent = plainUserText
      ? `${plainUserText}\n\n> [Цитата]: "${activeQuote}"`
      : `> [Цитата]: "${activeQuote}"`;
    return {
      userContent,
      userQuoteSnippet: activeQuote,
      finalPrompt: `[Контекст из цитаты]: "${activeQuote}"\n[Вопрос пользователя]: ${userContent}`,
    };
  }
  const combined = serializedPrompt || canvasPrompt || inputText.trim();
  return { userContent: combined, userQuoteSnippet: undefined, finalPrompt: combined };
}

function formatPromptWithAttachments(prompt: string, attachments: ContextAttachment[]): string {
  if (attachments.length === 0) return prompt;
  const summary = attachments
    .map((a) => `${a.type === 'folder' ? '📁 Папка' : '📎 Файл'}: ${a.name} (${a.path})`)
    .join('\n');
  return `[Прикрепленный контекст]:\n${summary}\n\n${prompt}`;
}

interface SideQuestionStreamParams {
  sessionId: string;
  userPrompt: string;
  attachments: ContextAttachment[];
  projectPath: string | null;
  history: ChatHistoryMessage[];
  isSessionActive: () => boolean;
  onUpdateReply: (content: string) => void;
  onFinish: () => void;
}

async function runSideQuestionStream(p: SideQuestionStreamParams): Promise<void> {
  let accumulated = '';
  const channel = new Channel<PipelineStepUpdate>();
  channel.onmessage = (update: PipelineStepUpdate) => {
    if (!p.isSessionActive() || !update.streamDelta) return;
    accumulated += update.streamDelta;
    p.onUpdateReply(accumulated);
  };

  try {
    await invoke<string>('cmd_pipeline_start', {
      sessionId: p.sessionId,
      userPrompt: formatPromptWithAttachments(p.userPrompt, p.attachments),
      contextFiles: p.attachments.map((a) => a.path),
      isPairMode: false,
      projectPath: p.projectPath || undefined,
      chatMode: 'chat',
      history: p.history,
      channel,
    });
    if (!p.isSessionActive()) return;
    if (!accumulated.trim()) {
      p.onUpdateReply(
        '⚠️ Локальная модель не вернула ответ. Проверьте, запущен ли llama-server в настройках моделей.',
      );
    }
  } catch (err) {
    if (!p.isSessionActive()) return;
    const reason = err instanceof Error ? err.message : String(err);
    p.onUpdateReply(
      `⚠️ **Не удалось получить ответ от локальной модели (llama-server недоступен).**\n\nПричина: \`${reason}\`\n\nПроверьте статус активной модели в разделе настроек.`,
    );
  } finally {
    if (p.isSessionActive()) {
      p.onFinish();
    }
  }
}

export const SideQuestionPane: React.FC<SideQuestionPaneProps> = ({
  tabId,
  initialQuote,
  onClose,
}) => {
  const [messages, setMessages] = useState<SideQuestionMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [activeQuote, setActiveQuote] = useState<string | undefined>(initialQuote);
  const [attachedContext, setAttachedContext] = useState<ContextAttachment[]>([]);
  const [showAddContextMenu, setShowAddContextMenu] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<InlineQuoteCanvasHandle>(null);
  const activeSessionIdRef = useRef<string | null>(null);

  const activeModel = useModelRegistryStore((state) => state.activeModel);
  const modelDisplayName = activeModel?.modelName || 'Qwen2.5-Coder-7B-Instruct (Q4_K_M)';

  const activeProjectName = useAppStore((state) => state.activeProjectName);
  const gitBranch = useTelemetryStore((state) => state.gitBranch) || 'main';
  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const activeTab = openTabs.find((t) => t.id === activeTabId);

  const projectName =
    activeProjectName ||
    (projectPath ? projectPath.split(/[/\\]/).filter(Boolean).pop() : 'LocalGhost Project');

  useEffect(() => {
    if (initialQuote) {
      setActiveQuote(initialQuote);
    }
  }, [initialQuote]);

  useEffect(() => {
    if (messages.length === 0) return;
    if (typeof bottomRef.current?.scrollIntoView === 'function') {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  useEffect(() => {
    return () => {
      if (activeSessionIdRef.current) {
        const sid = activeSessionIdRef.current;
        activeSessionIdRef.current = null;
        void Promise.resolve(invoke('cmd_pipeline_abort', { sessionId: sid })).catch(() => {});
      }
    };
  }, []);

  const addAttachment = (item: ContextAttachment) => {
    setAttachedContext((prev) => {
      if (prev.some((a) => a.path === item.path)) return prev;
      return [...prev, item];
    });
  };

  const removeAttachment = (id: string) => {
    setAttachedContext((prev) => prev.filter((a) => a.id !== id));
  };

  const handlePickFiles = async () => {
    setShowAddContextMenu(false);
    try {
      const paths = await invoke<string[]>('cmd_dialog_pick_files');
      if (Array.isArray(paths)) {
        for (const p of paths) {
          const name = p.split(/[/\\]/).pop() || p;
          addAttachment({
            id: `sq-file-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            type: 'file',
            path: p,
            name,
          });
        }
      }
      canvasRef.current?.focus();
    } catch (err) {
      console.warn('Failed to pick files in SideQuestion:', err);
    }
  };

  const handlePickFolder = async () => {
    setShowAddContextMenu(false);
    try {
      const folder = await invoke<string | null>('cmd_dialog_pick_folder');
      if (folder) {
        const name = folder.split(/[/\\]/).pop() || folder;
        addAttachment({
          id: `sq-folder-${Date.now()}`,
          type: 'folder',
          path: folder,
          name,
        });
      }
      canvasRef.current?.focus();
    } catch (err) {
      console.warn('Failed to pick folder in SideQuestion:', err);
    }
  };

  const attachActiveFile = () => {
    setShowAddContextMenu(false);
    if (activeTab) {
      addAttachment({
        id: `sq-active-${Date.now()}`,
        type: 'file',
        path: activeTab.filePath,
        name: activeTab.fileName,
      });
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    const jsonStr = e.dataTransfer.getData('application/json');
    if (jsonStr) {
      try {
        const data = JSON.parse(jsonStr);
        if (data?.path) {
          addAttachment({
            id: `sq-ctx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            type: data.isDir ? 'folder' : 'file',
            path: data.path,
            name: data.name || data.path.split(/[/\\]/).pop() || 'item',
          });
          return;
        }
      } catch {
        // continue
      }
    }

    const plain = e.dataTransfer.getData('text/plain');
    if (plain?.trim()) {
      const trimmed = plain.trim();
      addAttachment({
        id: `sq-ctx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        type: 'file',
        path: trimmed,
        name: trimmed.split(/[/\\]/).pop() || trimmed,
      });
    }
  };

  const handleSend = async (serializedPrompt?: string) => {
    const canvasPrompt = canvasRef.current?.getSerializedPrompt();
    const { userContent, userQuoteSnippet, finalPrompt } = buildSideQuestionPrompts(
      inputText,
      activeQuote,
      serializedPrompt,
      canvasPrompt,
    );
    if ((!userContent && attachedContext.length === 0 && !activeQuote) || isGenerating) return;

    const currentAttachments = [...attachedContext];
    const history: ChatHistoryMessage[] = messages
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));
    const userMsg: SideQuestionMessage = {
      id: `sq-user-${Date.now()}`,
      role: 'user',
      content: userContent || 'Запрос контекста',
      quoteSnippet: userQuoteSnippet,
      attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);
    canvasRef.current?.clear();
    setInputText('');
    setActiveQuote(undefined);
    setAttachedContext([]);
    setShowAddContextMenu(false);
    setIsGenerating(true);

    const sideSessionId = `side-question-${tabId}-${Date.now()}`;
    const assistantMsgId = `sq-agent-${Date.now()}`;
    activeSessionIdRef.current = sideSessionId;

    await runSideQuestionStream({
      sessionId: sideSessionId,
      userPrompt: finalPrompt,
      attachments: currentAttachments,
      projectPath,
      history,
      isSessionActive: () => activeSessionIdRef.current === sideSessionId,
      onUpdateReply: (content) =>
        setMessages((prev) => upsertAssistantMessage(prev, assistantMsgId, content)),
      onFinish: () => {
        activeSessionIdRef.current = null;
        setIsGenerating(false);
      },
    });
  };

  const isSendDisabled =
    (!inputText.trim() && attachedContext.length === 0 && !activeQuote) || isGenerating;

  return (
    <div
      data-testid="side-question-pane"
      data-tab-id={tabId}
      className="flex h-full w-full flex-col bg-[#0E141C] text-[#E2E8F0] select-text"
    >
      {/* Pane Header */}
      <div className="flex h-9 w-full items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-4 text-xs">
        <div className="flex items-center gap-2">
          <MessageSquarePlus className="h-4 w-4 text-[#9B77F5]" />
          <span className="font-semibold text-[#E2E8F0]">New Side Question</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть Side Question"
          title="Закрыть Side Question"
          className="flex h-6 w-6 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Conversation Thread / Center Area */}
      <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center text-xs text-[#94A3B8] select-none">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141B24] border border-[#1E293B] text-[#9B77F5] shadow-md mb-3">
              <MessageSquarePlus className="h-6 w-6" />
            </div>
            <h3 className="font-medium text-sm text-[#E2E8F0]">New Side Question</h3>
            <p className="mt-1 max-w-sm text-[#64748B]">
              Ask a side question without interrupting the main conversation
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} w-full`}
              >
                <div className="flex items-center gap-1.5 text-[11px] mb-1 px-1 text-[#94A3B8]">
                  {isUser ? (
                    <>
                      <span>Вы</span>
                      <User className="h-3 w-3 text-[#5BF0B8]" />
                    </>
                  ) : (
                    <>
                      <Bot className="h-3 w-3 text-[#9B77F5]" />
                      <span>Side Question Assistant</span>
                    </>
                  )}
                </div>

                <div
                  className={`rounded-2xl px-4 py-3 max-w-[85%] text-xs shadow-sm ${
                    isUser
                      ? 'bg-[#1E293B] border border-[#334155] text-[#E2E8F0]'
                      : 'bg-[#141B24] border border-[#1E293B] text-[#E2E8F0] w-full'
                  }`}
                >
                  {/* Quoted snippet if attached to user message */}
                  {msg.quoteSnippet && (
                    <div className="mb-2 flex items-center gap-1.5 rounded bg-[#0E141C] border border-[#334155] px-2.5 py-1 text-[11px] font-mono text-[#CBD5E1]">
                      <span className="text-[#9B77F5] font-bold">“</span>
                      <span className="truncate">{msg.quoteSnippet}</span>
                    </div>
                  )}

                  {/* Attached context pills if present */}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {msg.attachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1 rounded bg-[#0E141C] border border-[#334155] px-2 py-0.5 text-[10px] font-mono text-[#38BDF8]"
                        >
                          {att.type === 'folder' ? (
                            <Folder className="h-3 w-3 text-[#5BF0B8]" />
                          ) : (
                            <FileCode className="h-3 w-3 text-[#38BDF8]" />
                          )}
                          <span className="truncate max-w-[150px]">{att.name}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {isUser ? (
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                  ) : (
                    <MarkdownViewer content={msg.content} />
                  )}
                </div>
              </div>
            );
          })
        )}

        {isGenerating && (
          <div className="flex items-center gap-2 text-xs text-[#9B77F5] animate-pulse">
            <Sparkles className="h-4 w-4" />
            <span>Ассистент формирует ответ...</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Floating Bottom Input Container (Screenshot 3 & 4 Reference) */}
      <div className="p-4 bg-gradient-to-t from-[#0E141C] via-[#0E141C] to-transparent">
        <div className="mx-auto max-w-2xl flex flex-col gap-2">
          {/* Project & Git branch contour (Screenshot 3 Reference) */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 rounded-lg bg-[#141B24]/90 px-2.5 py-1 text-xs text-[#94A3B8] border border-[#1E293B]/80 select-none shadow-sm">
              <div className="flex items-center gap-1.5 hover:text-[#E2E8F0] transition-colors cursor-default">
                <Folder className="h-3.5 w-3.5 text-[#5BF0B8]" />
                <span className="font-medium text-[#E2E8F0]">{projectName}</span>
                <ChevronDown className="h-3 w-3 text-[#64748B]" />
              </div>
              <div className="h-3 w-px bg-[#1E293B]" />
              <div className="flex items-center gap-1.5 hover:text-[#E2E8F0] transition-colors cursor-default">
                <GitBranch className="h-3.5 w-3.5 text-[#38BDF8]" />
                <span className="font-mono text-[#CBD5E1]">{gitBranch}</span>
                <ChevronDown className="h-3 w-3 text-[#64748B]" />
              </div>
            </div>
          </div>

          {/* Monolithic Input Capsule (Zero internal dividing lines & Zero Outlines, Screenshot 4 Reference) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            className={`agentic-input-capsule rounded-2xl border bg-[#141B24] p-3 shadow-xl transition-all flex flex-col gap-2.5 ${
              isDragOver
                ? 'border-[#5BF0B8] ring-2 ring-[#5BF0B8]/40 bg-[#141B24]/90'
                : 'border-[#1E293B] focus-within:border-[#9B77F5]/60 focus-within:ring-1 focus-within:ring-[#9B77F5]/40'
            }`}
          >
            {/* Top Context Shelf: Files Only */}
            {attachedContext.length > 0 && (
              <div
                data-testid="side-question-context-shelf"
                className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-[#1E293B]/60"
              >
                <ContextPillsBar
                  attachments={attachedContext}
                  onRemove={removeAttachment}
                  onClearAll={() => setAttachedContext([])}
                />
              </div>
            )}

            {/* Center Unified Single Text Canvas with Inline Quote & Tooltip (Screenshot 4 Reference) */}
            <div
              data-testid="prompt-canvas"
              role="presentation"
              className="w-full flex-1 min-h-[44px] flex items-center cursor-text"
              onClick={() => canvasRef.current?.focus()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  canvasRef.current?.focus();
                }
              }}
            >
              <InlineQuoteCanvas
                id="side-question-textarea"
                ref={canvasRef}
                initialQuotes={
                  initialQuote ? [{ id: 'init-sq-quote', snippetText: initialQuote }] : []
                }
                placeholder={
                  activeQuote
                    ? 'Ask a side question к цитате или опишите задачу...'
                    : 'Ask a side question without interrupting the main conversation...'
                }
                ariaLabel="Ввод Side Question"
                onSend={(serialized) => handleSend(serialized)}
                onChange={(text) => setInputText(text)}
                onQuotesChange={(quotes) => {
                  if (quotes.length > 0) {
                    setActiveQuote(quotes[0].snippetText);
                  } else {
                    setActiveQuote(undefined);
                  }
                }}
              />
            </div>

            {/* Monolithic Bottom Controls Bar (Zero dividing borders) */}
            <div className="flex items-center justify-between pt-1 border-t border-[#1E293B]/40">
              <div className="flex items-center gap-2">
                {/* Add Context Button & Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowAddContextMenu((prev) => !prev);
                    }}
                    aria-expanded={showAddContextMenu}
                    aria-haspopup="menu"
                    aria-label="Добавить контекст"
                    title="Добавить контекст (файлы, папки)"
                    className="flex h-6 w-6 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#5BF0B8] transition-colors cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>

                  {showAddContextMenu && (
                    <div
                      role="menu"
                      aria-label="Add Context Menu"
                      tabIndex={-1}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                      className="absolute bottom-full left-0 mb-1.5 w-56 rounded-xl border border-white/10 bg-[#141B24] p-1.5 shadow-2xl z-50 text-xs flex flex-col gap-1 backdrop-blur-md"
                    >
                      <div className="px-2 py-1 text-[10px] font-semibold text-[#94A3B8] uppercase tracking-wider">
                        Добавить контекст
                      </div>

                      <button
                        type="button"
                        onClick={handlePickFiles}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
                      >
                        <Paperclip className="h-3.5 w-3.5 text-[#38BDF8]" />
                        <span>📎 Files (с диска...)</span>
                      </button>

                      <button
                        type="button"
                        onClick={handlePickFolder}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
                      >
                        <Folder className="h-3.5 w-3.5 text-[#5BF0B8]" />
                        <span>📁 Folder (папка с диска...)</span>
                      </button>

                      {activeTab && (
                        <button
                          type="button"
                          onClick={attachActiveFile}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#9B77F5] cursor-pointer transition-colors"
                        >
                          <FileCode className="h-3.5 w-3.5 text-[#9B77F5]" />
                          <span className="truncate">@{activeTab.fileName}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-[#94A3B8] bg-[#0E141C] border border-[#1E293B]">
                  <span className="max-w-[180px] truncate">{modelDisplayName}</span>
                  <ChevronDown className="h-3 w-3 text-[#64748B]" />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Голосовой ввод"
                  title="Голосовой ввод"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] transition-colors cursor-pointer"
                >
                  <Mic className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => handleSend()}
                  disabled={isSendDisabled}
                  aria-label="Отправить вопрос"
                  title="Отправить вопрос"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-[#5BF0B8] text-[#0E141C] hover:bg-[#5BF0B8]/90 disabled:opacity-30 disabled:hover:bg-[#5BF0B8] transition-all shadow-sm cursor-pointer"
                >
                  <ArrowRight className="h-3.5 w-3.5 stroke-[2.5]" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
