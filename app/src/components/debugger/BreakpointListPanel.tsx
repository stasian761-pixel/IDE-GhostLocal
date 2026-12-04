import { Check, CircleDot, Trash2 } from 'lucide-react';
import type React from 'react';
import { memo } from 'react';
import type { DebugBreakpoint } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';

interface BreakpointListPanelProps {
  projectId: string;
}

interface BreakpointItemRowProps {
  bp: DebugBreakpoint;
  onToggle: (bp: DebugBreakpoint) => void;
  onRemove: (id: string) => void;
}

const BreakpointItemRow: React.FC<BreakpointItemRowProps> = memo(({ bp, onToggle, onRemove }) => {
  const fileName = bp.filePath.split('/').pop() || bp.filePath;

  return (
    <div
      role="listitem"
      className="flex items-center justify-between p-2 rounded-lg bg-[#161F2E]/60 border border-[#2D3F58]/50 hover:border-[#5BF0B8]/40 transition-colors group"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => onToggle(bp)}
          aria-label={`Переключить точку останова на строке ${bp.lineNumber}`}
          className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
            bp.isEnabled
              ? 'bg-[#E11D48] border-[#E11D48] text-white'
              : 'border-[#475569] hover:border-[#E11D48]'
          }`}
        >
          {bp.isEnabled && <Check className="w-3 h-3 stroke-[3]" />}
        </button>

        <div className="flex flex-col min-w-0 text-xs">
          <div className="flex items-center gap-1.5 font-mono text-[#E3EDF7]">
            <span className="truncate max-w-[130px]" title={bp.filePath}>
              {fileName}
            </span>
            <span className="text-[#5BF0B8]">:{bp.lineNumber}</span>
          </div>
          {bp.conditionExpression && (
            <span className="text-[10px] text-[#FACC15] truncate font-mono">
              if: {bp.conditionExpression}
            </span>
          )}
          {bp.logMessage && (
            <span className="text-[10px] text-[#9B77F5] truncate font-mono">
              log: {bp.logMessage}
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onRemove(bp.id)}
        aria-label={`Удалить точку останова на строке ${bp.lineNumber}`}
        title="Удалить"
        className="opacity-0 group-hover:opacity-100 p-1 rounded text-[#8A9EB5] hover:text-[#F87171] hover:bg-[#F87171]/10 transition-all"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
});

BreakpointItemRow.displayName = 'BreakpointItemRow';

export const BreakpointListPanel: React.FC<BreakpointListPanelProps> = ({ projectId }) => {
  const breakpoints = useDebuggerStore((s) => s.breakpoints);
  const updateBreakpoint = useDebuggerStore((s) => s.updateBreakpoint);
  const removeBreakpoint = useDebuggerStore((s) => s.removeBreakpoint);

  const handleToggle = (bp: DebugBreakpoint) => {
    updateBreakpoint(projectId, {
      ...bp,
      isEnabled: !bp.isEnabled,
    });
  };

  const handleRemove = (id: string) => {
    removeBreakpoint(projectId, id);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#8A9EB5] flex items-center gap-1.5">
          <CircleDot className="w-3.5 h-3.5 text-[#E11D48]" />
          Точки останова ({breakpoints.length})
        </span>
      </div>

      {breakpoints.length === 0 ? (
        <div className="p-4 text-center text-xs text-[#8A9EB5] bg-[#161F2E]/30 border border-dashed border-[#2D3F58] rounded-lg">
          Нет точек останова. Кликните по номеру строки в редакторе кода.
        </div>
      ) : (
        <div role="list" className="flex flex-col gap-1.5 max-h-[220px] overflow-y-auto pr-1">
          {breakpoints.map((bp) => (
            <BreakpointItemRow
              key={bp.id}
              bp={bp}
              onToggle={handleToggle}
              onRemove={handleRemove}
            />
          ))}
        </div>
      )}
    </div>
  );
};
