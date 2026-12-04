import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CrashDiagnosticSnapshot } from '../../core/ipc/types';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { AiCrashAnalyzerModal } from './AiCrashAnalyzerModal';

describe('AiCrashAnalyzerModal Component (TASK-033 / FEAT-SCR10-021)', () => {
  const analyzeCrashWithAiMock = vi.fn();
  const applyCrashPatchMock = vi.fn();
  const saveCrashToRulesMock = vi.fn();
  const closeCrashModalMock = vi.fn();
  const triggerInstantRollbackMock = vi.fn();

  const mockSnapshot: CrashDiagnosticSnapshot = {
    id: 'crash-123',
    projectId: 'proj-abc',
    sessionId: 'sess-xyz',
    exceptionType: 'TypeError',
    exceptionMessage: "Cannot read properties of undefined (reading 'calculateTotal')",
    filePath: 'src/services/billing.ts',
    lineNumber: 42,
    stackTraceRaw: 'TypeError: Cannot read properties...\n    at calculateTotal (billing.ts:42:15)',
    localScopeSnapshot: {
      account: 'null',
      items: '[{ id: 1, price: 100 }]',
    },
    surroundingCode:
      '40: const invoice = getInvoice();\n41: // crash here\n42: const total = account.calculateTotal(items);',
    createdAt: '2026-11-28T10:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useDebuggerStore.getState().reset();
    useCheckpointStore.getState().reset();

    useDebuggerStore.setState({
      analyzeCrashWithAi: analyzeCrashWithAiMock,
      applyCrashPatch: applyCrashPatchMock,
      saveCrashToRules: saveCrashToRulesMock,
      closeCrashModal: closeCrashModalMock,
    });

    useCheckpointStore.setState({
      triggerInstantRollback: triggerInstantRollbackMock,
    });
  });

  it('renders nothing when activeCrashSnapshot is null', () => {
    useDebuggerStore.setState({ activeCrashSnapshot: null });
    const { container } = render(<AiCrashAnalyzerModal projectId="proj-abc" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders crash details when activeCrashSnapshot is provided', () => {
    useDebuggerStore.setState({ activeCrashSnapshot: mockSnapshot });
    render(<AiCrashAnalyzerModal projectId="proj-abc" />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Перехвачен аварийный сбой: TypeError')).toBeInTheDocument();
    expect(
      screen.getByText("Cannot read properties of undefined (reading 'calculateTotal')"),
    ).toBeInTheDocument();
    expect(screen.getByText('src/services/billing.ts')).toBeInTheDocument();
    expect(screen.getByText(':42')).toBeInTheDocument();
    expect(screen.getByText(/const total = account\.calculateTotal\(items\);/)).toBeInTheDocument();
  });

  it('calls closeCrashModal when close button is clicked', () => {
    useDebuggerStore.setState({ activeCrashSnapshot: mockSnapshot });
    render(<AiCrashAnalyzerModal projectId="proj-abc" />);

    const closeBtn = screen.getByRole('button', { name: /Закрыть окно сбоя/i });
    fireEvent.click(closeBtn);

    expect(closeCrashModalMock).toHaveBeenCalledTimes(1);
  });

  it('triggers AI crash analysis when "Анализировать сбой" button is clicked', () => {
    useDebuggerStore.setState({ activeCrashSnapshot: mockSnapshot });
    render(<AiCrashAnalyzerModal projectId="proj-abc" />);

    const analyzeBtn = screen.getByRole('button', { name: /Анализировать сбой/i });
    fireEvent.click(analyzeBtn);

    expect(analyzeCrashWithAiMock).toHaveBeenCalledWith('proj-abc', 'crash-123');
  });

  it('displays loading state while analyzing crash', () => {
    useDebuggerStore.setState({
      activeCrashSnapshot: mockSnapshot,
      isAnalyzingCrash: true,
    });
    render(<AiCrashAnalyzerModal projectId="proj-abc" />);

    expect(screen.getByText(/Анализирую\.\.\./i)).toBeInTheDocument();
  });

  it('renders Root Cause Analysis and proposed patch diff when available', () => {
    const analyzedSnapshot: CrashDiagnosticSnapshot = {
      ...mockSnapshot,
      rootCauseAnalysis:
        'Переменная account не инициализирована (null), вызов calculateTotal невозможен.',
      proposedPatchDiff:
        '@@ -42,1 +42,1 @@\n- const total = account.calculateTotal(items);\n+ const total = account?.calculateTotal?.(items) ?? 0;',
    };

    useDebuggerStore.setState({ activeCrashSnapshot: analyzedSnapshot });
    render(<AiCrashAnalyzerModal projectId="proj-abc" />);

    expect(screen.getByText('Диагностика первопричины (Qwen 2.5 Coder 7B):')).toBeInTheDocument();
    expect(screen.getByText(/Переменная account не инициализирована/)).toBeInTheDocument();
    expect(screen.getByText('Предложенный diff-патч:')).toBeInTheDocument();
    expect(
      screen.getByText((content) => content.includes('account?.calculateTotal')),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Применить AI-патч/i })).toBeInTheDocument();
  });

  it('applies patch and closes modal on success', async () => {
    vi.useFakeTimers();
    const analyzedSnapshot: CrashDiagnosticSnapshot = {
      ...mockSnapshot,
      rootCauseAnalysis: 'Root cause explanation',
      proposedPatchDiff: 'diff content',
    };

    applyCrashPatchMock.mockResolvedValueOnce({
      success: true,
      appliedFiles: ['src/services/billing.ts'],
      message: 'Патч применен',
    });

    useDebuggerStore.setState({ activeCrashSnapshot: analyzedSnapshot });
    render(<AiCrashAnalyzerModal projectId="proj-abc" />);

    const applyBtn = screen.getByRole('button', { name: /Применить AI-патч/i });
    await act(async () => {
      fireEvent.click(applyBtn);
    });

    expect(applyCrashPatchMock).toHaveBeenCalledWith('proj-abc', 'crash-123');
    expect(screen.getByText('Применено!')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1300);
    });

    expect(closeCrashModalMock).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('saves crash diagnosis into @rules memory', async () => {
    saveCrashToRulesMock.mockResolvedValueOnce(true);

    useDebuggerStore.setState({ activeCrashSnapshot: mockSnapshot });
    render(<AiCrashAnalyzerModal projectId="proj-abc" />);

    const saveRuleBtn = screen.getByRole('button', { name: /Сохранить в @rules/i });
    await act(async () => {
      fireEvent.click(saveRuleBtn);
    });

    expect(saveCrashToRulesMock).toHaveBeenCalledWith(
      'proj-abc',
      'crash-123',
      expect.stringContaining('Защита от сбоя: TypeError'),
      expect.stringContaining("Cannot read properties of undefined (reading 'calculateTotal')"),
    );

    expect(screen.getByText('Сохранено в @rules')).toBeInTheDocument();
  });

  it('triggers instant rollback and closes modal on rollback button click', () => {
    useDebuggerStore.setState({ activeCrashSnapshot: mockSnapshot });
    render(<AiCrashAnalyzerModal projectId="proj-abc" />);

    const rollbackBtn = screen.getByRole('button', {
      name: /Откатить к чекпоинту \(Ctrl\+Alt\+Z\)/i,
    });
    fireEvent.click(rollbackBtn);

    expect(triggerInstantRollbackMock).toHaveBeenCalledTimes(1);
    expect(closeCrashModalMock).toHaveBeenCalledTimes(1);
  });
});
