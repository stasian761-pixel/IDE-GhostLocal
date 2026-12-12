import { Clock, Search, X } from 'lucide-react';
import type React from 'react';
import { useId } from 'react';
import type { RecentProjectDto } from '../../core/ipc/types';
import { ProjectCard } from './ProjectCard';

interface RecentProjectsListProps {
  projects: RecentProjectDto[];
  searchQuery: string;
  onSearchChange: (query: string) => void;
  isLoading: boolean;
  onSelectProject: (path: string, id: string, exists: boolean) => void;
  onTogglePin: (id: string, isPinned: boolean) => void;
  onRemoveProject: (id: string) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

export const RecentProjectsList: React.FC<RecentProjectsListProps> = ({
  projects,
  searchQuery,
  onSearchChange,
  isLoading,
  onSelectProject,
  onTogglePin,
  onRemoveProject,
  searchInputRef,
}) => {
  const searchInputId = useId();

  return (
    <div className="md:col-span-7 flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
          <Clock className="h-4 w-4 text-[var(--primary)]" />
          <span>Недавние проекты</span>
          {projects.length > 0 && (
            <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[10px] font-mono text-[var(--muted-foreground)]">
              {projects.length}
            </span>
          )}
        </div>

        {/* Search input with Ctrl+F indication */}
        <div className="relative flex items-center">
          <label htmlFor={searchInputId} className="sr-only">
            Поиск проектов
          </label>
          <Search className="absolute left-2.5 h-3.5 w-3.5 text-[var(--muted-foreground)] pointer-events-none" />
          <input
            id={searchInputId}
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Поиск проектов... (Ctrl+F)"
            aria-label="Фильтр недавних проектов"
            className="w-full sm:w-56 rounded-md border border-[var(--border)] bg-[var(--card)] py-1.5 pl-8 pr-7 text-xs text-[var(--foreground)] placeholder-[var(--muted-foreground)] transition-all focus-visible:border-[var(--primary)] focus-visible:ring-1 focus-visible:ring-[var(--primary)] outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Очистить поиск"
              className="absolute right-2 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Projects Container */}
      {isLoading && projects.length === 0 ? (
        <div className="flex flex-col gap-2">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-lg border border-[var(--border)] bg-[var(--card)]/50"
            />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--card)]/40 p-8 text-center">
          <Clock className="h-8 w-8 text-[var(--muted-foreground)] opacity-40 mb-2" />
          <p className="text-xs font-medium text-[var(--foreground)]">
            {searchQuery ? 'Проекты не найдены' : 'Список недавних проектов пуст'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
            {searchQuery
              ? 'Попробуйте изменить запрос поиска'
              : 'Нажмите «Открыть папку с диска», чтобы начать работу над проектом'}
          </p>
        </div>
      ) : (
        <div
          data-testid="recent-projects-scroll-container"
          className="rounded-xl border border-[var(--border)]/60 bg-[var(--card)]/30 p-2 max-h-[min(520px,52vh)] overflow-y-auto"
        >
          <div className="flex flex-col gap-2">
            {projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onSelect={onSelectProject}
                onTogglePin={onTogglePin}
                onRemove={onRemoveProject}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
