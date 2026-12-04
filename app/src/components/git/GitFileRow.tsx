import { Eye, Minus, Plus, RotateCcw } from 'lucide-react';
import type React from 'react';
import type { GitFileStatus, GitStatusEntry } from '../../core/ipc/types';

interface GitFileRowProps {
  entry: GitStatusEntry;
  onStage?: (path: string) => void;
  onUnstage?: (path: string) => void;
  onDiscard?: (path: string) => void;
  onViewDiff?: (path: string) => void;
}

const statusBadgeStyles: Record<GitFileStatus, { label: string; bg: string; text: string }> = {
  modified: { label: 'M', bg: 'bg-[#f59e0b]/20', text: 'text-[#f59e0b]' },
  added: { label: 'A', bg: 'bg-[#5bf0b8]/20', text: 'text-[#5bf0b8]' },
  deleted: { label: 'D', bg: 'bg-[#f87171]/20', text: 'text-[#f87171]' },
  renamed: { label: 'R', bg: 'bg-[#9b77f5]/20', text: 'text-[#9b77f5]' },
  untracked: { label: 'U', bg: 'bg-[#38bdf8]/20', text: 'text-[#38bdf8]' },
  conflicted: { label: 'C', bg: 'bg-[#ef4444]/20', text: 'text-[#ef4444]' },
};

export const GitFileRow: React.FC<GitFileRowProps> = ({
  entry,
  onStage,
  onUnstage,
  onDiscard,
  onViewDiff,
}) => {
  const badge = statusBadgeStyles[entry.status] || {
    label: '?',
    bg: 'bg-gray-700',
    text: 'text-gray-300',
  };

  const fileName = entry.path.split(/[/\\]/).pop() || entry.path;
  const dirPath =
    entry.path.includes('/') || entry.path.includes('\\')
      ? entry.path.substring(0, Math.max(entry.path.lastIndexOf('/'), entry.path.lastIndexOf('\\')))
      : '';

  return (
    <div
      role="listitem"
      className="group flex items-center justify-between px-2 py-1.5 hover:bg-[#1a2332] rounded text-xs transition"
    >
      <button
        type="button"
        className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] rounded px-1 bg-transparent border-0 text-left"
        onClick={() => onViewDiff?.(entry.path)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onViewDiff?.(entry.path);
          }
        }}
        aria-label={`Открыть дифф ${entry.path}`}
      >
        <span
          className={`w-4 h-4 rounded text-[10px] font-bold flex items-center justify-center shrink-0 ${badge.bg} ${badge.text}`}
          title={`Статус: ${entry.status}`}
        >
          {badge.label}
        </span>
        <div className="flex items-baseline gap-1.5 min-w-0 truncate">
          <span className="font-mono text-[#e2e8f0] font-medium truncate" title={entry.path}>
            {fileName}
          </span>
          {dirPath && (
            <span className="text-[#64748b] text-[10px] font-mono truncate" title={dirPath}>
              ({dirPath})
            </span>
          )}
        </div>
      </button>

      <div className="flex items-center gap-1 shrink-0 ml-2">
        {(entry.linesAdded > 0 || entry.linesDeleted > 0) && (
          <span className="font-mono text-[10px] mr-1">
            {entry.linesAdded > 0 && <span className="text-[#5bf0b8]">+{entry.linesAdded}</span>}
            {entry.linesAdded > 0 && entry.linesDeleted > 0 && (
              <span className="text-gray-500"> </span>
            )}
            {entry.linesDeleted > 0 && (
              <span className="text-[#f87171]">-{entry.linesDeleted}</span>
            )}
          </span>
        )}

        {onViewDiff && (
          <button
            type="button"
            onClick={() => onViewDiff(entry.path)}
            aria-label={`Просмотреть дифф ${entry.path}`}
            title="Просмотреть дифф"
            className="p-1 hover:bg-[#222f3e] text-[#94a3b8] hover:text-[#5bf0b8] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
        )}

        {entry.isStaged && onUnstage && (
          <button
            type="button"
            onClick={() => onUnstage(entry.path)}
            aria-label={`Отменить стейджинг ${entry.path}`}
            title="Отменить стейджинг"
            className="p-1 hover:bg-[#222f3e] text-[#94a3b8] hover:text-[#f59e0b] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f59e0b]"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        )}

        {!entry.isStaged && onStage && (
          <button
            type="button"
            onClick={() => onStage(entry.path)}
            aria-label={`Стейджинг ${entry.path}`}
            title="Стейджинг"
            className="p-1 hover:bg-[#222f3e] text-[#94a3b8] hover:text-[#5bf0b8] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        )}

        {!entry.isStaged && onDiscard && (
          <button
            type="button"
            onClick={() => onDiscard(entry.path)}
            aria-label={`Безопасный откат ${entry.path}`}
            title="Безопасный откат изменений (создает снимок безопасности)"
            className="p-1 hover:bg-[#222f3e] text-[#94a3b8] hover:text-[#f87171] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f87171]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
