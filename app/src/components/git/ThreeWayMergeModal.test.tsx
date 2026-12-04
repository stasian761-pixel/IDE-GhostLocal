import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { ThreeWayMergeModal } from './ThreeWayMergeModal';

describe('ThreeWayMergeModal (TASK-029 / FEAT-SCR09-020)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitStore.getState().reset();
    useWorkspaceStore.setState({ projectPath: '/workspace/test' });
  });

  it('renders nothing when modal is closed', () => {
    useGitStore.setState({ isMergeModalOpen: false, activeConflictFile: null });
    const { container } = render(<ThreeWayMergeModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders modal with 3 columns (Ours, Base, Theirs) and active file', () => {
    useGitStore.setState({
      isMergeModalOpen: true,
      activeConflictFile: 'src/lib.rs',
      conflictData: {
        filePath: 'src/lib.rs',
        baseContent: 'fn base() {}',
        oursContent: 'fn ours() {}',
        theirsContent: 'fn theirs() {}',
        totalConflicts: 1,
        remainingConflicts: 1,
        hunks: [
          {
            hunkId: 0,
            baseText: 'fn base() {}',
            oursText: 'fn ours() {}',
            theirsText: 'fn theirs() {}',
            startLineOurs: 1,
            startLineTheirs: 1,
            resolvedText: null,
            isResolved: false,
          },
        ],
      },
    });

    render(<ThreeWayMergeModal />);

    expect(screen.getByText('Разрешение конфликтов (3-Way Merge)')).toBeInTheDocument();
    expect(screen.getByText('src/lib.rs')).toBeInTheDocument();
    expect(screen.getByText(/Ours \(Текущая ветка\)/)).toBeInTheDocument();
    expect(screen.getByText(/Base \(Общий предок\)/)).toBeInTheDocument();
    expect(screen.getByText(/Theirs \(Входящая ветка\)/)).toBeInTheDocument();
    expect(screen.getAllByText('fn ours() {}').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('fn base() {}')).toBeInTheDocument();
    expect(screen.getByText('fn theirs() {}')).toBeInTheDocument();
  });

  it('calls resolveConflictChoice when selecting Ours, Base or Theirs', () => {
    const mockResolve = vi.fn();
    useGitStore.setState({
      isMergeModalOpen: true,
      activeConflictFile: 'src/lib.rs',
      resolveConflictChoice: mockResolve,
      conflictData: {
        filePath: 'src/lib.rs',
        baseContent: '',
        oursContent: 'ours',
        theirsContent: 'theirs',
        totalConflicts: 1,
        remainingConflicts: 1,
        hunks: [
          {
            hunkId: 0,
            baseText: '',
            oursText: 'ours',
            theirsText: 'theirs',
            startLineOurs: 1,
            startLineTheirs: 1,
            resolvedText: null,
            isResolved: false,
          },
        ],
      },
    });

    render(<ThreeWayMergeModal />);

    fireEvent.click(screen.getByText('Принять Ours (Текущая)'));
    expect(mockResolve).toHaveBeenCalledWith('src/lib.rs', 0, 'ours', '/workspace/test');

    fireEvent.click(screen.getByText('Принять Base (Предок)'));
    expect(mockResolve).toHaveBeenCalledWith('src/lib.rs', 0, 'base', '/workspace/test');

    fireEvent.click(screen.getByText('Принять Theirs (Входящая)'));
    expect(mockResolve).toHaveBeenCalledWith('src/lib.rs', 0, 'theirs', '/workspace/test');
  });

  it('triggers AI synthesis when clicking ✨ AI Резолв', () => {
    const mockAiResolve = vi.fn();
    useGitStore.setState({
      isMergeModalOpen: true,
      activeConflictFile: 'src/lib.rs',
      aiResolveConflict: mockAiResolve,
      conflictData: {
        filePath: 'src/lib.rs',
        baseContent: '',
        oursContent: 'ours',
        theirsContent: 'theirs',
        totalConflicts: 1,
        remainingConflicts: 1,
        hunks: [
          {
            hunkId: 0,
            baseText: '',
            oursText: 'ours',
            theirsText: 'theirs',
            startLineOurs: 1,
            startLineTheirs: 1,
            resolvedText: null,
            isResolved: false,
          },
        ],
      },
    });

    render(<ThreeWayMergeModal />);

    fireEvent.click(screen.getByText('✨ AI Резолв'));
    expect(mockAiResolve).toHaveBeenCalledWith('src/lib.rs', 0, null, '/workspace/test');
  });

  it('renders AI explanation card when AI resolution is available', () => {
    useGitStore.setState({
      isMergeModalOpen: true,
      activeConflictFile: 'src/lib.rs',
      aiConflictResolution: {
        hunkId: 0,
        synthesizedCode: 'pub fn combined() {}',
        explanation: 'Семантически объединены две функции в один модуль',
        confidenceScore: 0.95,
      },
    });

    render(<ThreeWayMergeModal />);

    expect(screen.getByText(/Синтез AI \(Qwen 2.5 Coder\)/)).toBeInTheDocument();
    expect(screen.getByText('Уверенность: 95%')).toBeInTheDocument();
    expect(
      screen.getByText('Семантически объединены две функции в один модуль'),
    ).toBeInTheDocument();
  });

  it('runs tests and displays verification results', () => {
    const mockRunTests = vi.fn();
    useGitStore.setState({
      isMergeModalOpen: true,
      activeConflictFile: 'src/lib.rs',
      runMergeTests: mockRunTests,
      mergeVerification: {
        passed: true,
        totalTests: 15,
        passedTests: 15,
        failedTests: 0,
        outputLog: 'All tests passed',
      },
    });

    render(<ThreeWayMergeModal />);

    expect(screen.getByText('Тесты успешно пройдены')).toBeInTheDocument();

    fireEvent.click(screen.getByText('🧪 Запустить тесты'));
    expect(mockRunTests).toHaveBeenCalledWith(null, '/workspace/test');
  });

  it('completes merge and aborts merge on respective buttons', () => {
    const mockComplete = vi.fn();
    const mockAbort = vi.fn();
    useGitStore.setState({
      isMergeModalOpen: true,
      activeConflictFile: 'src/lib.rs',
      completeConflictResolution: mockComplete,
      abortMerge: mockAbort,
    });

    render(<ThreeWayMergeModal />);

    fireEvent.click(screen.getByText('Завершить слияние файла'));
    expect(mockComplete).toHaveBeenCalledWith('src/lib.rs', '/workspace/test');

    fireEvent.click(screen.getByText('Отменить слияние (Abort)'));
    expect(mockAbort).toHaveBeenCalledWith('/workspace/test');
  });

  it('closes modal on close button click', () => {
    useGitStore.setState({
      isMergeModalOpen: true,
      activeConflictFile: 'src/lib.rs',
    });

    render(<ThreeWayMergeModal />);

    fireEvent.click(screen.getByLabelText('Закрыть окно разрешения конфликтов'));
    expect(useGitStore.getState().isMergeModalOpen).toBe(false);
  });

  it('closes modal on Escape key', () => {
    useGitStore.setState({
      isMergeModalOpen: true,
      activeConflictFile: 'src/lib.rs',
    });

    render(<ThreeWayMergeModal />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useGitStore.getState().isMergeModalOpen).toBe(false);
  });
});
