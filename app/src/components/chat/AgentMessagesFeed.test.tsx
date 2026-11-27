import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentMessage } from '../../core/ipc/types';
import { useChatStore } from '../../stores/chatStore';
import { AgentMessagesFeed } from './AgentMessagesFeed';

describe('AgentMessagesFeed Component (REQ-SUB-006)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.getState().reset();
  });

  it('renders empty feed placeholder when messages array is empty', () => {
    render(<AgentMessagesFeed messages={[]} />);

    expect(screen.getByText(/Автономный конвейер субагентов/i)).toBeInTheDocument();
    expect(screen.getByText(/@file — контекст файла/i)).toBeInTheDocument();
  });

  it('renders messages with roles and handles quote button click', () => {
    const messages: AgentMessage[] = [
      {
        id: 'msg-u1',
        sessionId: 's-1',
        role: 'user',
        content: 'Создай функцию валидации email',
        timestamp: 1000,
      },
      {
        id: 'msg-c1',
        sessionId: 's-1',
        role: 'coder',
        content: 'export function validateEmail(email: string): boolean { return true; }',
        timestamp: 2000,
        iteration: 1,
      },
      {
        id: 'msg-r1',
        sessionId: 's-1',
        role: 'reviewer',
        content: 'Аудит пройден: тесты зеленые',
        timestamp: 3000,
        iteration: 1,
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);

    expect(screen.getByText('Создай функцию валидации email')).toBeInTheDocument();
    expect(screen.getByText(/💻 Кодер \(Итерация 1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/🔍 Ревьюер \(Итерация 1\)/i)).toBeInTheDocument();

    // Click quote button on coder message
    const quoteButtons = screen.getAllByRole('button', { name: /Цитировать сообщение/i });
    expect(quoteButtons).toHaveLength(3);

    fireEvent.click(quoteButtons[1]);

    const activeQuote = useChatStore.getState().activeQuote;
    expect(activeQuote).not.toBeNull();
    expect(activeQuote?.authorRole).toBe('coder');
    expect(activeQuote?.snippetText).toContain('export function validateEmail');
  });

  it('renders test execution report card when present on message', () => {
    const messages: AgentMessage[] = [
      {
        id: 'msg-test',
        sessionId: 's-2',
        role: 'reviewer',
        content: 'Прогон тестов',
        timestamp: 4000,
        testReport: {
          totalTests: 5,
          passedTests: 5,
          failedTests: 0,
          executionTimeMs: 120,
          errorStackSummary: null,
          rawStdout: '✓ 5 tests passed',
          rawStderr: '',
        },
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);

    expect(screen.getByText(/Результаты тестов: 5\/5 пройдено/i)).toBeInTheDocument();
    expect(screen.getByText(/120 мс/i)).toBeInTheDocument();
  });

  it('renders attached folder context pill inside user message bubble', () => {
    const messages: AgentMessage[] = [
      {
        id: 'msg-with-folder',
        sessionId: 's-3',
        role: 'user',
        content: 'Проверь код в прикрепленной папке',
        timestamp: 5000,
        attachments: [
          {
            id: 'folder-1',
            type: 'folder',
            path: 'C:/Users/Telegram Desktop',
            name: 'Telegram Desktop',
          },
        ],
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);

    expect(screen.getByText('Проверь код в прикрепленной папке')).toBeInTheDocument();
    expect(screen.getByText('Telegram Desktop')).toBeInTheDocument();
  });

  it('handles Ctrl+L shortcut to quote selected text', () => {
    const messages: AgentMessage[] = [
      {
        id: 'msg-quote-test',
        sessionId: 's-4',
        role: 'reviewer',
        content: '62 test files passed (100% green)',
        timestamp: 6000,
      },
    ];

    const { container } = render(<AgentMessagesFeed messages={messages} />);

    // Mock window.getSelection
    const mockSelection = {
      isCollapsed: false,
      toString: () => '62 test files passed',
      anchorNode: container.querySelector('[role="feed"]'),
      removeAllRanges: vi.fn(),
      getRangeAt: () => ({
        commonAncestorContainer: container.querySelector('[role="feed"]'),
        getBoundingClientRect: () => ({
          top: 100,
          bottom: 120,
          left: 50,
          right: 200,
          width: 150,
          height: 20,
        }),
      }),
    };
    vi.spyOn(window, 'getSelection').mockReturnValue(mockSelection as unknown as Selection);

    fireEvent.keyDown(window, { key: 'l', ctrlKey: true });

    const activeQuote = useChatStore.getState().activeQuote;
    expect(activeQuote).not.toBeNull();
    expect(activeQuote?.snippetText).toBe('62 test files passed');
  });

  it('handles Ctrl+E shortcut to open side question with selected text', async () => {
    const { useWorkspaceStore } = await import('../../stores/workspaceStore');
    const messages: AgentMessage[] = [
      {
        id: 'msg-side-test',
        sessionId: 's-5',
        role: 'coder',
        content: 'cargo test --test customizations_test',
        timestamp: 7000,
      },
    ];

    const { container } = render(<AgentMessagesFeed messages={messages} />);

    const mockSelection = {
      isCollapsed: false,
      toString: () => 'cargo test --test customizations_test',
      anchorNode: container.querySelector('[role="feed"]'),
      removeAllRanges: vi.fn(),
      getRangeAt: () => ({
        commonAncestorContainer: container.querySelector('[role="feed"]'),
        getBoundingClientRect: () => ({
          top: 100,
          bottom: 120,
          left: 50,
          right: 200,
          width: 150,
          height: 20,
        }),
      }),
    };
    vi.spyOn(window, 'getSelection').mockReturnValue(mockSelection as unknown as Selection);

    fireEvent.keyDown(window, { key: 'e', ctrlKey: true });

    const openTabs = useWorkspaceStore.getState().openTabs;
    const sideTab = openTabs.find((t) => t.tabType === 'side-question');
    expect(sideTab).toBeDefined();
    expect(sideTab?.initialQuote).toBe('cargo test --test customizations_test');
  });
});
