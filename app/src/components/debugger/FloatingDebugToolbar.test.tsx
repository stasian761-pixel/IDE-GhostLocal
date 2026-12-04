import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { FloatingDebugToolbar } from './FloatingDebugToolbar';

describe('FloatingDebugToolbar Component (TASK-031 / FEAT-SCR10-017 / FEAT-SCR10-018)', () => {
  const resumeMock = vi.fn();
  const pauseMock = vi.fn();
  const stepOverMock = vi.fn();
  const stepIntoMock = vi.fn();
  const stepOutMock = vi.fn();
  const stopSessionMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useDebuggerStore.getState().reset();
    useDebuggerStore.setState({
      resume: resumeMock,
      pause: pauseMock,
      stepOver: stepOverMock,
      stepInto: stepIntoMock,
      stepOut: stepOutMock,
      stopSession: stopSessionMock,
    });
  });

  it('renders nothing when session is not active', () => {
    const { container } = render(<FloatingDebugToolbar projectId="demo-proj" />);
    expect(container.firstChild).toBeNull();
  });

  it('renders controls and location badge when session is paused on breakpoint', () => {
    useDebuggerStore.setState({
      sessionStatus: {
        isActive: true,
        state: 'paused_on_breakpoint',
        currentFile: 'src/app.ts',
        currentLine: 42,
        sessionName: 'Node Debugger',
        memoryUsedBytes: 10 * 1024 * 1024,
      },
    });

    render(<FloatingDebugToolbar projectId="demo-proj" />);

    expect(screen.getByRole('toolbar', { name: 'Debugging Controls' })).toBeInTheDocument();
    expect(screen.getByText('app.ts:42')).toBeInTheDocument();
    expect(screen.getByLabelText('Продолжить выполнение (F5)')).toBeInTheDocument();
    expect(screen.getByLabelText('Шаг с обходом (F10)')).toBeInTheDocument();
    expect(screen.getByLabelText('Шаг с заходом (F11)')).toBeInTheDocument();
    expect(screen.getByLabelText('Шаг с выходом (Shift+F11)')).toBeInTheDocument();
    expect(screen.getByLabelText('Остановить отладку (Shift+F5)')).toBeInTheDocument();
  });

  it('triggers resume when play button is clicked', () => {
    useDebuggerStore.setState({
      sessionStatus: {
        isActive: true,
        state: 'paused_on_breakpoint',
        currentFile: 'src/index.ts',
        currentLine: 10,
        sessionName: 'Node Debugger',
        memoryUsedBytes: 15 * 1024 * 1024,
      },
    });

    render(<FloatingDebugToolbar projectId="demo-proj" />);

    const playBtn = screen.getByLabelText('Продолжить выполнение (F5)');
    fireEvent.click(playBtn);

    expect(resumeMock).toHaveBeenCalledWith('demo-proj');
  });

  it('triggers pause when pause button is clicked in running state', () => {
    useDebuggerStore.setState({
      sessionStatus: {
        isActive: true,
        state: 'running',
        sessionName: 'Node Debugger',
        memoryUsedBytes: 25 * 1024 * 1024,
      },
    });

    render(<FloatingDebugToolbar projectId="demo-proj" />);

    const pauseBtn = screen.getByLabelText('Приостановить (F6)');
    fireEvent.click(pauseBtn);

    expect(pauseMock).toHaveBeenCalledWith('demo-proj');
  });

  it('triggers stepOver, stepInto, stepOut and stopSession', () => {
    useDebuggerStore.setState({
      sessionStatus: {
        isActive: true,
        state: 'paused_on_step',
        currentFile: 'src/calc.ts',
        currentLine: 8,
        sessionName: 'Node Debugger',
        memoryUsedBytes: 30 * 1024 * 1024,
      },
    });

    render(<FloatingDebugToolbar projectId="demo-proj" />);

    fireEvent.click(screen.getByLabelText('Шаг с обходом (F10)'));
    expect(stepOverMock).toHaveBeenCalledWith('demo-proj');

    fireEvent.click(screen.getByLabelText('Шаг с заходом (F11)'));
    expect(stepIntoMock).toHaveBeenCalledWith('demo-proj');

    fireEvent.click(screen.getByLabelText('Шаг с выходом (Shift+F11)'));
    expect(stepOutMock).toHaveBeenCalledWith('demo-proj');

    fireEvent.click(screen.getByLabelText('Остановить отладку (Shift+F5)'));
    expect(stopSessionMock).toHaveBeenCalledWith('demo-proj');
  });
});
