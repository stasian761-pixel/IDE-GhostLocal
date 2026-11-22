import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTerminalStore } from '../../stores/terminalStore';
import { BottomPanelContainer } from './BottomPanelContainer';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockImplementation(async () => null),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

// Mock PtyTerminal so xterm DOM doesn't conflict in jsdom
vi.mock('./PtyTerminal', () => ({
  PtyTerminal: ({ sessionId }: { sessionId: string }) => (
    <div data-testid={`pty-mock-${sessionId}`}>Terminal Mock {sessionId}</div>
  ),
}));

describe('BottomPanelContainer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTerminalStore.getState().reset();
  });

  it('does not render when isOpen is false', () => {
    useTerminalStore.setState({ isOpen: false });
    const { container } = render(<BottomPanelContainer />);
    expect(container.firstChild).toBeNull();
  });

  it('renders terminal panel with tabs and active terminal when isOpen is true', async () => {
    useTerminalStore.setState({
      isOpen: true,
      sessions: [
        {
          id: 'term-1',
          title: 'Терминал 1',
          type: 'terminal',
          isRunning: true,
        },
        {
          id: 'term-2',
          title: 'Терминал 2',
          type: 'terminal',
          isRunning: true,
        },
      ],
      activeSessionId: 'term-1',
    });

    render(<BottomPanelContainer />);

    expect(screen.getByText('Терминал 1')).toBeInTheDocument();
    expect(screen.getByText('Терминал 2')).toBeInTheDocument();
    expect(screen.getByTestId('pty-mock-term-1')).toBeInTheDocument();
  });

  it('switches active tab when clicking another tab', () => {
    useTerminalStore.setState({
      isOpen: true,
      sessions: [
        {
          id: 'term-1',
          title: 'Терминал 1',
          type: 'terminal',
          isRunning: true,
        },
        {
          id: 'logs-1',
          title: 'Логи Sidecar',
          type: 'sidecar_logs',
          isRunning: true,
        },
      ],
      activeSessionId: 'term-1',
    });

    render(<BottomPanelContainer />);

    const logsTab = screen.getByText('Логи Sidecar');
    fireEvent.click(logsTab);

    expect(useTerminalStore.getState().activeSessionId).toBe('logs-1');
  });

  it('renders splitter separator and handles maximize', () => {
    useTerminalStore.setState({
      isOpen: true,
      isMaximized: false,
      sessions: [
        {
          id: 'term-1',
          title: 'Терминал 1',
          type: 'terminal',
          isRunning: true,
        },
      ],
      activeSessionId: 'term-1',
    });

    render(<BottomPanelContainer />);

    expect(screen.getByLabelText(/Изменить высоту панели терминала/i)).toBeInTheDocument();

    const maximizeBtn = screen.getByRole('button', {
      name: /Развернуть панель терминала/i,
    });
    fireEvent.click(maximizeBtn);

    expect(useTerminalStore.getState().isMaximized).toBe(true);
  });
});
