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
});
