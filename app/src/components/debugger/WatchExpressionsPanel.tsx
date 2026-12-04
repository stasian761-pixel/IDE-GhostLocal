import { AlertCircle, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type React from 'react';
import { memo, useState } from 'react';
import type { WatchExpression } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';

interface WatchExpressionsPanelProps {
  projectId: string;
}

interface WatchRowProps {
  watch: WatchExpression;
  onRefresh: (expr: string) => void;
  onRemove: (id: string) => void;
}

const WatchRow: React.FC<WatchRowProps> = memo(({ watch, onRefresh, onRemove }) => {
  return (
    <div
      role="listitem"
      className="flex items-center justify-between p-2 rounded-lg bg-[#161F2E]/60 border border-[#2D3F58]/50 hover:border-[#5BF0B8]/40 transition-colors group"
    >
      <div className="flex flex-col min-w-0 text-xs font-mono">
        <span
          className="text-[#E3EDF7] font-semibold truncate max-w-[140px]"
          title={watch.expression}
        >
          {watch.expression}
        </span>
        {watch.errorMessage ? (
          <span className="text-[#F87171] text-[10px] flex items-center gap-1">
            <AlertCircle className="w-3 h-3" />
            {watch.errorMessage}
          </span>
        ) : (
          <span className="text-[#5BF0B8] text-[11px] truncate max-w-[160px]">
            = {watch.resultValue ?? 'undefined'}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <button
          type="button"
          onClick={() => onRefresh(watch.expression)}
          aria-label={`Пересчитать выражение ${watch.expression}`}
          title="Пересчитать"
          className="p-1 rounded text-[#8A9EB5] hover:text-[#5BF0B8] hover:bg-[#5BF0B8]/10"
        >
          <RefreshCw className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => onRemove(watch.id)}
          aria-label={`Удалить выражение ${watch.expression}`}
          title="Удалить"
          className="p-1 rounded text-[#8A9EB5] hover:text-[#F87171] hover:bg-[#F87171]/10"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
});

WatchRow.displayName = 'WatchRow';

export const WatchExpressionsPanel: React.FC<WatchExpressionsPanelProps> = ({ projectId }) => {
  const watchExpressions = useDebuggerStore((s) => s.watchExpressions);
  const addWatchExpression = useDebuggerStore((s) => s.addWatchExpression);
  const removeWatchExpression = useDebuggerStore((s) => s.removeWatchExpression);
  const evaluateWatchExpression = useDebuggerStore((s) => s.evaluateWatchExpression);

  const [inputExpr, setInputExpr] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputExpr.trim()) return;
    addWatchExpression(projectId, inputExpr.trim());
    setInputExpr('');
    setIsAdding(false);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#8A9EB5]">
          Выражения ({watchExpressions.length})
        </span>
        <button
          type="button"
          onClick={() => setIsAdding((prev) => !prev)}
          aria-label="Добавить Watch-выражение"
          className="p-1 text-[#8A9EB5] hover:text-[#5BF0B8] hover:bg-[#1E293B] rounded transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {isAdding && (
        <form onSubmit={handleAddSubmit} className="flex items-center gap-1 px-1">
          <input
            type="text"
            value={inputExpr}
            onChange={(e) => setInputExpr(e.target.value)}
            placeholder="например, price * 1.2"
            className="flex-1 bg-[#161F2E] border border-[#5BF0B8]/60 rounded px-2 py-1 text-xs text-[#E3EDF7] font-mono focus:outline-none focus:border-[#5BF0B8]"
          />
          <button
            type="submit"
            className="px-2 py-1 bg-[#5BF0B8] hover:bg-[#4AE3A8] text-[#0E141C] text-xs font-semibold rounded"
          >
            ОК
          </button>
        </form>
      )}

      {watchExpressions.length === 0 ? (
        <div className="p-3 text-center text-xs text-[#8A9EB5] bg-[#161F2E]/30 border border-dashed border-[#2D3F58] rounded-lg">
          Нет добавленных выражений. Нажмите [+] для добавления.
        </div>
      ) : (
        <div role="list" className="flex flex-col gap-1 max-h-[180px] overflow-y-auto pr-1">
          {watchExpressions.map((w) => (
            <WatchRow
              key={w.id}
              watch={w}
              onRefresh={(expr) => evaluateWatchExpression(projectId, expr)}
              onRemove={(id) => removeWatchExpression(projectId, id)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
