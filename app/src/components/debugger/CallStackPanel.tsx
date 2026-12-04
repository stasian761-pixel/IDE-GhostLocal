import type React from 'react';
import { memo } from 'react';
import type { DapStackFrame } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';

interface CallStackPanelProps {
  projectId: string;
}

interface StackFrameRowProps {
  frame: DapStackFrame;
  isActive: boolean;
  onSelect: (id: number) => void;
}

const StackFrameRow: React.FC<StackFrameRowProps> = memo(({ frame, isActive, onSelect }) => {
  const fileName = frame.sourcePath?.split('/').pop() || frame.sourcePath || 'unknown';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(frame.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelect(frame.id);
      }}
      className={`flex items-center justify-between p-2 rounded-lg text-xs font-mono cursor-pointer transition-all ${
        isActive
          ? 'bg-[#5BF0B8]/15 border-l-2 border-[#5BF0B8] text-[#E3EDF7]'
          : frame.isUserCode
            ? 'hover:bg-[#1E293B]/60 text-[#E3EDF7]'
            : 'hover:bg-[#1E293B]/40 text-[#64748B] opacity-75'
      }`}
    >
      <div className="flex flex-col min-w-0">
        <div className="flex items-center gap-1.5 font-semibold">
          <span className="truncate max-w-[150px]">{frame.name}</span>
          {!frame.isUserCode && (
            <span className="text-[9px] px-1 rounded bg-[#334155] text-[#94A3B8]">sys</span>
          )}
        </div>
        <div className="text-[11px] text-[#8A9EB5] truncate max-w-[180px]">
          {fileName}:{frame.line}
        </div>
      </div>
    </div>
  );
});

StackFrameRow.displayName = 'StackFrameRow';

export const CallStackPanel: React.FC<CallStackPanelProps> = ({ projectId }) => {
  const stackFrames = useDebuggerStore((s) => s.stackFrames);
  const activeFrameId = useDebuggerStore((s) => s.activeFrameId);
  const threads = useDebuggerStore((s) => s.threads);
  const activeThreadId = useDebuggerStore((s) => s.activeThreadId);
  const selectStackFrame = useDebuggerStore((s) => s.selectStackFrame);
  const selectThread = useDebuggerStore((s) => s.selectThread);

  const handleSelectFrame = (frameId: number) => {
    selectStackFrame(projectId, frameId);
  };

  if (stackFrames.length === 0) {
    return (
      <div className="p-3 text-center text-xs text-[#8A9EB5] bg-[#161F2E]/30 border border-dashed border-[#2D3F58] rounded-lg">
        Стек вызовов пуст (процесс не запущен).
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {/* Threads Switcher if multiple */}
      {threads.length > 1 && (
        <div className="flex items-center gap-1 px-1">
          <select
            value={activeThreadId || ''}
            onChange={(e) => selectThread(projectId, Number(e.target.value))}
            className="w-full bg-[#161F2E] border border-[#2D3F58] rounded px-2 py-1 text-xs text-[#E3EDF7] focus:outline-none focus:border-[#5BF0B8]"
          >
            {threads.map((t) => (
              <option key={t.id} value={t.id}>
                Поток {t.id}: {t.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Frames List */}
      <div
        role="list"
        aria-label="Стек вызовов"
        className="flex flex-col gap-1 max-h-[200px] overflow-y-auto pr-1"
      >
        {stackFrames.map((frame) => (
          <StackFrameRow
            key={frame.id}
            frame={frame}
            isActive={frame.id === activeFrameId}
            onSelect={handleSelectFrame}
          />
        ))}
      </div>
    </div>
  );
};
