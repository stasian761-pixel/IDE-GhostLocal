import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatStore } from '../../stores/chatStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { ChatInputArea } from './ChatInputArea';

describe('ChatInputArea Component (TASK-015 / REQ-SUB-006 & REQ-SUB-007)', () => {
  const sendMessageMock = vi.fn();
  const abortPipelineMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.getState().reset();
    useChatStore.setState({
      sendMessage: sendMessageMock,
      abortPipeline: abortPipelineMock,
    });
    useWorkspaceStore.setState({
      projectPath: '/projects/demo-project',
      openTabs: [
        {
          id: 'tab-1',
          filePath: '/projects/demo-project/src/main.ts',
          fileName: 'main.ts',
          isDirty: false,
          mtimeMs: 1234,
          content: 'console.log("hello");',
          savedContent: 'console.log("hello");',
        },
      ],
      activeTabId: 'tab-1',
    });
  });

  it('renders input textarea, mode toggle, and attach file buttons', () => {
    render(<ChatInputArea />);

    expect(
      screen.getByPlaceholderText(/Опишите задачу для автономного конвейера/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /👥 Парный конвейер/i })).toBeInTheDocument();
    expect(screen.getByTitle(/Прикрепить текущий файл: main.ts/i)).toBeInTheDocument();
  });

  it('handles sending prompt on Enter key or send button click', () => {
    render(<ChatInputArea />);

    const textarea = screen.getByPlaceholderText(/Опишите задачу/i);
    fireEvent.change(textarea, { target: { value: 'Напиши юнит-тесты' } });

    const sendBtn = screen.getByRole('button', { name: /Отправить задачу/i });
    fireEvent.click(sendBtn);

    expect(sendMessageMock).toHaveBeenCalledWith('Напиши юнит-тесты', []);
    expect((textarea as HTMLTextAreaElement).value).toBe('');
  });

  it('attaches active file via paperclip button into attachedContext', () => {
    render(<ChatInputArea />);

    const attachBtn = screen.getByTitle(/Прикрепить текущий файл: main.ts/i);
    fireEvent.click(attachBtn);

    expect(useChatStore.getState().attachedContext).toHaveLength(1);
    expect(useChatStore.getState().attachedContext[0].name).toBe('main.ts');
    expect(screen.getByText('@file/main.ts')).toBeInTheDocument();
  });

  it('renders QuotePreviewCard when activeQuote is set in chatStore', () => {
    useChatStore.setState({
      activeQuote: {
        messageId: 'msg-1',
        authorRole: 'coder',
        snippetText: 'Тестовая цитата из ответа агента',
      },
    });

    render(<ChatInputArea />);

    expect(screen.getByText(/Тестовая цитата из ответа агента/i)).toBeInTheDocument();
    expect(screen.getByText('💻 Кодер')).toBeInTheDocument();
  });

  it('handles drag and drop of file item payload', () => {
    render(<ChatInputArea />);

    const container = screen.getByPlaceholderText(/Опишите задачу/i).closest('div')?.parentElement;
    expect(container).toBeInTheDocument();

    const dataTransfer = {
      getData: (format: string) => {
        if (format === 'application/json') {
          return JSON.stringify({
            path: '/projects/demo-project/src/services/api.ts',
            name: 'api.ts',
            isDir: false,
            type: 'file',
          });
        }
        return '';
      },
      files: [],
    };

    expect(container).toBeDefined();
    if (container) {
      fireEvent.dragOver(container);
      fireEvent.drop(container, { dataTransfer });
    }

    expect(useChatStore.getState().attachedContext).toHaveLength(1);
    expect(useChatStore.getState().attachedContext[0].name).toBe('api.ts');
  });

  it('toggles autocomplete menu when typing @ symbol', () => {
    render(<ChatInputArea />);

    const textarea = screen.getByPlaceholderText(/Опишите задачу/i);
    fireEvent.change(textarea, { target: { value: 'Проверь код @' } });

    expect(screen.getByRole('menu', { name: /Быстрый контекст/i })).toBeInTheDocument();
    expect(screen.getByText(/Вся рабочая папка/i)).toBeInTheDocument();
    expect(screen.getByText(/Правила проекта/i)).toBeInTheDocument();

    // Select mention
    fireEvent.click(screen.getByText(/Правила проекта/i));
    expect(screen.queryByRole('menu')).toBeNull();
    expect((textarea as HTMLTextAreaElement).value).toContain('@rules');
  });
});
