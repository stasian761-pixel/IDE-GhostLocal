import { AlertCircle, Unlock } from 'lucide-react';
import type React from 'react';

interface IndexLockBannerProps {
  pid: number | null;
  isLoading: boolean;
  onUnlock: () => void;
}

export const IndexLockBanner: React.FC<IndexLockBannerProps> = ({ pid, isLoading, onUnlock }) => {
  return (
    <div
      role="alert"
      className="p-3 bg-[#f59e0b]/10 border border-[#f59e0b]/30 rounded-md text-xs text-[#f59e0b] mb-3 flex flex-col gap-2"
    >
      <div className="flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0 text-[#f59e0b]" />
        <span className="font-semibold">Обнаружен замок .git/index.lock</span>
      </div>
      <p className="text-[#e2e8f0]/90">
        Операции Git заблокированы другим процессом {pid ? `(PID: ${pid})` : ''}. Если процесс
        завершился аварийно, снимите блокировку.
      </p>
      <button
        type="button"
        onClick={onUnlock}
        disabled={isLoading}
        aria-label="Снять блокировку index.lock"
        className="self-start px-2.5 py-1 bg-[#f59e0b] hover:bg-[#d97706] text-[#0E141C] font-medium rounded transition flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2E8F0]"
      >
        <Unlock className="w-3.5 h-3.5" />
        <span>Снять блокировку</span>
      </button>
    </div>
  );
};
