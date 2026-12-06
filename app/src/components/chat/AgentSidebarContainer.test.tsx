import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatStore } from '../../stores/chatStore';
import { AgentSidebarContainer } from './AgentSidebarContainer';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  Channel: class {
    onmessage = () => {};
  },
}));

describe('AgentSidebarContainer Component (TASK-015 / FEAT-SCR02-008)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.getState().reset();
  });

  it('renders nothing when closed', () => {
    useChatStore.setState({ isSidebarOpen: false });
    const { container } = render(<AgentSidebarContainer />);
    expect(container.firstChild).toBeNull();
  });

  it('renders sidebar header, status, and input area when open', () => {
    render(<AgentSidebarContainer />);

    expect(
      screen.getByLabelText('Боковая панель AI-ассистента и автономного конвейера'),
    ).toBeInTheDocument();
    expect(screen.getByText('AI-ассистент')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(/Спросите что угодно или опишите задачу для кода/i),
    ).toBeInTheDocument();
  });

  it('renders SubagentStatusBadge for coder generating and reviewer verifying', () => {
    useChatStore.setState({
      pipelineStatus: 'coder_generating',
      currentIteration: 1,
    });

    const { rerender } = render(<AgentSidebarContainer />);

    expect(screen.getByRole('status')).toHaveTextContent(
      '💻 Кодер генерирует реализацию (Итерация 1)...',
    );

    useChatStore.setState({
      pipelineStatus: 'reviewer_verifying',
      currentIteration: 1,
    });

    rerender(<AgentSidebarContainer />);

    expect(screen.getByRole('status')).toHaveTextContent(
      '🔍 Ревьюер выполняет headless тесты (Vitest / Cargo)...',
    );
  });

  it('submits message and calls sendMessage on Enter or button click', async () => {
    const sendSpy = vi.fn();
    useChatStore.setState({ sendMessage: sendSpy });

    render(<AgentSidebarContainer />);

    const input = screen.getByPlaceholderText(/Спросите что угодно или опишите задачу для кода/i);
    fireEvent.change(input, { target: { value: 'Напиши юнит-тесты' } });

    const sendBtn = screen.getByRole('button', { name: /Отправить задачу/i });
    fireEvent.click(sendBtn);

    expect(sendSpy).toHaveBeenCalledWith('Напиши юнит-тесты', []);
  });

  it('toggles chat mode between Auto, Chat, and Pair Pipeline', () => {
    render(<AgentSidebarContainer />);

    const autoBtn = screen.getByRole('button', { name: /Режим: Turbo/i });
    expect(autoBtn).toBeInTheDocument();

    fireEvent.click(autoBtn);
    expect(useChatStore.getState().chatMode).toBe('chat');
    expect(useChatStore.getState().isPairMode).toBe(false);
    expect(screen.getByRole('button', { name: /Режим: Чат/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Режим: Чат/i }));
    expect(useChatStore.getState().chatMode).toBe('pipeline');
    expect(useChatStore.getState().isPairMode).toBe(true);
    expect(screen.getByRole('button', { name: /Парный конвейер/i })).toBeInTheDocument();
  });

  it('renders messages and diff comparison button on review_passed', () => {
    const openDiffSpy = vi.fn();
    useChatStore.setState({
      openDiffForLastPassedRun: openDiffSpy,
      messages: [
        {
          id: 'msg-1',
          sessionId: 'sess-1',
          role: 'user',
          content: 'Сделай фичу',
          timestamp: 1000,
        },
        {
          id: 'msg-2',
          sessionId: 'sess-1',
          role: 'coder',
          content: 'Вот код функции',
          timestamp: 1050,
          patchDiff: 'export const x = 1;',
        },
        {
          id: 'msg-3',
          sessionId: 'sess-1',
          role: 'reviewer',
          content: 'Проверка пройдена',
          timestamp: 1100,
          status: 'review_passed',
          testReport: {
            totalTests: 5,
            passedTests: 5,
            failedTests: 0,
            executionTimeMs: 140,
            rawStdout: 'Tests 5 passed',
            rawStderr: '',
          },
        },
      ],
      pipelineStatus: 'review_passed',
    });

    render(<AgentSidebarContainer />);

    expect(screen.getByText('Сделай фичу')).toBeInTheDocument();
    expect(screen.getByText('Вот код функции')).toBeInTheDocument();
    expect(screen.getByText(/5\/5 пройдено/i)).toBeInTheDocument();

    const diffBtn = screen.getByRole('button', { name: /Сравнить в Diff/i });
    expect(diffBtn).toBeInTheDocument();
    fireEvent.click(diffBtn);
    expect(openDiffSpy).toHaveBeenCalled();
  });

  it('responds to global hotkey Ctrl+J to toggle sidebar', () => {
    render(<AgentSidebarContainer />);

    // Press Ctrl+J
    fireEvent.keyDown(window, { key: 'j', ctrlKey: true });
    expect(useChatStore.getState().isSidebarOpen).toBe(false);

    // Press Ctrl+J again
    fireEvent.keyDown(window, { key: 'j', ctrlKey: true });
    expect(useChatStore.getState().isSidebarOpen).toBe(true);
  });
});
