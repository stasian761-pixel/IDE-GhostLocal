import { CheckCircle2, Lightbulb, X } from 'lucide-react';
import type React from 'react';
import { useCheckpointStore } from '../../stores/checkpointStore';

export interface PostRollbackSynergyBannerProps {
  onLearnFromMistake?: (checkpointId?: string) => void;
}

export const PostRollbackSynergyBanner: React.FC<PostRollbackSynergyBannerProps> = ({
  onLearnFromMistake,
}) => {
  const bannerVisible = useCheckpointStore((state) => state.bannerVisible);
  const lastRollbackResult = useCheckpointStore((state) => state.lastRollbackResult);
  const dismissBanner = useCheckpointStore((state) => state.dismissBanner);

  if (!bannerVisible || !lastRollbackResult) {
    return null;
  }

  const handleLearn = () => {
    onLearnFromMistake?.(lastRollbackResult.rolledBackToCheckpointId);
  };

  return (
    <output
      aria-live="polite"
      className="fixed bottom-8 left-1/2 -translate-x-1/2 z-40 flex items-center gap-4 rounded-xl border border-[#5BF0B8]/40 bg-[#141B24]/95 px-5 py-3 shadow-2xl backdrop-blur-md text-[#E2E8F0] animate-in slide-in-from-bottom-3 duration-200"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#5BF0B8]/15 text-[#5BF0B8]">
        <CheckCircle2 className="h-5 w-5" />
      </div>

      <div className="flex flex-col text-xs sm:text-sm">
        <div className="flex items-center gap-2 font-medium text-[#F1F5F9]">
          <span>Проект успешно откатан через Safe Undo</span>
          <span className="rounded-full bg-[#5BF0B8]/20 px-2 py-0.5 text-[11px] font-mono text-[#5BF0B8]">
            ⚡ {lastRollbackResult.elapsedMs} мс
          </span>
        </div>
        <span className="text-xs text-[#94A3B8]">
          Восстановлено файлов: {lastRollbackResult.restoredFilesCount}. Создан защитный снимок.
        </span>
      </div>

      <div className="flex items-center gap-2 ml-2">
        <button
          type="button"
          onClick={handleLearn}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#9B77F5]/40 bg-[#9B77F5]/15 px-3 py-1.5 text-xs font-medium text-[#C4B5FD] cursor-pointer active:scale-[0.96] hover:bg-[#9B77F5]/35 hover:text-white hover:border-[#9B77F5]/60 hover:shadow-[0_0_14px_rgba(155,119,245,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9B77F5] transition-all duration-150"
        >
          <Lightbulb className="h-3.5 w-3.5 text-[#9B77F5]" />
          <span>Обучить на ошибке</span>
        </button>

        <button
          type="button"
          onClick={dismissBanner}
          aria-label="Скрыть уведомление"
          className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#1E293B] hover:text-[#E2E8F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </output>
  );
};
