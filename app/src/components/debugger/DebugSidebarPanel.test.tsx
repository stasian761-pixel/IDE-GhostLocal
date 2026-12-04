import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DebugBreakpoint, DebugLaunchConfig } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { DebugSidebarPanel } from './DebugSidebarPanel';

describe('DebugSidebarPanel Component (TASK-031 / SCR-10 / FEAT-SCR10-017 / FEAT-SCR10-018)', () => {
  const startSessionMock = vi.fn();
  const stopSessionMock = vi.fn();
  const loadLaunchConfigsMock = vi.fn();
  const loadBreakpointsMock = vi.fn();
  const loadWatchExpressionsMock = vi.fn();
  const updateBreakpointMock = vi.fn();
  const removeBreakpointMock = vi.fn();

  const mockConfigs: DebugLaunchConfig[] = [
    {
      id: 'cfg-vitest',
      projectId: 'proj-1',
      name: 'Vitest Unit Tests',
      adapterType: 'node',
      requestType: 'launch',
      program: './vitest.mjs',
    },
  ];

  const mockBreakpoints: DebugBreakpoint[] = [
    {
      id: 'bp-1',
      projectId: 'proj-1',
      filePath: 'src/calculator.ts',
      lineNumber: 19,
      isEnabled: true,
      kind: 'standard',
      isVerified: true,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useDebuggerStore.getState().reset();
    useDebuggerStore.setState({
      startSession: startSessionMock,
      stopSession: stopSessionMock,
      loadLaunchConfigs: loadLaunchConfigsMock,
      loadBreakpoints: loadBreakpointsMock,
      loadWatchExpressions: loadWatchExpressionsMock,
      updateBreakpoint: updateBreakpointMock,
      removeBreakpoint: removeBreakpointMock,
      launchConfigs: mockConfigs,
      activeConfigId: 'cfg-vitest',
      breakpoints: mockBreakpoints,
    });
  });

  it('renders sidebar title, 127.0.0.1 shield badge and loads initial data', () => {
    render(<DebugSidebarPanel projectId="proj-1" />);

    expect(screen.getByRole('complementary', { name: 'Панель отладчика' })).toBeInTheDocument();
    expect(screen.getByText('Отладка и запуск')).toBeInTheDocument();
    expect(screen.getByText('127.0.0.1')).toBeInTheDocument();
    expect(loadLaunchConfigsMock).toHaveBeenCalledWith('proj-1');
    expect(loadBreakpointsMock).toHaveBeenCalledWith('proj-1');
    expect(loadWatchExpressionsMock).toHaveBeenCalledWith('proj-1');
  });

  it('triggers startSession when Start Debugging button is clicked', () => {
    render(<DebugSidebarPanel projectId="proj-1" />);

    const startBtn = screen.getByRole('button', { name: /Запустить отладку/i });
    fireEvent.click(startBtn);

    expect(startSessionMock).toHaveBeenCalledWith('proj-1');
  });

  it('renders live session stats and stop button when session is active', () => {
    useDebuggerStore.setState({
      sessionStatus: {
        isActive: true,
        state: 'running',
        sessionName: 'Vitest Unit Tests',
        memoryUsedBytes: 64 * 1024 * 1024,
      },
    });

    render(<DebugSidebarPanel projectId="proj-1" />);

    expect(screen.getByText(/RAM Sandbox:/i)).toBeInTheDocument();
    expect(screen.getByText(/64.0 МБ \/ 1024 МБ/i)).toBeInTheDocument();

    const stopBtn = screen.getByRole('button', { name: /Остановить сессию/i });
    fireEvent.click(stopBtn);

    expect(stopSessionMock).toHaveBeenCalledWith('proj-1');
  });

  it('renders breakpoint list and handles toggle and delete actions', () => {
    render(<DebugSidebarPanel projectId="proj-1" />);

    expect(screen.getByText(/calculator.ts/i)).toBeInTheDocument();
    expect(screen.getByText(':19')).toBeInTheDocument();

    const toggleBtn = screen.getByLabelText('Переключить точку останова на строке 19');
    fireEvent.click(toggleBtn);
    expect(updateBreakpointMock).toHaveBeenCalledWith('proj-1', {
      ...mockBreakpoints[0],
      isEnabled: false,
    });

    const deleteBtn = screen.getByLabelText('Удалить точку останова на строке 19');
    fireEvent.click(deleteBtn);
    expect(removeBreakpointMock).toHaveBeenCalledWith('proj-1', 'bp-1');
  });
});
