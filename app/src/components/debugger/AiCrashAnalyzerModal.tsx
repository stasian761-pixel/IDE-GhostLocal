import {
  AlertTriangle,
  BookOpen,
  Brain,
  Check,
  FileCode,
  Loader2,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useDebuggerStore } from '../../stores/debuggerStore';

interface AiCrashAnalyzerModalProps {
  projectId: string;
}

export const AiCrashAnalyzerModal: React.FC<AiCrashAnalyzerModalProps> = ({ projectId }) => {
  const activeCrash = useDebuggerStore((s) => s.activeCrashSnapshot);
  const isAnalyzing = useDebuggerStore((s) => s.isAnalyzingCrash);
  const isApplying = useDebuggerStore((s) => s.isApplyingPatch);
  const analyzeCrashWithAi = useDebuggerStore((s) => s.analyzeCrashWithAi);
  const applyCrashPatch = useDebuggerStore((s) => s.applyCrashPatch);
  const saveCrashToRules = useDebuggerStore((s) => s.saveCrashToRules);
  const closeCrashModal = useDebuggerStore((s) => s.closeCrashModal);
  const triggerInstantRollback = useCheckpointStore((s) => s.triggerInstantRollback);

  const [ruleSaved, setRuleSaved] = useState(false);
  const [patchApplied, setPatchApplied] = useState(false);

  if (!activeCrash) {
    return null;
  }

  const handleApplyFix = async () => {
    const res = await applyCrashPatch(projectId, activeCrash.id);
    if (res?.success) {
      setPatchApplied(true);
      setTimeout(() => {
        closeCrashModal();
      }, 1200);
    }
  };

  const handleSaveRule = async () => {
    const title = `Защита от сбоя: ${activeCrash.exceptionType} в ${activeCrash.filePath.split('/').pop()}`;
    const content = `Проблема: ${activeCrash.exceptionMessage}\nПервопричина: ${activeCrash.rootCauseAnalysis || 'Разыменование undefined свойства'}\nРекомендация: использовать опциональную цепочку ?. и дефолтные значения ??`;
    const ok = await saveCrashToRules(projectId, activeCrash.id, title, content);
    if (ok) {
      setRuleSaved(true);
    }
  };

  const handleRollback = () => {
    triggerInstantRollback();
    closeCrashModal();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Анализатор сбоев AI Crash Analyzer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E141C]/85 backdrop-blur-md p-4 animate-in fade-in duration-150 select-none"
    >
      <div className="w-full max-w-3xl flex flex-col bg-[#141B24] border border-[#F87171]/40 rounded-2xl shadow-2xl overflow-hidden text-[#E3EDF7]">
        {/* Header Alert */}
        <div className="flex items-center justify-between p-4 bg-[#F87171]/15 border-b border-[#F87171]/30">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#F87171] shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-[#F87171] uppercase tracking-wider">
                Перехвачен аварийный сбой: {activeCrash.exceptionType}
              </h2>
              <div className="text-xs text-[#CBD5E1] font-mono mt-0.5">
                {activeCrash.exceptionMessage}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={closeCrashModal}
            aria-label="Закрыть окно сбоя"
            className="p-1 rounded-lg text-[#8A9EB5] hover:text-[#E3EDF7] hover:bg-[#F87171]/20 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 flex flex-col gap-3 max-h-[70vh] overflow-y-auto">
          {/* Location & Code snippet */}
          <div className="flex items-center gap-2 text-xs font-mono text-[#8A9EB5]">
            <FileCode className="w-4 h-4 text-[#5BF0B8]" />
            <span className="text-[#E3EDF7]">{activeCrash.filePath}</span>
            <span className="text-[#5BF0B8]">:{activeCrash.lineNumber}</span>
          </div>

          <pre className="p-3 rounded-lg bg-[#0E141C] border border-[#2D3F58] font-mono text-xs text-[#CBD5E1] overflow-x-auto whitespace-pre-wrap leading-relaxed">
            {activeCrash.surroundingCode}
          </pre>

          {/* AI Root Cause Analysis & Patch */}
          {activeCrash.rootCauseAnalysis ? (
            <div className="flex flex-col gap-2 p-3 rounded-lg bg-[#161F2E] border border-[#5BF0B8]/30">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5BF0B8]">
                <Brain className="w-4 h-4" />
                <span>Диагностика первопричины (Qwen 2.5 Coder 7B):</span>
              </div>
              <div className="text-xs text-[#E3EDF7] leading-relaxed">
                {activeCrash.rootCauseAnalysis}
              </div>

              {activeCrash.proposedPatchDiff && (
                <div className="flex flex-col gap-1 mt-2">
                  <span className="text-[11px] font-semibold text-[#8A9EB5] font-mono">
                    Предложенный diff-патч:
                  </span>
                  <pre className="p-2.5 rounded bg-[#0E141C] border border-[#2D3F58] font-mono text-[11px] text-[#5BF0B8] overflow-x-auto whitespace-pre-wrap">
                    {activeCrash.proposedPatchDiff}
                  </pre>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between p-3 rounded-lg bg-[#161F2E] border border-[#2D3F58]">
              <span className="text-xs text-[#8A9EB5]">
                Автоматический AI-анализ первопричины сбоя:
              </span>
              <button
                type="button"
                onClick={() => analyzeCrashWithAi(projectId, activeCrash.id)}
                disabled={isAnalyzing}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5BF0B8] hover:bg-[#4AE3A8] text-[#0E141C] text-xs font-semibold transition-all disabled:opacity-50"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Анализирую...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Анализировать сбой</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between p-3 border-t border-[#2D3F58] bg-[#121922]">
          <button
            type="button"
            onClick={handleRollback}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2D3F58]/50 hover:bg-[#2D3F58] text-[#CBD5E1] text-xs font-medium transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#FACC15]" />
            <span>Откатить к чекпоинту (Ctrl+Alt+Z)</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveRule}
              disabled={ruleSaved}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#9B77F5]/20 hover:bg-[#9B77F5]/30 border border-[#9B77F5]/40 text-[#9B77F5] text-xs font-medium transition-colors disabled:opacity-60"
            >
              {ruleSaved ? <Check className="w-3.5 h-3.5" /> : <BookOpen className="w-3.5 h-3.5" />}
              <span>{ruleSaved ? 'Сохранено в @rules' : 'Сохранить в @rules'}</span>
            </button>

            {activeCrash.proposedPatchDiff && (
              <button
                type="button"
                onClick={handleApplyFix}
                disabled={isApplying || patchApplied}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5BF0B8] hover:bg-[#4AE3A8] text-[#0E141C] text-xs font-bold transition-all shadow-lg shadow-[#5BF0B8]/10 disabled:opacity-60"
              >
                {patchApplied ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Применено!</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Применить AI-патч</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
