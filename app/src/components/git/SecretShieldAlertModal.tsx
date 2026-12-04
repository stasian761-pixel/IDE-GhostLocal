import { AlertTriangle, KeyRound, ShieldAlert, X } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect } from 'react';
import { useGitStore } from '../../stores/gitStore';

export const SecretShieldAlertModal: React.FC = () => {
  const isSecretAlertModalOpen = useGitStore((s) => s.isSecretAlertModalOpen);
  const secretScanResult = useGitStore((s) => s.secretScanResult);
  const setSecretAlertModalOpen = useGitStore((s) => s.setSecretAlertModalOpen);
  const clearSecretViolations = useGitStore((s) => s.clearSecretViolations);

  const handleClose = useCallback(() => {
    setSecretAlertModalOpen(false);
    clearSecretViolations();
  }, [setSecretAlertModalOpen, clearSecretViolations]);

  useEffect(() => {
    if (!isSecretAlertModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSecretAlertModalOpen, handleClose]);

  if (!isSecretAlertModalOpen || !secretScanResult || secretScanResult.isAllowed) {
    return null;
  }

  const scanMs = (secretScanResult.scanTimeMicros / 1000).toFixed(2);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0E141C]/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={handleClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') handleClose();
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Окно предупреждения об утечке секретов"
        tabIndex={-1}
        className="bg-[#141B24] border border-[#f87171]/40 rounded-lg max-w-2xl w-full p-5 shadow-2xl flex flex-col gap-4 text-xs select-none"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between border-b border-[#222F3E] pb-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded bg-[#f87171]/15 text-[#f87171]">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#E2E8F0]">
                  Защита от утечки секретов (Air-Gapped Shield)
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#f87171]/20 text-[#f87171] border border-[#f87171]/30">
                  Коммит заблокирован
                </span>
              </div>
              <p className="text-[#94A3B8] text-[11px] mt-0.5">
                Обнаружены конфиденциальные ключи или файлы. Предотвращена утечка секретов в
                репозиторий.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Закрыть окно предупреждения"
            className="p-1 rounded text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1A2332] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Violations List */}
        <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
          {secretScanResult.violations.map((violation, idx) => (
            <div
              key={`${violation.filePath}-${violation.lineNumber}-${idx}`}
              className="p-3 rounded bg-[#0E141C] border border-[#f87171]/25 flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-1.5 text-[#f87171] font-semibold">
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>{violation.secretType}</span>
                </div>
                <span className="text-[#94A3B8] font-mono text-[10px]">
                  {violation.filePath}:{violation.lineNumber}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[#64748B] text-[10px]">Сниппет:</span>
                <code className="px-2 py-0.5 rounded bg-[#141B24] border border-[#222F3E] text-[#f87171] font-mono text-[11px]">
                  {violation.maskedSnippet}
                </code>
                {violation.entropyScore > 0 && (
                  <span className="text-[#94A3B8] text-[10px] ml-auto">
                    Энтропия: {violation.entropyScore} бит
                  </span>
                )}
              </div>

              <div className="flex items-start gap-1 text-[11px] text-[#94A3B8] mt-0.5">
                <AlertTriangle className="w-3 h-3 text-[#FBBF24] shrink-0 mt-0.5" />
                <span>{violation.suggestion}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Footer with SLA info and action button */}
        <div className="flex items-center justify-between pt-3 border-t border-[#222F3E]">
          <span className="text-[10px] text-[#64748B]">
            Время экспресс-сканирования: {scanMs} мс (SLA ≤ 15 мс)
          </span>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Понятно, исправить секреты"
            className="px-4 py-1.5 rounded bg-[#f87171] hover:bg-[#ef4444] text-[#0E141C] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f87171]"
          >
            Понятно, исправлю
          </button>
        </div>
      </div>
    </div>
  );
};
