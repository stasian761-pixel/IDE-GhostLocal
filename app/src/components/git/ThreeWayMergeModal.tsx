import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Play,
  RotateCcw,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import type { ConflictHunk } from '../../core/ipc/types';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

// --- Subcomponent: Header (Rule 13: <= 50 lines) ---
interface MergeHeaderProps {
  filePath: string;
  totalHunks: number;
  onClose: () => void;
}
const MergeHeader: React.FC<MergeHeaderProps> = ({ filePath, totalHunks, onClose }) => (
  <div className="flex items-center justify-between px-4 py-3 border-b border-[#222f3e] bg-[#141b24]">
    <div className="flex items-center gap-2">
      <AlertTriangle className="w-5 h-5 text-[#f87171]" />
      <span className="font-semibold text-sm text-[#e2e8f0]">
        Разрешение конфликтов (3-Way Merge)
      </span>
      <span className="px-2 py-0.5 text-xs bg-[#222f3e] text-[#9b77f5] rounded font-mono truncate max-w-sm">
        {filePath}
      </span>
      <span className="text-xs text-[#94a3b8]">
        ({totalHunks} {totalHunks === 1 ? 'блок' : 'блоков'})
      </span>
    </div>
    <button
      type="button"
      onClick={onClose}
      aria-label="Закрыть окно разрешения конфликтов"
      className="p-1 hover:bg-[#222f3e] text-[#94a3b8] hover:text-[#e2e8f0] rounded transition"
    >
      <X className="w-4 h-4" />
    </button>
  </div>
);

// --- Subcomponent: Hunk Selection Toolbar (Rule 13: <= 50 lines) ---
interface HunkSelectionBarProps {
  currentHunkIndex: number;
  totalHunks: number;
  currentHunk: ConflictHunk | undefined;
  isAiResolving: boolean;
  onPrev: () => void;
  onNext: () => void;
  onResolve: (choice: 'ours' | 'theirs' | 'base') => void;
  onAiResolve: () => void;
}
const HunkSelectionBar: React.FC<HunkSelectionBarProps> = ({
  currentHunkIndex,
  totalHunks,
  currentHunk,
  isAiResolving,
  onPrev,
  onNext,
  onResolve,
  onAiResolve,
}) => (
  <div className="flex items-center justify-between px-4 py-2 bg-[#0e141c] border-b border-[#222f3e] text-xs">
    <div className="flex items-center gap-2">
      <span className="text-[#94a3b8] font-medium">
        Конфликт {totalHunks > 0 ? currentHunkIndex + 1 : 0} из {totalHunks}
      </span>
      <button
        type="button"
        disabled={currentHunkIndex <= 0}
        onClick={onPrev}
        aria-label="Предыдущий конфликт"
        className="p-1 rounded bg-[#141b24] hover:bg-[#222f3e] disabled:opacity-30 disabled:hover:bg-[#141b24] text-[#cbd5e1]"
      >
        <ChevronLeft className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        disabled={currentHunkIndex >= totalHunks - 1}
        onClick={onNext}
        aria-label="Следующий конфликт"
        className="p-1 rounded bg-[#141b24] hover:bg-[#222f3e] disabled:opacity-30 disabled:hover:bg-[#141b24] text-[#cbd5e1]"
      >
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
      {currentHunk?.isResolved && (
        <span className="px-1.5 py-0.5 text-[10px] bg-[#5bf0b8]/20 text-[#5bf0b8] rounded font-mono">
          Разрешено
        </span>
      )}
    </div>
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => onResolve('ours')}
        className="px-2.5 py-1 bg-[#5bf0b8]/15 hover:bg-[#5bf0b8]/25 text-[#5bf0b8] border border-[#5bf0b8]/30 rounded font-medium transition"
      >
        Принять Ours (Текущая)
      </button>
      <button
        type="button"
        onClick={() => onResolve('base')}
        className="px-2.5 py-1 bg-[#94a3b8]/15 hover:bg-[#94a3b8]/25 text-[#cbd5e1] border border-[#94a3b8]/30 rounded font-medium transition"
      >
        Принять Base (Предок)
      </button>
      <button
        type="button"
        onClick={() => onResolve('theirs')}
        className="px-2.5 py-1 bg-[#9b77f5]/15 hover:bg-[#9b77f5]/25 text-[#9b77f5] border border-[#9b77f5]/30 rounded font-medium transition"
      >
        Принять Theirs (Входящая)
      </button>
      <button
        type="button"
        disabled={isAiResolving}
        onClick={onAiResolve}
        className="flex items-center gap-1 px-3 py-1 bg-[#9b77f5] hover:bg-[#8254eb] text-[#0e141c] font-semibold rounded transition disabled:opacity-50"
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span>{isAiResolving ? 'Синтез AI...' : '✨ AI Резолв'}</span>
      </button>
    </div>
  </div>
);

