import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WatchExpression } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { WatchExpressionsPanel } from './WatchExpressionsPanel';

describe('WatchExpressionsPanel Component (TASK-032 / FEAT-SCR10-019)', () => {
  const addWatchExpressionMock = vi.fn();
  const removeWatchExpressionMock = vi.fn();
  const evaluateWatchExpressionMock = vi.fn();

  const mockWatchList: WatchExpression[] = [
    {
      id: 'w-1',
      expression: 'totalPrice',
      resultValue: '450.00',
      resultType: 'number',
    },
    {
      id: 'w-err',
      expression: 'undefinedVar.prop',
      errorMessage: 'ReferenceError: undefinedVar is not defined',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useDebuggerStore.getState().reset();
    useDebuggerStore.setState({
      addWatchExpression: addWatchExpressionMock,
      removeWatchExpression: removeWatchExpressionMock,
      evaluateWatchExpression: evaluateWatchExpressionMock,
      watchExpressions: mockWatchList,
    });
  });

  it('renders list of expressions and results or errors', () => {
    render(<WatchExpressionsPanel projectId="p-1" />);

    expect(screen.getByText('totalPrice')).toBeInTheDocument();
    expect(screen.getByText('= 450.00')).toBeInTheDocument();

    expect(screen.getByText('undefinedVar.prop')).toBeInTheDocument();
    expect(screen.getByText(/ReferenceError/i)).toBeInTheDocument();
  });

  it('opens add expression form, enters expression and triggers addWatchExpression', () => {
    render(<WatchExpressionsPanel projectId="p-1" />);

    const addBtn = screen.getByLabelText('Добавить Watch-выражение');
    fireEvent.click(addBtn);

    const input = screen.getByPlaceholderText(/например/i);
    fireEvent.change(input, { target: { value: 'margin * 100' } });

    const submitBtn = screen.getByRole('button', { name: 'ОК' });
    fireEvent.click(submitBtn);

    expect(addWatchExpressionMock).toHaveBeenCalledWith('p-1', 'margin * 100');
  });

  it('triggers evaluateWatchExpression on refresh click', () => {
    render(<WatchExpressionsPanel projectId="p-1" />);

    const refreshBtn = screen.getByLabelText('Пересчитать выражение totalPrice');
    fireEvent.click(refreshBtn);

    expect(evaluateWatchExpressionMock).toHaveBeenCalledWith('p-1', 'totalPrice');
  });

  it('triggers removeWatchExpression on trash click', () => {
    render(<WatchExpressionsPanel projectId="p-1" />);

    const deleteBtn = screen.getByLabelText('Удалить выражение totalPrice');
    fireEvent.click(deleteBtn);

    expect(removeWatchExpressionMock).toHaveBeenCalledWith('p-1', 'w-1');
  });
});
