import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert, Square } from 'lucide-react';
import type React from 'react';
import type { PipelineStatus, TestExecutionReport } from '../../core/ipc/types';

interface SubagentStatusBadgeProps {
  status: PipelineStatus;
  iteration: number;
  testReport?: TestExecutionReport | null;
}

export const SubagentStatusBadge: React.FC<SubagentStatusBadgeProps> = ({
  status,
  iteration,
  testReport,
}) => {
  if (status === 'idle') return null;

  switch (status) {
    case 'coder_generating':
      return (
        <output
          aria-live="polite"
          className="flex items-center gap-2 rounded-lg border border-[#F6AD55]/40 bg-[#F6AD55]/10 px-3 py-1.5 text-xs text-[#F6AD55] animate-pulse block"
        >
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span className="font-medium">
            💻 Кодер генерирует реализацию (Итерация {iteration})...
          </span>
        </output>
      );

    case 'reviewer_verifying':
      return (
        <output
          aria-live="polite"
          className="flex items-center gap-2 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-3 py-1.5 text-xs text-[#38BDF8] animate-pulse block"
        >
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span className="font-medium">
            🔍 Ревьюер выполняет headless тесты (Vitest / Cargo)...
          </span>
        </output>
      );

    case 'review_passed':
      return (
        <output
          aria-live="polite"
          className="flex items-center justify-between rounded-lg border border-[#5BF0B8]/40 bg-[#123B2E]/60 px-3 py-1.5 text-xs text-[#5BF0B8] block"
        >
          <div className="flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#5BF0B8]" />
            <span>
              ✅ REVIEW PASSED:{' '}
              {testReport
                ? `${testReport.passedTests}/${testReport.totalTests} тестов пройдено`
                : 'Все проверки пройдены'}
            </span>
          </div>
          {testReport && (
            <span className="font-mono text-[10px] text-[#94A3B8]">
              {testReport.executionTimeMs} мс
            </span>
          )}
        </output>
      );

    case 'review_failed':
      return (
        <output
          aria-live="polite"
          className="flex items-center justify-between rounded-lg border border-[#F87171]/40 bg-[#4A1D24]/60 px-3 py-1.5 text-xs text-[#F87171] block"
        >
          <div className="flex items-center gap-1.5 font-medium">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#F87171]" />
            <span>
              ❌ REVIEW FAILED: {testReport?.failedTests ?? 1} тест упал. Запуск автоисправления...
            </span>
          </div>
          <span className="font-mono text-[10px] text-[#FCA5A5]">Итерация {iteration}</span>
        </output>
      );

    case 'max_iterations_exceeded':
      return (
        <output
          aria-live="polite"
          className="flex items-center gap-2 rounded-lg border border-[#E11D48]/50 bg-[#881337]/50 px-3 py-1.5 text-xs text-[#FDA4AF] block"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#FDA4AF]" />
          <span>⚠️ Превышен лимит 2 итераций самоисправления. Проверьте замечания Ревьюера.</span>
        </output>
      );

    case 'aborted':
      return (
        <output
          aria-live="polite"
          className="flex items-center gap-2 rounded-lg border border-[#1E293B] bg-[#0E141C] px-3 py-1.5 text-xs text-[#94A3B8] block"
        >
          <Square className="h-3.5 w-3.5 shrink-0" />
          <span>Генерация отменена пользователем</span>
        </output>
      );

    default:
      return null;
  }
};
