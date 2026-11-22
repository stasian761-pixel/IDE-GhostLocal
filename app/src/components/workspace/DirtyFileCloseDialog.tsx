import { AlertTriangle } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import type { EditorTab } from '../../core/ipc/types';

interface DirtyFileCloseDialogProps {
  tab: EditorTab;
  onSaveAndClose: () => void;
  onDiscardAndClose: () => void;
  onCancel: () => void;
}

export const DirtyFileCloseDialog: React.FC<DirtyFileCloseDialogProps> = ({
  tab,
  onSaveAndClose,
  onDiscardAndClose,
  onCancel,
}) => {
  const saveBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    saveBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="dirty-dialog-title"
      aria-describedby="dirty-dialog-desc"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center bg-[#0E141C]/80 backdrop-blur-sm p-4 border-none animate-in fade-in duration-150"
    >
      <div className="w-full max-w-md rounded-xl border border-[#1E293B] bg-[#141B24] p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h3 id="dirty-dialog-title" className="text-sm font-semibold text-[#E2E8F0]">
              Несохраненные изменения
            </h3>
            <p id="dirty-dialog-desc" className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
              Файл <span className="font-mono text-[#5BF0B8]">{tab.fileName}</span> был изменен.
              Сохранить внесенные изменения перед закрытием вкладки?
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#1E293B] pt-4">
          <button
            type="button"
            onClick={onCancel}
            aria-label="Отменить закрытие"
            className="rounded-lg border border-[#1E293B] bg-[#0E141C] px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={onDiscardAndClose}
            aria-label="Закрыть без сохранения"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 focus-visible:ring-1 focus-visible:ring-red-400"
          >
            Не сохранять
          </button>
          <button
            ref={saveBtnRef}
            type="button"
            onClick={onSaveAndClose}
            aria-label="Сохранить и закрыть вкладку"
            className="rounded-lg bg-[#5BF0B8] px-3.5 py-1.5 text-xs font-semibold text-[#0E141C] hover:bg-[#5BF0B8]/90 focus-visible:ring-2 focus-visible:ring-[#5BF0B8] focus-visible:ring-offset-1 focus-visible:ring-offset-[#141B24]"
          >
            Сохранить
          </button>
        </div>
      </div>
    </dialog>
  );
};
