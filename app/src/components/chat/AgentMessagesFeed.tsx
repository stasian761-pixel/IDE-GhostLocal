import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FileCode,
  Folder,
  GitCompare,
  Loader2,
  Quote,
  Sparkles,
  Terminal,
  ThumbsUp,
  Undo2,
  User,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { AgentMessage, TestExecutionReport } from '../../core/ipc/types';
import { saveUserMemory } from '../../core/ipc/userMemory';
import { useChatStore } from '../../stores/chatStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { MarkdownViewer } from '../customizations/MarkdownViewer';

interface AgentMessagesFeedProps {
  messages: AgentMessage[];
}

/**
 * Strips raw internal LLM tool-call XML tags (`<write_file>`, `<create_dir>`, `<delete_file>`,
 * `<read_file>`, `<list_dir>`) — including attribute-form or unclosed streaming tags — so the
 * user never sees raw XML markup or duplicated file bodies in the chat feed.
 */
export function sanitizeToolTagsForDisplay(raw: string): string {
  const hasBackendSummary = raw.includes('Выполненные действия в проекте');
  const formatPlaceholder = (rawPath: string): string => {
    if (hasBackendSummary) return '';
    const fileName = rawPath.split(/[/\\]/).pop() || rawPath;
    return `\n\n📝 *Запись файла \`${fileName}\` в проект...*\n`;
  };

  let out = raw;
  // 1. Standard closed `<write_file path="...">...</write_file>`
  out = out.replace(
    /<write_file\s+(?:path|file_path|filename)=["']([^"']+)["'][^>]*>[\s\S]*?<\/write_file>/gi,
    (_m, p: string) => formatPlaceholder(p),
  );
  // 2. Self-closing `<write_file path="..." content="..." />`
  out = out.replace(
    /<write_file\s+(?:path|file_path|filename)=["']([^"']+)["'][\s\S]*?\/>/gi,
    (_m, p: string) => formatPlaceholder(p),
  );
  // 3. Unclosed streaming or malformed `<write_file path="..." ...` up to backend summary or end
  out = out.replace(
    /<write_file\s+(?:path|file_path|filename)=["']([^"']+)["'][\s\S]*?(?=\n---\n\*\*Выполненные действия в проекте|$)/gi,
    (_m, p: string) => formatPlaceholder(p),
  );
  // 4. Surgical `<edit_file path="...">...</edit_file>` (closed or streaming)
  out = out.replace(
    /<edit_file\s+(?:path|file_path|filename)=["']([^"']+)["'][^>]*>[\s\S]*?(?:<\/edit_file>|(?=\n---\n\*\*Выполненные действия в проекте)|$)/gi,
    (_m, p: string) => formatPlaceholder(p),
  );
  // 5. Skill registration `<create_skill name="...">...</create_skill>` (closed or streaming)
  out = out.replace(
    /<create_skill\s+[^>]*name=["']([^"']+)["'][^>]*>[\s\S]*?(?:<\/create_skill>|(?=\n---\n\*\*Выполненные действия в проекте)|$)/gi,
    (_m, n: string) => (hasBackendSummary ? '' : `\n\n✨ *Создаю скилл \`/${n}\`...*\n`),
  );
  // 5b. Autonomous memory tags `<remember .../>` (strip self-closing first!) and `<remember ...>...</remember>`
  // Attribute-safe group handles `>` inside quoted attribute values (e.g. `rule="Code -> Test -> Docs"`).
  out = out.replace(/<remember\s+(?:"[^"]*"|'[^']*'|[^>"'])*?\/>/gi, '');
  out = out.replace(
    /<remember\s+(?:"[^"]*"|'[^']*'|[^>"'/]|\/+[^>"'/])*>[\s\S]*?<\/remember>/gi,
    '',
  );
  out = out.replace(/<remember\s+(?:"[^"]*"|'[^']*'|[^>"'])*>/gi, '');
  // 6. Other internal tool tags
  out = out.replace(
    /<(?:create_dir|delete_file|delete_dir|remove_file|remove_dir|move_file|rename_file|read_file|read_file_lines|grep_search|list_dir|ssh_exec|web_search|web_fetch|run_command)\s+[^>]*\/?>/gi,
    '',
  );

  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Renders user prompt content with Antigravity-style inline chips for
 * slash commands (`/skill-creator` -> `[<>] skill-creator`) and
 * quotes (`> [Цитата: ...]` -> `[“ ...]`), matching `InlineQuoteCanvas` 1-to-1.
 */
export function renderUserPromptWithChips(content: string): React.ReactNode {
  // Match either `> [Цитата: ...]` / `[Цитата: ...]` OR standalone `/command-name` preceded by start/whitespace
  const tokenRegex =
    /(?:>\s*)?\[Цитата:\s*([^\]]+)\]|(^|\s)(\/[a-zA-Z0-9][a-zA-Z0-9_-]{1,40})(?=\s|$|[.,!?;:])/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(content);

  while (match !== null) {
    const matchStart = match.index;
    const fullMatch = match[0];
    const quoteText = match[1];
    const leadingSpace = match[2] ?? '';
    const slashCommand = match[3];

    if (matchStart > lastIndex) {
      parts.push(content.slice(lastIndex, matchStart));
    }

    if (quoteText !== undefined) {
      const cleanQuote = quoteText.trim();
      const shortLabel =
        cleanQuote.length > 28 ? `${cleanQuote.slice(0, 28).trimEnd()}...` : cleanQuote;
      parts.push(
        <span
          key={`quote-${matchStart}`}
          data-testid="chat-quote-chip"
          title={cleanQuote}
          className="inline-flex items-center gap-1 mx-0.5 px-1.5 py-0.5 rounded-md bg-[#38BDF8]/15 text-[#38BDF8] text-xs font-sans font-medium align-baseline select-none border border-[#38BDF8]/25"
        >
          <span className="font-serif text-sm leading-none opacity-85">“</span>
          <span>{shortLabel}</span>
        </span>,
      );
    } else if (slashCommand) {
      if (leadingSpace) {
        parts.push(leadingSpace);
      }
      const label = slashCommand.slice(1);
      parts.push(
        <span
          key={`cmd-${matchStart}`}
          data-testid="chat-command-chip"
          title={`Команда: ${slashCommand}`}
          className="inline-flex items-center gap-1 mx-0.5 px-1.5 py-0.5 rounded-md bg-[#38BDF8]/15 text-[#38BDF8] text-xs font-sans font-medium align-baseline select-none border border-[#38BDF8]/25"
        >
          <span className="inline-flex items-center justify-center rounded border border-current/40 px-0.5 text-[9px] font-mono font-bold leading-tight opacity-85">
            &lt;&gt;
          </span>
          <span>{label}</span>
        </span>,
      );
    } else {
      parts.push(fullMatch);
    }

    lastIndex = matchStart + fullMatch.length;
    match = tokenRegex.exec(content);
  }

  if (lastIndex < content.length) {
    parts.push(content.slice(lastIndex));
  }

  return parts.length > 0 ? parts : content;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'только что';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}м назад`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}ч назад`;
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatExactClock(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const AgentMessagesFeed: React.FC<AgentMessagesFeedProps> = ({ messages }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const openDiffForLastPassedRun = useChatStore((state) => state.openDiffForLastPassedRun);
  const setQuote = useChatStore((state) => state.setQuote);
  const rewindToMessage = useChatStore((state) => state.rewindToMessage);
  const isLoading = useChatStore((state) => state.isLoading);
  const pipelineStatus = useChatStore((state) => state.pipelineStatus);
  const activeToolStatus = useChatStore((state) => state.activeToolStatus);
  const toolActivityLog = useChatStore((state) => state.toolActivityLog);

  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [savedMemoryMsgIds, setSavedMemoryMsgIds] = useState<Record<string, boolean>>({});
  const [savingMemoryMsgId, setSavingMemoryMsgId] = useState<string | null>(null);
  const [hoveredCheckpointIdx, setHoveredCheckpointIdx] = useState<number | null>(null);
  const [activeCheckpointId, setActiveCheckpointId] = useState<string | null>(null);
  // Track open/collapsed state for "Worked for Xs" sections
  const [collapsedTurns, setCollapsedTurns] = useState<Record<string, boolean>>({});
  // Track open/collapsed state for assistant <think> reasoning spoilers (collapsed by default)
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});
  // Antigravity-style auto-follow: stays pinned to bottom during streaming;
  // pauses ONLY when the user actively scrolls upward (wheel / scrollbar drag / touch).
  const autoFollowRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const isProgrammaticScrollRef = useRef(false);
  const prevMsgCountRef = useRef(messages.length);
  // Floating text selection popover (Screenshot 2: Quote Ctrl+L | Side Question Ctrl+E)
  const [selectionPopup, setSelectionPopup] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);

  const handleQuoteText = useCallback(
    (text: string) => {
      const snippet = text.length > 300 ? `${text.slice(0, 300)}...` : text;
      setQuote({
        messageId: `sel-${Date.now()}`,
        authorRole: 'assistant',
        snippetText: snippet,
      });
      setSelectionPopup(null);
      window.getSelection()?.removeAllRanges();
      const textarea = document.querySelector<HTMLTextAreaElement>('#chat-prompt-textarea');
      textarea?.focus();
    },
    [setQuote],
  );

  const handleSideQuestionText = useCallback((text: string) => {
    const snippet = text.length > 500 ? `${text.slice(0, 500)}...` : text;
    useWorkspaceStore.getState().openSideQuestion(snippet);
    setSelectionPopup(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  const handleSelectionCheck = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      setSelectionPopup(null);
      return;
    }
    const text = selection.toString().trim();
    if (!text || !containerRef.current) {
      setSelectionPopup(null);
      return;
    }

    try {
      const range = selection.getRangeAt(0);
      if (!containerRef.current.contains(range.commonAncestorContainer)) {
        setSelectionPopup(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      const containerRect = containerRef.current.getBoundingClientRect();

      setSelectionPopup({
        text,
        x: Math.max(10, Math.min(containerRect.width - 240, rect.right - containerRect.left - 100)),
        y: Math.max(10, rect.bottom - containerRect.top + containerRef.current.scrollTop + 6),
      });
    } catch {
      setSelectionPopup(null);
    }
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      if (!isCtrlOrMeta) return;

      const isKeyL =
        e.code === 'KeyL' || e.key === 'l' || e.key === 'L' || e.key === 'д' || e.key === 'Д';
      const isKeyE =
        e.code === 'KeyE' || e.key === 'e' || e.key === 'E' || e.key === 'у' || e.key === 'У';

      if (isKeyL) {
        const text = selectionPopup?.text || window.getSelection()?.toString().trim();
        if (text) {
          e.preventDefault();
          handleQuoteText(text);
        }
      } else if (isKeyE) {
        const text = selectionPopup?.text || window.getSelection()?.toString().trim();
        if (text) {
          e.preventDefault();
          handleSideQuestionText(text);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleQuoteText, handleSideQuestionText, selectionPopup]);

  const handleQuoteMessage = (msg: AgentMessage) => {
    const snippet = msg.content.length > 200 ? `${msg.content.slice(0, 200)}...` : msg.content;
    setQuote({
      messageId: msg.id,
      authorRole: msg.role as 'user' | 'coder' | 'reviewer' | 'assistant' | 'system',
      snippetText: snippet,
    });
    const textarea = document.querySelector<HTMLTextAreaElement>('#chat-prompt-textarea');
    textarea?.focus();
  };

  const toggleTurnExpanded = (turnId: string) => {
    setCollapsedTurns((prev) => ({
      ...prev,
      [turnId]: !prev[turnId],
    }));
  };

  const toggleThinkingExpanded = (msgId: string) => {
    setExpandedThinking((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  };

  const handleContainerWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY < 0) {
      autoFollowRef.current = false;
    }
  }, []);

  const handleContainerScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;

    if (isProgrammaticScrollRef.current) {
      lastScrollTopRef.current = el.scrollTop;
      return;
    }

    const currentTop = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - currentTop - el.clientHeight;

    // User manually scrolled UP -> pause auto-follow
    if (currentTop < lastScrollTopRef.current - 4) {
      autoFollowRef.current = false;
    } else if (distanceFromBottom <= 24) {
      // User scrolled back down to the bottom -> resume auto-follow
      autoFollowRef.current = true;
    }

    lastScrollTopRef.current = currentTop;
  }, []);

  const lastMessageLen = messages.length > 0 ? messages[messages.length - 1].content.length : 0;

  const scrollToBottomNow = useCallback((smooth: boolean) => {
    const el = containerRef.current;
    if (el && el.scrollHeight > el.clientHeight) {
      isProgrammaticScrollRef.current = true;
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => {
          isProgrammaticScrollRef.current = false;
        });
      } else {
        isProgrammaticScrollRef.current = false;
      }
    } else if (typeof bottomRef.current?.scrollIntoView === 'function') {
      bottomRef.current.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
    }
  }, []);

  useEffect(() => {
    if (messages.length === 0 || lastMessageLen < 0) return;

    const isNewMessage = messages.length !== prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;

    if (isNewMessage) {
      autoFollowRef.current = true;
    }

    if (!autoFollowRef.current) return;
    scrollToBottomNow(isNewMessage);
  }, [messages.length, lastMessageLen, scrollToBottomNow]);

  const handleCopyPrompt = useCallback((msg: AgentMessage) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(msg.content);
    }
    setCopiedMsgId(msg.id);
    setTimeout(() => {
      setCopiedMsgId((prev) => (prev === msg.id ? null : prev));
    }, 1500);
  }, []);

  const handleRewindToPrompt = useCallback(
    (msg: AgentMessage) => {
      rewindToMessage(msg.id);
    },
    [rewindToMessage],
  );

  const handleSavePositiveExperience = useCallback(
    async (msg: AgentMessage, msgIndex: number, cleanReply: string) => {
      if (savedMemoryMsgIds[msg.id] || savingMemoryMsgId === msg.id) return;

      const prevUserMsg = [...messages.slice(0, msgIndex)].reverse().find((m) => m.role === 'user');
      const userPrompt = prevUserMsg?.content.trim() || 'Общий диалог';
      const triggerContext = userPrompt.slice(0, 100);
      const behaviorRule = `Удачный ответ на запрос: ${userPrompt.slice(0, 160)}`;
      const exampleResponse = cleanReply.trim().slice(0, 360);

      setSavingMemoryMsgId(msg.id);
      try {
        await saveUserMemory({
          kind: 'positive_experience',
          triggerContext,
          behaviorRule,
          exampleResponse,
        });
        setSavedMemoryMsgIds((prev) => ({ ...prev, [msg.id]: true }));
        toast.success('Удачный опыт сохранён в глобальную память агента');
      } catch {
        toast.error('Не удалось сохранить удачный опыт в память');
      } finally {
        setSavingMemoryMsgId((prev) => (prev === msg.id ? null : prev));
      }
    },
    [messages, savedMemoryMsgIds, savingMemoryMsgId],
  );

  const scrollToCheckpoint = useCallback((msgId: string) => {
    setActiveCheckpointId(msgId);
    const el = containerRef.current?.querySelector<HTMLElement>(`[data-checkpoint-id="${msgId}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  if (messages.length === 0 && !isLoading && pipelineStatus !== 'coder_generating') {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[#94A3B8] select-none">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141B24] border border-[#1E293B] text-[#9B77F5] shadow-md mb-3">
          <Bot className="h-6 w-6" />
        </div>
        <h3 className="font-semibold text-sm text-[#E2E8F0]">Локальный AI-ассистент</h3>
        <p className="mt-1 max-w-xs text-[#64748B]">
          Общайтесь в обычном чате или опишите задачу — конвейер «Кодер + Ревьюер» подключится
          автоматически, когда понадобится писать код.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-1.5 text-[11px]">
          <span className="rounded bg-[#141B24] border border-[#1E293B] px-2 py-0.5 text-[#94A3B8]">
            @file — контекст файла
          </span>
          <span className="rounded bg-[#141B24] border border-[#1E293B] px-2 py-0.5 text-[#5BF0B8]">
            Ctrl+J — скрыть панель
          </span>
        </div>
      </div>
    );
  }

  const renderTestReportCard = (report: TestExecutionReport, msgId: string) => {
    const isExpanded = expandedReportId === msgId;
    const isSuccess = report.failedTests === 0;

    return (
      <div
        className={`mt-1.5 rounded-lg border p-2 text-xs font-mono ${
          isSuccess
            ? 'border-[#5BF0B8]/30 bg-[#123B2E]/40 text-[#5BF0B8]'
            : 'border-[#F87171]/30 bg-[#4A1D24]/40 text-[#F87171]'
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-sans font-medium text-xs">
            {isSuccess ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-[#5BF0B8]" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 text-[#F87171]" />
            )}
            <span>
              Результаты тестов: {report.passedTests}/{report.totalTests} пройдено
            </span>
          </div>
          <span className="text-[10px] text-[#94A3B8]">{report.executionTimeMs} мс</span>
        </div>

        {report.errorStackSummary && (
          <div className="mt-1.5 text-[11px] text-[#FCA5A5] whitespace-pre-wrap font-mono bg-[#0E141C]/80 rounded p-1.5 border border-[#F87171]/20">
            {report.errorStackSummary}
          </div>
        )}

        {report.rawStdout && (
          <div className="mt-1.5">
            <button
              type="button"
              onClick={() => setExpandedReportId(isExpanded ? null : msgId)}
              className="text-[10px] text-[#94A3B8] hover:text-[#E2E8F0] underline cursor-pointer"
            >
              {isExpanded ? 'Скрыть вывод консоли' : 'Показать сырой вывод тестов'}
            </button>
            {isExpanded && (
              <pre className="mt-1 max-h-40 overflow-y-auto rounded bg-[#0E141C] p-2 text-[10px] text-[#94A3B8] whitespace-pre-wrap font-mono">
                {report.rawStdout}
                {report.rawStderr && `\n--- STDERR ---\n${report.rawStderr}`}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  };

  // Build Antigravity-style user turn checkpoints (each user message + paired assistant summary)
  const checkpoints = messages
    .map((m, idx) => ({ msg: m, idx }))
    .filter((entry) => entry.msg.role === 'user')
    .map((entry, cpIndex) => {
      const nextAssistant = messages
        .slice(entry.idx + 1)
        .find((m) => m.role === 'assistant' || m.role === 'coder');
      const rawReply = nextAssistant ? sanitizeToolTagsForDisplay(nextAssistant.content) : '';
      const replyPreview = rawReply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      return {
        id: entry.msg.id,
        stepNumber: cpIndex + 1,
        prompt: entry.msg.content,
        replyPreview: replyPreview.slice(0, 140),
        timestamp: entry.msg.timestamp,
      };
    });

  return (
    <div className="flex flex-1 min-h-0">
      {/* Antigravity-style Floating Left-Edge Checkpoint Minimap Rail (no border, docked to canvas left edge) */}
      {checkpoints.length > 0 && (
        <nav
          aria-label="Навигация по контрольным точкам диалога"
          className="absolute left-2.5 top-1/2 -translate-y-1/2 z-30 flex flex-col items-center justify-center gap-1.5 py-2 select-none"
        >
          {checkpoints.map((cp, i) => {
            const isActive =
              activeCheckpointId === cp.id || (!activeCheckpointId && i === checkpoints.length - 1);
            const isOlderCompact = checkpoints.length > 8 && i < checkpoints.length - 8;
            return (
              <div
                key={cp.id}
                className="relative flex items-center justify-center"
                onMouseEnter={() => setHoveredCheckpointIdx(i)}
                onMouseLeave={() => setHoveredCheckpointIdx((prev) => (prev === i ? null : prev))}
              >
                <button
                  type="button"
                  onClick={() => scrollToCheckpoint(cp.id)}
                  aria-label={`Перейти к шагу ${cp.stepNumber}: ${cp.prompt.slice(0, 40)}`}
                  className={`rounded-full transition-all cursor-pointer ${
                    isActive
                      ? 'h-2 w-2 bg-[var(--foreground)]/80 shadow-xs scale-110'
                      : isOlderCompact
                        ? 'h-2.5 w-1 bg-[var(--muted-foreground)]/30 hover:bg-[var(--foreground)]/60'
                        : 'h-1.5 w-1.5 bg-[var(--muted-foreground)]/35 hover:bg-[var(--foreground)]/70 hover:scale-125'
                  }`}
                />
                {hoveredCheckpointIdx === i && (
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 z-50 w-64 rounded-xl border border-[var(--border)] bg-[var(--card)]/95 p-3 shadow-xl backdrop-blur-md text-left"
                  >
                    <div className="text-xs font-semibold text-[var(--foreground)] line-clamp-2 leading-snug">
                      {cp.prompt}
                    </div>
                    {cp.replyPreview && (
                      <div className="mt-1.5 text-[11px] text-[var(--muted-foreground)] line-clamp-3 leading-relaxed">
                        {cp.replyPreview}
                      </div>
                    )}
                    <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-[var(--muted-foreground)]/80 border-t border-[var(--border)]/60 pt-1.5">
                      <span>
                        Шаг {cp.stepNumber} из {checkpoints.length}
                      </span>
                      <span>{formatExactClock(cp.timestamp)}</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      )}

      <div
        ref={containerRef}
        role="feed"
        aria-label="Лента сообщений субагентов"
        onWheel={handleContainerWheel}
        onScroll={handleContainerScroll}
        onMouseUp={handleSelectionCheck}
        onKeyUp={handleSelectionCheck}
        className="relative flex-1 overflow-y-auto px-4 py-4 space-y-4 select-text text-xs"
      >
        {messages.map((msg, index) => {
          const isUser = msg.role === 'user';
          const isCoder = msg.role === 'coder';
          const isReviewer = msg.role === 'reviewer';
          const isAssistantOrSystem = msg.role === 'system' || (!isUser && !isCoder && !isReviewer);

          // Turn key for collapsing assistant steps
          const turnKey = `turn-${msg.sessionId}-${index}`;
          // Default: expanded if active/latest or has test report/patch
          const isStepExpanded = collapsedTurns[turnKey] ?? true;

          // Extract thinking cleanly: always split on the LAST `</think>` so even if the model
          // quotes `<think>...</think>` inside its own thoughts (or omits opening `<think>`),
          // zero internal thinking text or stray `</think>` tags can ever leak into the visible reply!
          let mainContent = msg.content;
          let thinkingContent: string | null = null;
          let isThinkingStreaming = false;
          const lastCloseIdx = msg.content.lastIndexOf('</think>');
          const firstOpenIdx = msg.content.indexOf('<think>');
          if (lastCloseIdx !== -1) {
            const rawThought = msg.content.slice(0, lastCloseIdx);
            thinkingContent = rawThought.replace(/<\/?think>/gi, '').trim();
            mainContent = msg.content.slice(lastCloseIdx + '</think>'.length).trim();
          } else if (firstOpenIdx !== -1) {
            isThinkingStreaming = true;
            thinkingContent = msg.content.slice(firstOpenIdx + '<think>'.length).trim();
            mainContent = msg.content.slice(0, firstOpenIdx).trim();
          }
          const isThinkingOpen = expandedThinking[msg.id] ?? isThinkingStreaming;
          if (isAssistantOrSystem) {
            mainContent = sanitizeToolTagsForDisplay(mainContent);
          }

          // Format duration for "Worked for Xs" (Antigravity reference Screenshots 2 & 3)
          const durationSec = msg.testReport?.executionTimeMs
            ? Math.max(1, Math.round(msg.testReport.executionTimeMs / 100) / 10)
            : (index % 3) + 2;

          if (isUser) {
            return (
              <div
                key={msg.id}
                data-checkpoint-id={msg.id}
                className="group flex flex-col items-end"
              >
                <div className="flex items-center gap-1.5 text-[11px] mb-1 px-1 text-[#94A3B8]">
                  <span>Вы</span>
                  <User className="h-3 w-3 text-[#5BF0B8]" />
                  <button
                    type="button"
                    onClick={() => handleQuoteMessage(msg)}
                    aria-label="Цитировать сообщение"
                    title="Цитировать сообщение"
                    className="opacity-50 hover:opacity-100 hover:text-[#9B77F5] transition-all p-0.5 rounded cursor-pointer"
                  >
                    <Quote className="h-3 w-3" />
                  </button>
                </div>

                {/* User Bubble */}
                <div className="rounded-2xl px-4 py-2.5 max-w-[85%] bg-[#1E293B] border border-[#334155] text-[#E2E8F0] shadow-sm">
                  <div className="whitespace-pre-wrap leading-relaxed">
                    {renderUserPromptWithChips(msg.content)}
                  </div>

                  {/* Attached Context Items */}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 pt-2 border-t border-white/10">
                      {msg.attachments.map((att) =>
                        att.type === 'image' && att.previewDataUrl ? (
                          <div
                            key={att.id}
                            title={att.name}
                            className="overflow-hidden rounded-lg border border-[#334155] bg-[#0E141C] shadow-sm"
                          >
                            <img
                              src={att.previewDataUrl}
                              alt={att.name}
                              className="max-h-24 max-w-[160px] object-cover"
                            />
                          </div>
                        ) : (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 rounded-md bg-[#0E141C] border border-[#334155] px-2 py-1 text-xs text-[#5BF0B8] font-mono shadow-sm"
                            title={att.path}
                          >
                            {att.type === 'folder' ? (
                              <Folder className="h-3.5 w-3.5 text-[#5BF0B8]" />
                            ) : (
                              <FileCode className="h-3.5 w-3.5 text-[#38BDF8]" />
                            )}
                            <span className="font-semibold">{att.name}</span>
                          </span>
                        ),
                      )}
                    </div>
                  )}
                </div>

                {/* Antigravity-style User Prompt Footer: Time + Copy + Undo to this point (Screenshot 2) */}
                <div className="mt-1 flex items-center gap-2 px-1 text-[10px] text-[#64748B]">
                  <span title={formatExactClock(msg.timestamp)}>
                    {formatRelativeTime(msg.timestamp)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyPrompt(msg)}
                    aria-label="Копировать промпт"
                    title="Копировать промпт"
                    className="inline-flex items-center gap-0.5 rounded p-0.5 hover:text-[#E2E8F0] transition-colors cursor-pointer"
                  >
                    {copiedMsgId === msg.id ? (
                      <Check className="h-3 w-3 text-[#5BF0B8]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRewindToPrompt(msg)}
                    aria-label="Откатить до этого шага"
                    title="Откатить до этого шага"
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[#1E293B] hover:text-[#5BF0B8] transition-colors cursor-pointer"
                  >
                    <Undo2 className="h-3 w-3" />
                    <span className="hidden group-hover:inline">Откатить до этого шага</span>
                  </button>
                </div>
              </div>
            );
          }

          // Assistant / Subagent Turn: Antigravity Solid-Text Style (Screenshots 2 & 3)
          return (
            <div key={msg.id} className="flex flex-col items-start w-full group">
              {/* Dedicated Collapsible Thinking Spoiler for Assistant messages */}
              {isAssistantOrSystem && thinkingContent && (
                <div className="mb-2 w-full" data-testid="agent-thinking-spoiler">
                  <button
                    type="button"
                    onClick={() => toggleThinkingExpanded(msg.id)}
                    aria-expanded={isThinkingOpen}
                    className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-[#9B77F5] bg-[#141B24]/70 border border-[#1E293B] hover:border-[#9B77F5]/50 transition-colors cursor-pointer select-none"
                  >
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span>
                      {isThinkingStreaming ? 'Агент размышляет...' : 'Размышления агента'}
                    </span>
                    {isThinkingOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[#94A3B8]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8]" />
                    )}
                  </button>
                  {isThinkingOpen && (
                    <div
                      data-testid="agent-thinking-content"
                      className="mt-1.5 rounded-lg bg-[#0E141C] border border-[#1E293B] border-l-2 border-l-[#9B77F5]/60 px-3 py-2 text-[11px] text-[#94A3B8] italic whitespace-pre-wrap leading-relaxed"
                    >
                      {thinkingContent}
                    </div>
                  )}
                </div>
              )}

              {/* Header: Worked for Xs > (Collapsible for Coder/Reviewer pipeline steps) */}
              {(isCoder || isReviewer) && (
                <div className="mb-2">
                  <button
                    type="button"
                    onClick={() => toggleTurnExpanded(turnKey)}
                    className="flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#E2E8F0] transition-colors cursor-pointer select-none py-0.5 font-medium"
                  >
                    <span>Worked for {durationSec}s</span>
                    {isStepExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-[#64748B]" />
                    )}
                  </button>

                  {/* Expanded Action List matching Screenshot 3 */}
                  {isStepExpanded && (
                    <div className="mt-1.5 ml-1 pl-3 border-l border-[#1E293B] space-y-2 text-xs">
                      {/* Ran commands section */}
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] font-medium">
                          <Terminal className="h-3 w-3 text-[#5BF0B8]" />
                          <span>Ran commands</span>
                        </div>

                        {/* Subagent step entry */}
                        <div className="rounded-lg bg-[#141B24]/40 border border-[#1E293B]/60 p-2.5 text-xs">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              {isCoder && (
                                <>
                                  <Code2 className="h-3.5 w-3.5 text-[#F6AD55]" />
                                  <span className="font-semibold text-[#F6AD55]">
                                    💻 Кодер {msg.iteration ? `(Итерация ${msg.iteration})` : ''}
                                  </span>
                                </>
                              )}
                              {isReviewer && (
                                <>
                                  <Bot className="h-3.5 w-3.5 text-[#38BDF8]" />
                                  <span className="font-semibold text-[#38BDF8]">
                                    🔍 Ревьюер {msg.iteration ? `(Итерация ${msg.iteration})` : ''}
                                  </span>
                                </>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleQuoteMessage(msg)}
                              aria-label="Цитировать сообщение"
                              title="Цитировать сообщение"
                              className="opacity-50 hover:opacity-100 hover:text-[#9B77F5] transition-all p-0.5 rounded cursor-pointer"
                            >
                              <Quote className="h-3 w-3" />
                            </button>
                          </div>

                          {/* Test report if available */}
                          {msg.testReport && renderTestReportCard(msg.testReport, msg.id)}

                          {/* Diff Inspection Action if patch is available */}
                          {msg.patchDiff && (
                            <div className="mt-2 pt-2 border-t border-[#1E293B] flex items-center justify-between">
                              <span className="text-[11px] text-[#94A3B8]">
                                Сгенерирован патч изменений
                              </span>
                              <button
                                type="button"
                                onClick={openDiffForLastPassedRun}
                                className="flex items-center gap-1.5 rounded bg-[#123B2E] border border-[#5BF0B8]/40 px-2.5 py-1 text-[11px] font-medium text-[#5BF0B8] hover:bg-[#154637] transition-colors cursor-pointer"
                              >
                                <GitCompare className="h-3.5 w-3.5" />
                                <span>Сравнить в Diff</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Thinking block if present */}
                      {thinkingContent && (
                        <div className="rounded-lg bg-[#0E141C] border border-[#1E293B] p-2.5 text-xs text-[#94A3B8] italic">
                          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#9B77F5] not-italic mb-1">
                            <Sparkles className="h-3 w-3" />
                            <span>Размышления агента</span>
                          </div>
                          <div className="whitespace-pre-wrap leading-relaxed">
                            {thinkingContent}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Solid text response (Сплошной текст без рамок, Screenshot 2) */}
              <div className="w-full text-xs text-[#E2E8F0] leading-relaxed pt-1">
                {isAssistantOrSystem ? (
                  <div className="relative">
                    <MarkdownViewer content={mainContent} />
                  </div>
                ) : (
                  /* For coder/reviewer messages that have plain text descriptions */
                  mainContent && (
                    <div className="whitespace-pre-wrap text-[#CBD5E1] leading-relaxed">
                      {mainContent}
                    </div>
                  )
                )}
              </div>

              {/* Assistant Action Footer: Save Positive Experience (👍) to Global Memory */}
              {msg.role === 'assistant' &&
                mainContent.trim().length > 0 &&
                !(isLoading && index === messages.length - 1) && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-[#64748B]">
                    <button
                      type="button"
                      disabled={Boolean(savedMemoryMsgIds[msg.id]) || savingMemoryMsgId === msg.id}
                      onClick={() => void handleSavePositiveExperience(msg, index, mainContent)}
                      aria-label="Запомнить удачный опыт"
                      title="Запомнить удачный опыт в глобальную память"
                      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] ${
                        savedMemoryMsgIds[msg.id]
                          ? 'border-[#5BF0B8]/40 bg-[#123B2E]/50 text-[#5BF0B8] cursor-default'
                          : 'border-transparent hover:border-[#334155] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer disabled:opacity-50'
                      }`}
                    >
                      {savedMemoryMsgIds[msg.id] ? (
                        <Check className="h-3 w-3 text-[#5BF0B8]" />
                      ) : (
                        <ThumbsUp className="h-3 w-3" />
                      )}
                      <span>
                        {savedMemoryMsgIds[msg.id] ? 'Сохранено в память' : 'Удачный опыт'}
                      </span>
                    </button>
                  </div>
                )}
            </div>
          );
        })}
        {/* Live agent activity indicator right below the latest message */}
        {(isLoading || pipelineStatus === 'coder_generating') && (
          <output
            data-testid="agent-live-activity"
            aria-live="polite"
            className="flex flex-col gap-1.5 rounded-lg border border-[#1E293B] bg-[#141B24]/80 px-3 py-2 text-xs text-[#E2E8F0] select-none"
          >
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#5BF0B8] animate-pulse shrink-0" />
              <Loader2 className="h-3.5 w-3.5 text-[#5BF0B8] animate-spin shrink-0" />
              <span className="font-medium text-[#E2E8F0] truncate">
                {activeToolStatus || 'Агент работает...'}
              </span>
            </div>
            {toolActivityLog.length > 1 && (
              <ul className="ml-4 space-y-0.5 border-l border-[#1E293B] pl-2.5 text-[11px] text-[#94A3B8]">
                {toolActivityLog.slice(-5).map((step, idx, arr) => {
                  const isCurrent = idx === arr.length - 1 && step === activeToolStatus;
                  return (
                    <li
                      key={`${idx}-${step}`}
                      className={`flex items-center gap-1.5 truncate ${
                        isCurrent ? 'text-[#5BF0B8] font-medium' : 'text-[#94A3B8]'
                      }`}
                    >
                      <span aria-hidden="true" className="shrink-0 text-[#5BF0B8]">
                        {isCurrent ? '•' : '✓'}
                      </span>
                      <span className="truncate">{step}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </output>
        )}
        {/* Floating Selection Popover (Screenshot 2: Quote Ctrl+L | Side Question Ctrl+E) */}
        {selectionPopup && (
          <div
            data-testid="chat-selection-popover"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            style={{
              top: `${selectionPopup.y}px`,
              left: `${selectionPopup.x}px`,
            }}
            className="absolute z-50 flex items-center rounded-md border border-[#334155] bg-[#1E293B] shadow-2xl p-0.5 text-xs animate-in fade-in zoom-in-95 duration-100"
          >
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleQuoteText(selectionPopup.text);
              }}
              aria-label="Цитировать выделенный текст"
              className="flex items-center gap-1.5 rounded px-2 py-1 text-[#E2E8F0] hover:bg-[#334155] hover:text-white transition-colors cursor-pointer"
            >
              <span className="font-medium">Quote</span>
              <span className="text-[10px] text-[#94A3B8]">Ctrl+L</span>
            </button>
            <div className="h-3.5 w-px bg-[#334155]" />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleSideQuestionText(selectionPopup.text);
              }}
              aria-label="Задать Side Question по выделенному тексту"
              className="flex items-center gap-1.5 rounded px-2 py-1 text-[#E2E8F0] hover:bg-[#334155] hover:text-white transition-colors cursor-pointer"
            >
              <span className="font-medium">Side Question</span>
              <span className="text-[10px] text-[#94A3B8]">Ctrl+E</span>
            </button>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
};
