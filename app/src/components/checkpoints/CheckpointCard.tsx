import {
  Bot,
  FileCode,
  GitCommit,
  Hammer,
  Loader2,
  Pin,
  RotateCcw,
  ShieldAlert,
  Trash2,
  User,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type { CheckpointListItemDto } from '../../core/ipc/types';

export interface CheckpointCardProps {
  checkpoint: CheckpointListItemDto;
  isSelected?: boolean;
  isDeleting?: boolean;
  onSelect?: () => void;
  onTogglePin?: (id: string, isPinned: boolean) => void;
  onRollback?: (id: string) => void;
  onDelete?: (id: string) => unknown;
}

export const CheckpointCard: React.FC<CheckpointCardProps> = ({
  checkpoint,
  isSelected = false,
  isDeleting = false,
  onSelect,
  onTogglePin,
  onRollback,
  onDelete,
}) => {
  const [localDeleting, setLocalDeleting] = useState(false);
  const effectiveDeleting = isDeleting || localDeleting;

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (checkpoint.isPinned || effectiveDeleting) return;
    setLocalDeleting(true);
    try {
      await onDelete?.(checkpoint.id);
    } finally {
      setLocalDeleting(false);
    }
  };
  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} Б`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  };

  const formatDate = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString('ru-RU', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        day: '2-digit',
        month: '2-digit',
      });
    } catch {
      return isoString;
    }
  };

  const renderTriggerBadge = () => {
    switch (checkpoint.triggerType) {
      case 'ai_step':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-[#9B77F5]/15 px-2 py-0.5 text-xs font-medium text-[#9B77F5] border border-[#9B77F5]/30">
            <Bot className="h-3 w-3" />
            AI Step
          </span>
        );
      case 'manual':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-[#5BF0B8]/15 px-2 py-0.5 text-xs font-medium text-[#5BF0B8] border border-[#5BF0B8]/30">
            <User className="h-3 w-3" />
            Вручную
          </span>
        );
      case 'git_commit':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-400 border border-sky-500/30">
            <GitCommit className="h-3 w-3" />
            Git Commit
          </span>
        );
      case 'rollback_safety':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-400 border border-amber-500/30">
            <ShieldAlert className="h-3 w-3" />
            Safe Undo
          </span>
        );
      case 'pre_build':
        return (
          <span className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-2 py-0.5 text-xs font-medium text-indigo-400 border border-indigo-500/30">
            <Hammer className="h-3 w-3" />
            Pre-Build
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 rounded bg-slate-700/30 px-2 py-0.5 text-xs font-medium text-slate-400 border border-slate-700">
            {checkpoint.triggerType}
          </span>
        );
    }
  };

  return (
    <div
      className={`group relative flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors text-left ${
        isSelected
          ? 'border-[#5BF0B8] bg-[#16202e]'
          : 'border-slate-800 bg-[#0f1722]/80 hover:border-slate-700 hover:bg-[#141d2b]'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 flex-col gap-1.5 text-left cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
      >
        <div className="flex items-center gap-2">
          {renderTriggerBadge()}
          <span className="text-xs text-slate-400 font-mono">
            {formatDate(checkpoint.createdAt)}
          </span>
          {checkpoint.isPinned && (
            <span
              className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400 border border-amber-500/20"
              title="Закреплен: защищен от автоочистки"
            >
              <Pin className="h-2.5 w-2.5 fill-amber-400" />
              Pin
            </span>
          )}
        </div>

        <p className="truncate text-sm font-medium text-slate-200">{checkpoint.message}</p>

        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1">
            <FileCode className="h-3 w-3 text-slate-400" />
            {checkpoint.totalFiles} {checkpoint.totalFiles === 1 ? 'файл' : 'файлов'}
          </span>
          <span>•</span>
          <span>{formatBytes(checkpoint.compressedSizeBytes)}</span>
          {checkpoint.tags.length > 0 && (
            <>
              <span>•</span>
              <div className="flex gap-1">
                {checkpoint.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded bg-slate-800 px-1.5 py-0.2 text-[10px] text-slate-300"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      </button>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onTogglePin?.(checkpoint.id, !checkpoint.isPinned)}
          title={
            checkpoint.isPinned ? 'Открепить чекпоинт' : 'Закрепить чекпоинт (защита от очистки)'
          }
          aria-label={checkpoint.isPinned ? 'Открепить чекпоинт' : 'Закрепить чекпоинт'}
          className={`flex h-7 w-7 items-center justify-center rounded cursor-pointer active:scale-[0.98] transition-all ${
            checkpoint.isPinned
              ? 'text-amber-400 hover:bg-amber-400/20 bg-amber-400/10'
              : 'text-slate-400 hover:text-amber-300 hover:bg-slate-800'
          }`}
        >
          <Pin className={`h-3.5 w-3.5 ${checkpoint.isPinned ? 'fill-amber-400' : ''}`} />
        </button>

        <button
          type="button"
          onClick={() => onRollback?.(checkpoint.id)}
          title="Мгновенный откат к этому состоянию"
          aria-label="Откатить проект к этому чекпоинту"
          className="flex h-7 w-7 items-center justify-center rounded cursor-pointer active:scale-[0.98] text-slate-300 hover:text-[#5BF0B8] hover:bg-[#5BF0B8]/20 hover:border hover:border-[#5BF0B8]/40 transition-all"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={checkpoint.isPinned || effectiveDeleting}
          onClick={handleDelete}
          title={checkpoint.isPinned ? 'Нельзя удалить закрепленный снимок' : 'Удалить этот снимок'}
          aria-label="Удалить чекпоинт"
          className={`flex h-7 w-7 items-center justify-center rounded transition-all ${
            checkpoint.isPinned || effectiveDeleting
              ? 'text-slate-600 cursor-not-allowed opacity-40'
              : 'text-slate-400 hover:text-rose-400 hover:bg-rose-500/20 hover:border hover:border-rose-500/40 cursor-pointer active:scale-[0.95]'
          }`}
        >
          {effectiveDeleting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-400" />
          ) : (
            <Trash2 className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </div>
  );
};