// --- Subcomponent: Three Columns Grid (Rule 13: <= 50 lines) ---
interface ThreeColumnsGridProps {
  currentHunk: ConflictHunk | undefined;
}
const ThreeColumnsGrid: React.FC<ThreeColumnsGridProps> = ({ currentHunk }) => (
  <div className="grid grid-cols-3 gap-2 p-3 bg-[#0e141c] border-b border-[#222f3e] min-h-[160px] max-h-[220px] overflow-y-auto font-mono text-xs">
    {/* Ours Panel */}
    <div className="flex flex-col bg-[#141b24] border border-[#5bf0b8]/30 rounded p-2">
      <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#222f3e] text-[11px] font-semibold text-[#5bf0b8]">
        <span>Ours (Текущая ветка)</span>
        <span className="text-[10px] text-[#64748b]">HEAD</span>
      </div>
      <pre className="text-[#5bf0b8] whitespace-pre-wrap flex-1 overflow-x-auto">
        {currentHunk?.oursText || '(Пусто)'}
      </pre>
    </div>
    {/* Base Panel */}
    <div className="flex flex-col bg-[#141b24] border border-[#94a3b8]/30 rounded p-2">
      <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#222f3e] text-[11px] font-semibold text-[#94a3b8]">
        <span>Base (Общий предок)</span>
        <span className="text-[10px] text-[#64748b]">Ancestor</span>
      </div>
      <pre className="text-[#94a3b8] whitespace-pre-wrap flex-1 overflow-x-auto">
        {currentHunk?.baseText || '(Пусто)'}
      </pre>
    </div>
    {/* Theirs Panel */}
    <div className="flex flex-col bg-[#141b24] border border-[#9b77f5]/30 rounded p-2">
      <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#222f3e] text-[11px] font-semibold text-[#9b77f5]">
        <span>Theirs (Входящая ветка)</span>
        <span className="text-[10px] text-[#64748b]">Incoming</span>
      </div>
      <pre className="text-[#9b77f5] whitespace-pre-wrap flex-1 overflow-x-auto">
        {currentHunk?.theirsText || '(Пусто)'}
      </pre>
    </div>
  </div>
);

