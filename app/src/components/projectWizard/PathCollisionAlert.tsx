import { AlertTriangle, Sparkles } from 'lucide-react';
import type React from 'react';
import type { ValidatePathResponse } from '../../core/ipc/projectWizardTypes';

export interface PathCollisionAlertProps {
  validation: ValidatePathResponse;
  onApplySuggestedName: () => void;
}

export const PathCollisionAlert: React.FC<PathCollisionAlertProps> = ({
  validation,
  onApplySuggestedName,
}) => {
  if (!validation.isCollision) {
    return null;
  }

  return (
    <div
      role="alert"
      className="flex flex-col gap-2.5 rounded-xl border border-[var(--warning,var(--accent))]/60 bg-[var(--warning,var(--accent))]/10 p-3.5 text-xs"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning,var(--accent))]" />
        <div className="space-y-1">
          <div className="font-semibold text-[var(--foreground)]">
            Обнаружена коллизия каталога (папка не пуста)
          </div>
          <p className="text-[11px] text-[var(--muted-foreground)]">
            В папке{' '}
            <span className="font-mono text-[var(--foreground)]">{validation.fullPath}</span> уже
            находится объектов: {validation.fileCountInTarget}. Перезапись существующих файлов
            заблокирована политикой безопасности.
          </p>
        </div>
      </div>

      {validation.suggestedResolvedName && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={onApplySuggestedName}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--warning,var(--accent))] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Создать как {validation.suggestedResolvedName}</span>
          </button>
        </div>
      )}
    </div>
  );
};
