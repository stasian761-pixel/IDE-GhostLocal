import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DapStackFrame, DapThread } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { CallStackPanel } from './CallStackPanel';

describe('CallStackPanel Component (TASK-032 / FEAT-SCR10-020)', () => {
  const selectStackFrameMock = vi.fn();
  const selectThreadMock = vi.fn();

  const mockFrames: DapStackFrame[] = [
    {
      id: 1,
      name: 'calculateMargin',
      sourcePath: 'src/calc.ts',
      line: 42,
      column: 9,
      isUserCode: true,
    },
    {
      id: 2,
      name: 'internalTaskQueue',
      sourcePath: '<node_internals>/internal/queue.js',
      line: 95,
      column: 5,
      isUserCode: false,
    },
  ];

  const mockThreads: DapThread[] = [
    { id: 1, name: 'Main Thread', isActive: true },
    { id: 2, name: 'Worker Pool', isActive: false },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useDebuggerStore.getState().reset();
    useDebuggerStore.setState({
      selectStackFrame: selectStackFrameMock,
      selectThread: selectThreadMock,
      stackFrames: mockFrames,
      activeFrameId: 1,
      threads: mockThreads,
      activeThreadId: 1,
    });
  });

  it('renders message when stack trace is empty', () => {
    useDebuggerStore.setState({ stackFrames: [] });
    render(<CallStackPanel projectId="p-1" />);
    expect(screen.getByText(/Стек вызовов пуст/i)).toBeInTheDocument();
  });

  it('renders stack frames with user code and sys badge for internals', () => {
    render(<CallStackPanel projectId="p-1" />);

    expect(screen.getByText('calculateMargin')).toBeInTheDocument();
    expect(screen.getByText('calc.ts:42')).toBeInTheDocument();

    expect(screen.getByText('internalTaskQueue')).toBeInTheDocument();
    expect(screen.getByText('sys')).toBeInTheDocument();
  });

  it('triggers selectStackFrame on frame click', () => {
    render(<CallStackPanel projectId="p-1" />);

    const frame2Btn = screen.getByText('internalTaskQueue').closest('div[role="button"]');
    expect(frame2Btn).toBeInTheDocument();

    if (frame2Btn) {
      fireEvent.click(frame2Btn);
      expect(selectStackFrameMock).toHaveBeenCalledWith('p-1', 2);
    }
  });

  it('switches thread via selector when multiple threads exist', () => {
    render(<CallStackPanel projectId="p-1" />);

    const select = screen.getByRole('combobox');
    fireEvent.change(select, { target: { value: '2' } });

    expect(selectThreadMock).toHaveBeenCalledWith('p-1', 2);
  });
});