// --- Subcomponent: AI Explanation Card (Rule 13: <= 50 lines) ---
interface AiCardProps {
  explanation: string;
  confidence: number;
}
const AiExplanationCard: React.FC<AiCardProps> = ({ explanation, confidence }) => (
  <div className="mx-3 my-2 p-2.5 bg-[#9b77f5]/10 border border-[#9b77f5]/30 rounded text-xs flex items-start gap-2.5">
    <Bot className="w-4 h-4 text-[#9b77f5] shrink-0 mt-0.5" />
    <div className="flex-1 space-y-1">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[#9b77f5]">Синтез AI (Qwen 2.5 Coder)</span>
        <span className="text-[10px] px-1.5 py-0.2 bg-[#9b77f5]/20 text-[#9b77f5] rounded font-mono">
          Уверенность: {Math.round(confidence * 100)}%
        </span>
      </div>
      <p className="text-[#cbd5e1] leading-relaxed">{explanation}</p>
    </div>
  </div>
);

// --- Subcomponent: Result Preview Panel (Rule 13: <= 50 lines) ---
interface ResultPreviewProps {
  content: string;
}
const ResultPreviewPanel: React.FC<ResultPreviewProps> = ({ content }) => (
  <div className="flex-1 flex flex-col p-3 overflow-hidden bg-[#0e141c]">
    <div className="flex items-center justify-between pb-1.5 mb-1.5 text-xs text-[#94a3b8] font-medium border-b border-[#222f3e]">
      <span>Итоговое содержимое файла (Result Preview)</span>
      <span className="text-[10px] text-[#64748b]">Синхронизируется автоматически</span>
    </div>
    <div className="flex-1 overflow-auto bg-[#141b24] p-3 rounded border border-[#222f3e] font-mono text-xs text-[#e2e8f0] whitespace-pre leading-5">
      {content || '(Нет содержимого)'}
    </div>
  </div>
);

// --- Subcomponent: Footer Actions (Rule 13: <= 50 lines) ---
interface MergeFooterProps {
  isVerifying: boolean;
  isLoading: boolean;
  isPassed: boolean | null;
  verificationMsg: string | null;
  onRunTests: () => void;
  onComplete: () => void;
  onAbort: () => void;
}
const MergeFooter: React.FC<MergeFooterProps> = ({
  isVerifying,
  isLoading,
  isPassed,
  verificationMsg,
  onRunTests,
  onComplete,
  onAbort,
}) => (
  <div className="flex items-center justify-between px-4 py-2.5 bg-[#141b24] border-t border-[#222f3e] text-xs">
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={isVerifying}
        onClick={onRunTests}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#222f3e] hover:bg-[#2a3a4d] text-[#e2e8f0] rounded font-medium transition disabled:opacity-50"
      >
        <Play className="w-3.5 h-3.5 text-[#5bf0b8]" />
        <span>{isVerifying ? 'Тестирование...' : '🧪 Запустить тесты'}</span>
      </button>
      {isPassed === true && (
        <span className="flex items-center gap-1 text-[11px] text-[#5bf0b8] font-medium">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Тесты успешно пройдены</span>
        </span>
      )}
      {isPassed === false && (
        <span className="flex items-center gap-1 text-[11px] text-[#f87171] font-medium truncate max-w-xs">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{verificationMsg || 'Тесты провалены'}</span>
        </span>
      )}
    </div>
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={isLoading}
        onClick={onAbort}
        className="flex items-center gap-1 px-3 py-1.5 bg-[#f87171]/15 hover:bg-[#f87171]/25 text-[#f87171] border border-[#f87171]/30 rounded font-medium transition disabled:opacity-50"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>Отменить слияние (Abort)</span>
      </button>
      <button
        type="button"
        disabled={isLoading}
        onClick={onComplete}
        className="flex items-center gap-1 px-3.5 py-1.5 bg-[#5bf0b8] hover:bg-[#4ae0a5] text-[#0e141c] font-semibold rounded transition disabled:opacity-50"
      >
        <Check className="w-4 h-4" />
        <span>Завершить слияние файла</span>
      </button>
    </div>
  </div>
);

// --- Main Container: ThreeWayMergeModal (Rule 13: <= 50 lines) ---
export const ThreeWayMergeModal: React.FC = () => {
  const projectPath = useWorkspaceStore((state) => state.projectPath);

  // Atomic selectors per Rules 06 & 13
  const isMergeModalOpen = useGitStore((s) => s.isMergeModalOpen);
  const activeConflictFile = useGitStore((s) => s.activeConflictFile);
  const conflictData = useGitStore((s) => s.conflictData);
  const isAiResolving = useGitStore((s) => s.isAiResolvingConflict);
  const aiResolution = useGitStore((s) => s.aiConflictResolution);
  const verification = useGitStore((s) => s.mergeVerification);
  const isVerifying = useGitStore((s) => s.isVerifyingTests);
  const isLoading = useGitStore((s) => s.isLoading);

  const setMergeModalOpen = useGitStore((s) => s.setMergeModalOpen);
  const resolveChoice = useGitStore((s) => s.resolveConflictChoice);
  const aiResolve = useGitStore((s) => s.aiResolveConflict);
  const runTests = useGitStore((s) => s.runMergeTests);
  const completeMerge = useGitStore((s) => s.completeConflictResolution);
  const abortMerge = useGitStore((s) => s.abortMerge);

  const [hunkIndex, setHunkIndex] = useState(0);

  useEffect(() => {
    if (!isMergeModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMergeModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMergeModalOpen, setMergeModalOpen]);

  if (!isMergeModalOpen || !activeConflictFile) return null;

  const hunks = conflictData?.hunks || [];
  const currentHunk = hunks[hunkIndex];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Трехпанельный редактор разрешения конфликтов слияния"
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) setMergeModalOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setMergeModalOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-6"
    >
      <div className="flex flex-col w-full max-w-6xl h-[85vh] bg-[#0e141c] border border-[#222f3e] rounded-xl shadow-2xl overflow-hidden">
        <MergeHeader
          filePath={activeConflictFile}
          totalHunks={hunks.length}
          onClose={() => setMergeModalOpen(false)}
        />
        <HunkSelectionBar
          currentHunkIndex={hunkIndex}
          totalHunks={hunks.length}
          currentHunk={currentHunk}
          isAiResolving={isAiResolving}
          onPrev={() => setHunkIndex((i) => Math.max(0, i - 1))}
          onNext={() => setHunkIndex((i) => Math.min(hunks.length - 1, i + 1))}
          onResolve={(c) =>
            currentHunk && resolveChoice(activeConflictFile, currentHunk.hunkId, c, projectPath)
          }
          onAiResolve={() => aiResolve(activeConflictFile, currentHunk?.hunkId, null, projectPath)}
        />
        <ThreeColumnsGrid currentHunk={currentHunk} />
        {aiResolution && (
          <AiExplanationCard
            explanation={aiResolution.explanation}
            confidence={aiResolution.confidenceScore}
          />
        )}
        <ResultPreviewPanel
          content={
            hunks.map((h) => h.resolvedText ?? h.oursText).join('\n') ||
            conflictData?.oursContent ||
            ''
          }
        />
        <MergeFooter
          isVerifying={isVerifying}
          isLoading={isLoading}
          isPassed={verification ? verification.passed : null}
          verificationMsg={verification?.outputLog || null}
          onRunTests={() => runTests(null, projectPath)}
          onComplete={() => completeMerge(activeConflictFile, projectPath)}
          onAbort={() => abortMerge(projectPath)}
        />
      </div>
    </div>
  );
};
