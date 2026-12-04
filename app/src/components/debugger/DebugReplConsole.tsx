import { AlertCircle, Clock, CornerDownLeft, Terminal, Trash2 } from 'lucide-react';
import type React from 'react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { ReplEvaluateResult } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';

interface DebugReplConsoleProps {
  projectId: string;
}

interface ReplLogItemProps {
  input: string;
  output: ReplEvaluateResult;
}

const ReplLogItem: React.FC<ReplLogItemProps> = memo(({ input, output }) => {
  const isNumber = output.resultType === 'number';
  const isString = output.resultType === 'string';
  const isBool = output.resultType === 'boolean';

  return (
    <div className="flex flex-col gap-0.5 font-mono text-xs select-text">
      {/* Input query */}
      <div className="flex items-center gap-1.5 text-[#8A9EB5]">
        <span className="text-[#5BF0B8] font-bold select-none">&gt;</span>
        <span className="text-[#E3EDF7]">{input}</span>
      </div>

      {/* Output result */}
      <div className="flex items-start justify-between pl-3 py-0.5">
        {output.isError ? (
          <div className="flex items-center gap-1 text-[#F87171]">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{output.result}</span>
          </div>
        ) : (
          <span
            className={`break-all ${
              isNumber
                ? 'text-[#9B77F5]'
                : isString
                  ? 'text-[#5BF0B8]'
                  : isBool
                    ? 'text-[#FACC15]'
                    : 'text-[#CBD5E1]'
            }`}
          >
            {output.result}
          </span>
        )}

        <span className="text-[10px] text-[#64748B] flex items-center gap-0.5 shrink-0 select-none pl-2">
          <Clock className="w-2.5 h-2.5" />
          {output.executionTimeMs} мс
        </span>
      </div>
    </div>
  );
});

ReplLogItem.displayName = 'ReplLogItem';

export const DebugReplConsole: React.FC<DebugReplConsoleProps> = ({ projectId }) => {
  const replHistory = useDebuggerStore((s) => s.replHistory);
  const replInput = useDebuggerStore((s) => s.replInput);
  const replCompletions = useDebuggerStore((s) => s.replCompletions);
  const setReplInput = useDebuggerStore((s) => s.setReplInput);
  const evaluateRepl = useDebuggerStore((s) => s.evaluateRepl);
  const fetchReplCompletions = useDebuggerStore((s) => s.fetchReplCompletions);
  const clearReplHistory = useDebuggerStore((s) => s.clearReplHistory);

  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const [showCompletions, setShowCompletions] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto scroll to bottom when new logs arrive
  useEffect(() => {
    if (scrollRef.current && replHistory) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [replHistory]);

  const handleKeyDown = useCallback(
    async (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!replInput.trim()) return;
        await evaluateRepl(projectId, replInput);
        setHistoryIndex(null);
        setShowCompletions(false);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (replHistory.length === 0) return;
        const nextIdx =
          historyIndex === null ? replHistory.length - 1 : Math.max(0, historyIndex - 1);
        setHistoryIndex(nextIdx);
        setReplInput(replHistory[nextIdx].input);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (historyIndex === null) return;
        const nextIdx = historyIndex + 1;
        if (nextIdx >= replHistory.length) {
          setHistoryIndex(null);
          setReplInput('');
        } else {
          setHistoryIndex(nextIdx);
          setReplInput(replHistory[nextIdx].input);
        }
      } else if (e.key === 'Tab') {
        e.preventDefault();
        await fetchReplCompletions(projectId, replInput);
        setShowCompletions(true);
      } else if (e.key === 'Escape') {
        setShowCompletions(false);
      }
    },
    [
      replInput,
      replHistory,
      historyIndex,
      projectId,
      evaluateRepl,
      fetchReplCompletions,
      setReplInput,
    ],
  );

  return (
    <div
      role="region"
      aria-label="Консоль отладки Debug REPL"
      className="flex flex-col h-full w-full bg-[#0E141C] text-[#E3EDF7] font-mono select-none"
    >
      {/* Toolbar header */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#2D3F58] bg-[#141B24] text-xs">
        <div className="flex items-center gap-1.5 text-[#8A9EB5]">
          <Terminal className="w-3.5 h-3.5 text-[#5BF0B8]" />
          <span className="font-semibold uppercase tracking-wider text-[#E3EDF7]">Debug REPL</span>
          <span className="text-[10px] text-[#64748B]">({replHistory.length})</span>
        </div>
        <button
          type="button"
          onClick={clearReplHistory}
          aria-label="Очистить консоль"
          title="Очистить консоль"
          className="p-1 rounded text-[#8A9EB5] hover:text-[#F87171] hover:bg-[#F87171]/10 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Output log area */}
      <div ref={scrollRef} className="flex-1 p-3 overflow-y-auto flex flex-col gap-2">
        {replHistory.length === 0 ? (
          <div className="text-xs text-[#64748B] italic">
            Введите выражение для вычисления (например: price * quantity или item)
          </div>
        ) : (
          replHistory.map((item) => (
            <ReplLogItem key={item.id} input={item.input} output={item.output} />
          ))
        )}
      </div>

      {/* Autocompletion floating popup */}
      {showCompletions && replCompletions.length > 0 && (
        <div
          role="listbox"
          tabIndex={0}
          aria-label="Варианты автодополнения"
          className="mx-3 mb-1 p-1 rounded-lg bg-[#161F2E] border border-[#5BF0B8]/40 shadow-xl flex flex-col gap-0.5 max-h-[120px] overflow-y-auto"
        >
          {replCompletions.map((comp) => (
            <button
              key={comp.label}
              type="button"
              onClick={() => {
                setReplInput(comp.text || comp.label);
                setShowCompletions(false);
              }}
              className="flex items-center justify-between px-2 py-1 rounded text-xs text-left hover:bg-[#5BF0B8]/15 hover:text-[#5BF0B8] transition-colors"
            >
              <span>{comp.label}</span>
              <span className="text-[10px] text-[#64748B]">{comp.kind}</span>
            </button>
          ))}
        </div>
      )}

      {/* Input bar */}
      <div className="flex items-center gap-2 px-3 py-2 border-t border-[#2D3F58] bg-[#121922]">
        <span className="text-[#5BF0B8] text-xs font-bold select-none">debug&gt;</span>
        <input
          type="text"
          value={replInput}
          onChange={(e) => setReplInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Вычислить в контексте фрейма (Tab для автодополнения)..."
          className="flex-1 bg-transparent border-none text-xs text-[#E3EDF7] font-mono focus:outline-none placeholder:text-[#64748B]"
        />
        <button
          type="button"
          onClick={async () => {
            if (!replInput.trim()) return;
            await evaluateRepl(projectId, replInput);
            setHistoryIndex(null);
          }}
          disabled={!replInput.trim()}
          title="Вычислить выражение (Enter)"
          aria-label="Выполнить команду (Enter)"
          className="p-1.5 rounded-lg border border-[#2D3F58] text-[#8A9EB5] hover:text-[#5BF0B8] hover:border-[#5BF0B8]/60 hover:bg-[#5BF0B8]/10 active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
        >
          <CornerDownLeft className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
