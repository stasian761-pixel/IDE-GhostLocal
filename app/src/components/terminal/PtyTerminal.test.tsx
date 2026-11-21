import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PtyTerminal } from './PtyTerminal';

const mockInvoke = vi.fn();
const mockListen = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

const mockOnData = vi.fn();
const mockDispose = vi.fn();
const mockClear = vi.fn();
const mockWrite = vi.fn();
const mockOpen = vi.fn();

vi.mock('@xterm/xterm', () => ({
  Terminal: vi.fn().mockImplementation(() => ({
    open: mockOpen,
    loadAddon: vi.fn(),
    dispose: mockDispose,
    clear: mockClear,
    write: mockWrite,
    focus: vi.fn(),
    onData: mockOnData.mockReturnValue({ dispose: vi.fn() }),
    cols: 80,
    rows: 24,
  })),
}));

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: vi.fn().mockImplementation(() => ({
    fit: vi.fn(),
  })),
}));

vi.mock('@xterm/addon-canvas', () => ({
  CanvasAddon: vi.fn().mockImplementation(() => ({})),
}));

describe('PtyTerminal Component (TASK-005)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue(undefined);
    mockListen.mockResolvedValue(() => {});
  });

  it('renders terminal panel and calls cmd_terminal_spawn on mount', async () => {
    render(<PtyTerminal sessionId="test-term-1" cwd="C:/test/project" />);

    expect(screen.getByTestId('pty-terminal-panel')).toBeInTheDocument();
    expect(screen.getByText('Терминал')).toBeInTheDocument();
    expect(screen.getByText('C:/test/project')).toBeInTheDocument();
    expect(screen.getByTestId('xterm-container')).toBeInTheDocument();

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('cmd_terminal_spawn', {
        sessionId: 'test-term-1',
        workingDir: 'C:/test/project',
        cols: 80,
        rows: 24,
      });
    });

    expect(mockListen).toHaveBeenCalledWith('pty-output-test-term-1', expect.any(Function));
  });

  it('clears terminal on clear button click', async () => {
    render(<PtyTerminal sessionId="test-term-1" />);

    const clearBtn = screen.getByRole('button', { name: /очистить терминал/i });
    fireEvent.click(clearBtn);

    expect(mockClear).toHaveBeenCalled();
  });

  it('restarts terminal on restart button click', async () => {
    render(<PtyTerminal sessionId="test-term-1" />);

    const restartBtn = screen.getByRole('button', { name: /перезапустить сессию/i });
    fireEvent.click(restartBtn);

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith(
        'cmd_terminal_spawn',
        expect.objectContaining({
          sessionId: 'test-term-1',
        }),
      );
    });
  });

  it('handles onClose callback when provided', () => {
    const handleClose = vi.fn();
    render(<PtyTerminal sessionId="test-term-1" onClose={handleClose} />);

    const closeBtn = screen.getByRole('button', { name: /закрыть панель/i });
    fireEvent.click(closeBtn);

    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('disposes resources and calls cmd_terminal_close on unmount', () => {
    const { unmount } = render(<PtyTerminal sessionId="test-term-1" />);
    unmount();

    expect(mockInvoke).toHaveBeenCalledWith('cmd_terminal_close', {
      sessionId: 'test-term-1',
    });
    expect(mockDispose).toHaveBeenCalled();
  });

  it('displays error UI when terminal spawn fails', async () => {
    mockInvoke.mockRejectedValueOnce('ConPTY Initialization Failed');

    render(<PtyTerminal sessionId="test-term-error" />);

    await waitFor(() => {
      expect(screen.getByText(/Не удалось запустить терминал/i)).toBeInTheDocument();
      expect(screen.getByText(/ConPTY Initialization Failed/i)).toBeInTheDocument();
    });
  });
});
