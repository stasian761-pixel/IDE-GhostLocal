import { AlertTriangle, Disc, FileCode, Save, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

export interface UnsavedChangesConflictDialogProps {
  onCancel?: () => void;
  onSaveAndRollback?: () => void;
  onDiscardAndRollback?: () => void;
}

export const UnsavedChangesConflictDialog: React.FC<UnsavedChangesConflictDialogProps> = ({
  onCancel,
  onSaveAndRollback,
  onDiscardAndRollback,
}) => {
  const conflictDialogOpen = useCheckpointStore((state) => state.conflictDialogOpen);
  const setConflictDialogOpen = useCheckpointStore((state) => state.setConflictDialogOpen);
  const discardAndRollback = useCheckpointStore((state) => state.discardAndRollback);
  const saveAndRollback = useCheckpointStore((state) => state.saveAndRollback);
  const isRollingBack = useCheckpointStore((state) => state.isRollingBack);

  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const dirtyTabs = openTabs.filter((t) => t.isDirty);

  const saveButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (conflictDialogOpen) {
      saveButtonRef.current?.focus();
    }
  }, [conflictDialogOpen]);

  if (!conflictDialogOpen) {
    return null;
  }

  const handleCancel = () => {
    setConflictDialogOpen(false);
    onCancel?.();
  };

  const handleSaveAndRollback = async () => {
    await saveAndRollback();
    onSaveAndRollback?.();
  };

  const handleDiscardAndRollback = async () => {
    await discardAndRollback();
    onDiscardAndRollback?.();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      handleCancel();
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="conflict-dialog-title"
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center bg-[#0E141C]/80 backdrop-blur-sm p-4 border-none animate-in fade-in duration-150"
    >
      <div className="relative w-full max-w-lg rounded-xl border border-[#2A374A] bg-[#141B24] p-6 shadow-2xl text-[#E2E8F0]">
        {/* Header */}
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="flex-1">
            <h2 id="conflict-dialog-title" className="text-lg font-semibold text-[#F1F5F9]">
              Обнаружены несохраненные изменения
            </h2>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Перед откатом к предыдущему состоянию в проекте есть открытые вкладки с несохраненным
              кодом. Выберите способ обработки правок:
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Закрыть диалог"
            className="rounded-lg p-1 text-[#64748B] hover:bg-[#1E293B] hover:text-[#E2E8F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Dirty files list */}
        {dirtyTabs.length > 0 && (
          <div className="mt-4 max-h-36 overflow-y-auto rounded-lg border border-[#1E293B] bg-[#0E141C] p-3">
            <div className="text-xs font-medium text-[#64748B] uppercase tracking-wider mb-2">
              Несохраненные файлы ({dirtyTabs.length}):
            </div>
            <ul className="space-y-1.5 text-xs font-mono">
              {dirtyTabs.map((tab) => (
                <li key={tab.id} className="flex items-center gap-2 text-[#CBD5E1]">
                  <FileCode className="h-3.5 w-3.5 text-[#5BF0B8]" />
                  <span className="truncate">{tab.filePath}</span>
                  <span className="text-amber-400 font-sans text-[10px] ml-auto shrink-0">
                    ● изменено
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-6 flex flex-col sm:flex-row gap-2.5 sm:justify-end">
          <button
            type="button"
            onClick={handleCancel}
            disabled={isRollingBack}
            className="inline-flex items-center justify-center rounded-lg border border-[#2A374A] bg-[#1E293B] px-4 py-2 text-sm font-medium text-[#CBD5E1] hover:bg-[#2A374A] hover:text-white active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Отмена (Esc)
          </button>
          <button
            type="button"
            onClick={handleDiscardAndRollback}
            disabled={isRollingBack}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm font-medium text-red-400 hover:bg-red-500/25 hover:border-red-400 hover:text-white active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Disc className="h-4 w-4" />
            Сбросить и откатить
          </button>
          <button
            ref={saveButtonRef}
            type="button"
            onClick={handleSaveAndRollback}
            disabled={isRollingBack}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#5BF0B8] px-4 py-2 text-sm font-semibold text-[#0E141C] hover:bg-[#4AE2A7] hover:shadow-[0_0_15px_rgba(91,240,184,0.4)] active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="h-4 w-4" />
            {isRollingBack ? 'Откат...' : 'Сохранить и откатить'}
          </button>
        </div>
      </div>
    </dialog>
  );
};
