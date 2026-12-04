import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReplCompletionItem, ReplEvaluateResult } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { DebugReplConsole } from './DebugReplConsole';

describe('DebugReplConsole Component (TASK-033 / FEAT-SCR10-021)', () => {
  const evaluateReplMock = vi.fn();
  const setReplInputMock = vi.fn();
  const fetchReplCompletionsMock = vi.fn();
  const clearReplHistoryMock = vi.fn();

  const mockLogs: Array<{
    id: string;
    input: string;
    output: ReplEvaluateResult;
    timestamp: number;
  }> = [
    {
      id: 'log-1',
      input: 'price * quantity',
      output: {
        expression: 'price * quantity',
        result: '3601.50',
        resultType: 'number',
        variablesReference: 0,
        isError: false,
        executionTimeMs: 4,
      },
      timestamp: 1000,
    },
    {
      id: 'log-2',
      input: 'undefinedVar',
      output: {
        expression: 'undefinedVar',
        result: 'ReferenceError: undefinedVar is not defined',
        resultType: 'error',
        variablesReference: 0,
        isError: true,
        executionTimeMs: 2,
      },
      timestamp: 2000,
    },
  ];

  const mockCompletions: ReplCompletionItem[] = [
    { label: 'price', kind: 'variable', text: 'price' },
    { label: 'quantity', kind: 'variable', text: 'quantity' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useDebuggerStore.getState().reset();
    useDebuggerStore.setState({
      evaluateRepl: evaluateReplMock,
      setReplInput: setReplInputMock,
      fetchReplCompletions: fetchReplCompletionsMock,
      clearReplHistory: clearReplHistoryMock,
      replHistory: mockLogs,
      replCompletions: mockCompletions,
    });
  });

  it('renders REPL console with logs, error badge and execution times', () => {
    render(<DebugReplConsole projectId="p-1" />);

    expect(screen.getByRole('region', { name: 'Консоль отладки Debug REPL' })).toBeInTheDocument();
    expect(screen.getByText('price * quantity')).toBeInTheDocument();
    expect(screen.getByText('3601.50')).toBeInTheDocument();
    expect(screen.getByText('4 мс')).toBeInTheDocument();

    expect(screen.getByText('undefinedVar')).toBeInTheDocument();
    expect(screen.getByText(/ReferenceError/i)).toBeInTheDocument();
  });

  it('submits command on Enter key press', () => {
    useDebuggerStore.setState({ replInput: 'item.id' });
    render(<DebugReplConsole projectId="p-1" />);

    const input = screen.getByPlaceholderText(/Вычислить в контексте/i);
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(evaluateReplMock).toHaveBeenCalledWith('p-1', 'item.id');
  });

  it('navigates history with ArrowUp', () => {
    render(<DebugReplConsole projectId="p-1" />);

    const input = screen.getByPlaceholderText(/Вычислить в контексте/i);
    fireEvent.keyDown(input, { key: 'ArrowUp' });

    expect(setReplInputMock).toHaveBeenCalledWith('undefinedVar');
  });

  it('requests completions on Tab key press', async () => {
    useDebuggerStore.setState({ replInput: 'pr' });
    render(<DebugReplConsole projectId="p-1" />);

    const input = screen.getByPlaceholderText(/Вычислить в контексте/i);
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Tab' });
    });

    expect(fetchReplCompletionsMock).toHaveBeenCalledWith('p-1', 'pr');
  });

  it('clears history on trash icon click', () => {
    render(<DebugReplConsole projectId="p-1" />);

    const clearBtn = screen.getByLabelText('Очистить консоль');
    fireEvent.click(clearBtn);

    expect(clearReplHistoryMock).toHaveBeenCalled();
  });
});
