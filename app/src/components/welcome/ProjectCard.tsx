import { AlertTriangle, FolderOpen, Pin, PinOff, Trash2 } from 'lucide-react';
import type React from 'react';
import type { RecentProjectDto } from '../../core/ipc/types';

interface ProjectCardProps {
  project: RecentProjectDto;
  onSelect: (path: string, id: string, exists: boolean) => void;
  onTogglePin: (id: string, isPinned: boolean) => void;
  onRemove: (id: string) => void;
}

function formatTimeAgo(isoString: string): string {
  try {
    const diffMs = Date.now() - new Date(isoString).getTime();
    if (Number.isNaN(diffMs) || diffMs < 0) return 'Недавно';
    const diffMinutes = Math.floor(diffMs / (1000 * 60));
    if (diffMinutes < 1) return 'Только что';
    if (diffMinutes < 60) return `${diffMinutes} мин. назад`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours} ч. назад`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return 'Вчера';
    if (diffDays < 7) return `${diffDays} дн. назад`;
    return new Date(isoString).toLocaleDateString('ru-RU');
  } catch {
    return isoString;
  }
}

export const ProjectCard: React.FC<ProjectCardProps> = ({
  project,
  onSelect,
  onTogglePin,
  onRemove,
}) => {
  return (
    <div
      className={`group flex w-full items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--primary)]/40 hover:bg-[var(--card)]/80 focus-within:border-[var(--primary)] outline-none ${
        !project.existsOnDisk ? 'opacity-70' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(project.path, project.id, project.existsOnDisk)}
        aria-label={`Открыть проект ${project.name}`}
        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--primary)] rounded"
      >
        <div className="shrink-0">
          {project.isPinned ? (
            <Pin className="h-4 w-4 text-[var(--primary)] fill-[var(--primary)]" />
          ) : (
            <FolderOpen className="h-4 w-4 text-[var(--muted-foreground)]" />
          )}
        </div>
        <div className="min-w-0 flex-1 pr-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[var(--foreground)] truncate">
              {project.name}
            </span>
            {!project.existsOnDisk && (
              <span className="flex items-center gap-1 rounded bg-[var(--destructive)]/10 px-1.5 py-0.5 text-[9px] font-medium text-[var(--destructive)]">
                <AlertTriangle className="h-2.5 w-2.5" />
                Путь не найден
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 font-mono text-[10px] text-[var(--muted-foreground)] truncate mt-0.5">
            <span className="truncate">{project.path}</span>
            {project.gitBranch && (
              <span className="shrink-0 text-[var(--primary)]/90">🌿 {project.gitBranch}</span>
            )}
          </div>
        </div>
      </button>

      <div className="flex items-center gap-2 shrink-0">
        <span className="text-[10px] text-[var(--muted-foreground)] mr-1 hidden sm:inline">
          {formatTimeAgo(project.lastOpenedAt)}
        </span>

        {/* Pin Toggle Button */}
        <button
          type="button"
          onClick={() => onTogglePin(project.id, !project.isPinned)}
          aria-label={
            project.isPinned
              ? `Открепить проект ${project.name}`
              : `Закрепить проект ${project.name}`
          }
          className={`rounded p-1.5 transition-colors hover:bg-[var(--muted)] focus-visible:ring-1 focus-visible:ring-[var(--primary)] cursor-pointer ${
            project.isPinned
              ? 'text-[var(--primary)]'
              : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
          }`}
        >
          {project.isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
        </button>

        {/* Remove Button */}
        <button
          type="button"
          onClick={() => onRemove(project.id)}
          aria-label={`Удалить проект ${project.name} из недавних`}
          className="rounded p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--destructive)]/10 hover:text-[var(--destructive)] focus-visible:ring-1 focus-visible:ring-[var(--primary)] cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
