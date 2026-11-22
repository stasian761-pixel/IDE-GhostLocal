import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Code2,
  FileCode,
  Folder,
  GitCompare,
  Quote,
  User,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { AgentMessage, TestExecutionReport } from '../../core/ipc/types';
import { useChatStore } from '../../stores/chatStore';

interface AgentMessagesFeedProps {
  messages: AgentMessage[];
}

export const AgentMessagesFeed: React.FC<AgentMessagesFeedProps> = ({ messages }) => {
  const bottomRef = useRef<HTMLDivElement>(null);
  const openDiffForLastPassedRun = useChatStore((state) => state.openDiffForLastPassedRun);
  const setQuote = useChatStore((state) => state.setQuote);
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);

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

  useEffect(() => {
    if (messages.length > 0 && typeof bottomRef.current?.scrollIntoView === 'function') {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length]);

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[#94A3B8] select-none">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141B24] border border-[#1E293B] text-[#9B77F5] shadow-md mb-3">
          <Bot className="h-6 w-6" />
        </div>
        <h3 className="font-semibold text-sm text-[#E2E8F0]">Автономный конвейер субагентов</h3>
        <p className="mt-1 max-w-xs text-[#64748B]">
          Задайте задачу, и Кодер реализует логику с тестами, а Ревьюер проверит ее через Vitest.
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
        className={`mt-2 rounded-lg border p-2 text-xs font-mono ${
          isSuccess
            ? 'border-[#5BF0B8]/30 bg-[#123B2E]/40 text-[#5BF0B8]'
            : 'border-[#F87171]/30 bg-[#4A1D24]/40 text-[#F87171]'
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-sans font-medium">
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
              className="text-[10px] text-[#94A3B8] hover:text-[#E2E8F0] underline"
            >
              {isExpanded ? 'Скрыть вывод консоли' : 'Показать сырой вывод тестов'}
            </button>
            {isExpanded && (
              <pre className="mt-1 max-h-40 overflow-y-auto rounded bg-[#0E141C] p-2 text-[10px] text-[#94A3B8] whitespace-pre-wrap">
                {report.rawStdout}
                {report.rawStderr && `\n--- STDERR ---\n${report.rawStderr}`}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      role="feed"
      aria-label="Лента сообщений субагентов"
      className="flex-1 overflow-y-auto px-3 py-3 space-y-3 select-text text-xs"
    >
      {messages.map((msg) => {
        const isUser = msg.role === 'user';
        const isCoder = msg.role === 'coder';
        const isReviewer = msg.role === 'reviewer';

        return (
          <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
            {/* Header role badge & Quote action */}
            <div className="flex items-center justify-between w-full max-w-[95%] text-[11px] mb-1 px-1">
              <div className="flex items-center gap-1.5">
                {isUser && (
                  <>
                    <span className="text-[#94A3B8]">Вы</span>
                    <User className="h-3 w-3 text-[#5BF0B8]" />
                  </>
                )}
                {isCoder && (
                  <>
                    <Code2 className="h-3 w-3 text-[#F6AD55]" />
                    <span className="font-semibold text-[#F6AD55]">
                      💻 Кодер {msg.iteration ? `(Итерация ${msg.iteration})` : ''}
                    </span>
                  </>
                )}
                {isReviewer && (
                  <>
                    <Bot className="h-3 w-3 text-[#38BDF8]" />
                    <span className="font-semibold text-[#38BDF8]">
                      🔍 Ревьюер {msg.iteration ? `(Итерация ${msg.iteration})` : ''}
                    </span>
                  </>
                )}
                {msg.role === 'system' && (
                  <span className="font-semibold text-[#94A3B8]">⚙️ Система</span>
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

            {/* Message Body Bubble */}
            <div
              className={`rounded-xl p-3 max-w-[95%] border ${
                isUser
                  ? 'bg-[#1E293B] border-[#334155] text-[#E2E8F0]'
                  : isCoder
                    ? 'bg-[#141B24] border-[#1E293B] text-[#E2E8F0]'
                    : isReviewer
                      ? 'bg-[#101720] border-[#1E293B] text-[#E2E8F0]'
                      : 'bg-[#4A1D24]/40 border-[#F87171]/30 text-[#F87171]'
              }`}
            >
              <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>

              {/* Attached Context Items (Files / Folders) */}
              {msg.attachments && msg.attachments.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5 pt-2 border-t border-white/10">
                  {msg.attachments.map((att) => (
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
                  ))}
                </div>
              )}

              {/* Test Execution report card */}
              {msg.testReport && renderTestReportCard(msg.testReport, msg.id)}

              {/* Diff Inspection Action if patch is available */}
              {msg.patchDiff && (
                <div className="mt-2.5 pt-2 border-t border-[#1E293B] flex items-center justify-between">
                  <span className="text-[11px] text-[#94A3B8]">Сгенерирован патч изменений</span>
                  <button
                    type="button"
                    onClick={openDiffForLastPassedRun}
                    className="flex items-center gap-1.5 rounded bg-[#123B2E] border border-[#5BF0B8]/40 px-2.5 py-1 text-[11px] font-medium text-[#5BF0B8] hover:bg-[#154637] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
                  >
                    <GitCompare className="h-3.5 w-3.5" />
                    <span>Сравнить в Diff</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
};
