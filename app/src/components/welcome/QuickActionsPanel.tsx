import { FolderOpen, FolderPlus, GitBranch, Settings, Sparkles } from 'lucide-react';
import type React from 'react';

interface QuickActionsPanelProps {
  onOpenFolder: () => void;
  onCreateProject: () => void;
  onOpenWizard: () => void;
}

export const QuickActionsPanel: React.FC<QuickActionsPanelProps> = ({
  onOpenFolder,
  onCreateProject,
  onOpenWizard,
}) => {
  return (
    <div className="md:col-span-5 flex flex-col gap-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
        <Sparkles className="h-4 w-4 text-[var(--accent)]" />
        <span>Быстрый старт</span>
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={onOpenFolder}
          aria-label="Открыть папку с диска (горячая клавиша Ctrl+O)"
          className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--primary)]/50 hover:bg-[var(--card)]/80 focus-visible:ring-1 focus-visible:ring-[var(--primary)] cursor-pointer"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--muted)] text-[var(--primary)]">
            <FolderOpen className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <div className="text-xs font-medium text-[var(--foreground)]">
              Открыть папку с диска...
            </div>
            <div className="text-[10px] text-[var(--muted-foreground)]">
              Горячая клавиша: Ctrl+O
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onCreateProject}
          aria-label="Новый проект (Ctrl+Shift+N)"
          className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--accent)]/50 hover:bg-[var(--card)]/80 focus-visible:ring-1 focus-visible:ring-[var(--primary)] cursor-pointer"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--muted)] text-[var(--accent)]">
            <FolderPlus className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <div className="text-xs font-medium text-[var(--foreground)]">
              Новый проект по шаблону
            </div>
            <div className="text-[10px] text-[var(--muted-foreground)]">
              Горячая клавиша: Ctrl+Shift+N
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenFolder}
          aria-label="Клонировать локальный репозиторий Git"
          className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--border)] hover:bg-[var(--card)]/80 focus-visible:ring-1 focus-visible:ring-[var(--primary)] cursor-pointer"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--muted)] text-[var(--muted-foreground)]">
            <GitBranch className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <div className="text-xs font-medium text-[var(--foreground)]">
              Клонировать репозиторий...
            </div>
            <div className="text-[10px] text-[var(--muted-foreground)]">
              Git Clone по локальному пути
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenWizard}
          aria-label="Настройки среды и оборудования"
          className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--border)] hover:bg-[var(--card)]/80 focus-visible:ring-1 focus-visible:ring-[var(--primary)] cursor-pointer"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--muted)] text-[var(--muted-foreground)]">
            <Settings className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <div className="text-xs font-medium text-[var(--foreground)]">
              Настройки оборудования
            </div>
            <div className="text-[10px] text-[var(--muted-foreground)]">
              Тюнинг VRAM, лимиты CPU, профили
            </div>
          </div>
        </button>
      </div>
    </div>
  );
};
