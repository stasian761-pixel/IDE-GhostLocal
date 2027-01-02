import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatStore } from '../../stores/chatStore';
import { useGitStore } from '../../stores/gitStore';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { ChatInputArea } from './ChatInputArea';

describe('ChatInputArea Component (Cursor Agentic Window / Inline Quotes / TASK-015)', () => {
  const sendMessageMock = vi.fn();
  const abortPipelineMock = vi.fn();
  const switchModelMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.getState().reset();
    useGitStore.getState().reset();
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
    useGitStore.setState({
      isRepo: true,
      currentBranch: 'feat/ai-chat',
      branches: ['main', 'feat/ai-chat'],
    });
    useModelRegistryStore.setState({
      models: [
        {
          id: 'model-qwen-7b',
          modelName: 'Qwen 2.5 Coder 7B',
          parameterSize: '7B',
          quantization: 'Q4_K_M',
          contextLength: 32768,
          nGpuLayers: 33,
          ggufPath: '/models/qwen2.5-coder-7b.gguf',
          isActive: true,
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        },
        {
          id: 'model-deepseek',
          modelName: 'DeepSeek R1 Distill',
          parameterSize: '8B',
          quantization: 'Q4_K_M',
          contextLength: 32768,
          nGpuLayers: 33,
          ggufPath: '/models/deepseek-r1-8b.gguf',
          isActive: false,
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        },
      ],
      activeModel: {
        id: 'model-qwen-7b',
        modelName: 'Qwen 2.5 Coder 7B',
        parameterSize: '7B',
        quantization: 'Q4_K_M',
        contextLength: 32768,
        nGpuLayers: 33,
        ggufPath: '/models/qwen2.5-coder-7b.gguf',
        isActive: true,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
      switchModel: switchModelMock,
      fetchModels: vi.fn(),
    });
  });

  it('renders unified input textarea, mode toggle, model selector, and attach file buttons', () => {
    render(<ChatInputArea />);

    expect(
      screen.getByPlaceholderText(/Спросите что угодно или опишите задачу для кода/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Режим: Turbo/i })).toBeInTheDocument();
    expect(screen.getByTitle(/Прикрепить файл, папку или правила/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Выбрать модель агента/i })).toBeInTheDocument();
    expect(screen.getByText('Qwen 2.5 Coder 7B')).toBeInTheDocument();
  });

  it('cycles through Auto, Chat, and Pipeline modes with updated placeholders', () => {
    render(<ChatInputArea />);

    const modeBtn = screen.getByRole('button', { name: /Режим: Turbo/i });
    fireEvent.click(modeBtn);
    expect(screen.getByRole('button', { name: /Режим: Чат/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Поговорите с локальной AI-моделью/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Режим: Чат/i }));
    expect(screen.getByRole('button', { name: /Парный конвейер/i })).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(/Опишите задачу для автономного конвейера/i),
    ).toBeInTheDocument();
  });

  it('renders Project Name and Git Branch, and does NOT render "Локальный ПК"', () => {
    render(<ChatInputArea />);

    expect(screen.getByText('demo-project')).toBeInTheDocument();
    expect(screen.getByText('feat/ai-chat')).toBeInTheDocument();
    expect(screen.queryByText('Локальный ПК')).toBeNull();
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

  it('attaches active file via [+] context menu into attachedContext and displays in top attachments tray', () => {
    render(<ChatInputArea />);

    const addContextBtn = screen.getByTitle(/Прикрепить файл, папку или правила/i);
    fireEvent.click(addContextBtn);

    const activeFileBtn = screen.getByText(/Текущий: main.ts/i);
    fireEvent.click(activeFileBtn);

    expect(useChatStore.getState().attachedContext).toHaveLength(1);
    expect(useChatStore.getState().attachedContext[0].name).toBe('main.ts');
    expect(screen.getByTestId('context-attachments-tray')).toBeInTheDocument();
    expect(screen.getByText('@file/main.ts')).toBeInTheDocument();
  });

  it('renders QuotePreviewCard in context shelf above the unified prompt textarea (Screenshot 4 design)', () => {
    render(<ChatInputArea />);

    // Simulate user quoting text
    act(() => {
      useChatStore.setState({
        activeQuote: {
          messageId: 'msg-1',
          authorRole: 'coder',
          snippetText: 'Результат проверки по умолчанию',
        },
      });
    });

    // Quote preview card is rendered with inline chip and hover tooltip (Screenshot 4)
    expect(screen.getByTestId('context-attachments-tray')).toBeInTheDocument();
    expect(screen.getAllByText(/Результат проверки по умолчанию/i).length).toBeGreaterThanOrEqual(
      1,
    );
    expect(screen.getByText('“')).toBeInTheDocument();
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    // The single unified textarea receives the user prompt without fragmented inner borders
    const textarea = screen.getByPlaceholderText(/Задайте вопрос к цитате или опишите задачу.../i);
    expect(textarea).toHaveStyle({ outline: 'none' });
    fireEvent.change(textarea, {
      target: { value: 'Хочу чтобы ты пояснил что это за исправление?' },
    });

    const sendBtn = screen.getByRole('button', { name: /Отправить задачу/i });
    fireEvent.click(sendBtn);

    expect(sendMessageMock).toHaveBeenCalledWith(
      'Хочу чтобы ты пояснил что это за исправление? > [Цитата: Результат проверки по умолчанию]',
      [],
    );
  });

  it('allows removing quote from context tray', () => {
    render(<ChatInputArea />);

    act(() => {
      useChatStore.setState({
        activeQuote: {
          messageId: 'msg-1',
          authorRole: 'coder',
          snippetText: 'Удаляемая цитата',
        },
      });
    });

    expect(screen.getAllByText(/Удаляемая цитата/i).length).toBeGreaterThanOrEqual(1);

    const clearQuoteBtn = screen.getByRole('button', {
      name: /Сбросить цитату/i,
    });
    fireEvent.click(clearQuoteBtn);

    expect(screen.queryByText(/Удаляемая цитата/i)).toBeNull();
  });

  it('opens model selector dropdown and switches active model on click', () => {
    render(<ChatInputArea />);

    const modelSelectorBtn = screen.getByRole('button', {
      name: /Выбрать модель агента/i,
    });
    fireEvent.click(modelSelectorBtn);

    expect(screen.getByRole('menu', { name: /Список моделей/i })).toBeInTheDocument();
    expect(screen.getByText('DeepSeek R1 Distill')).toBeInTheDocument();

    // Select second model
    const deepSeekBtn = screen.getByText('DeepSeek R1 Distill');
    fireEvent.click(deepSeekBtn);

    expect(switchModelMock).toHaveBeenCalledWith('model-deepseek');
  });

  it('handles drag and drop of file item payload into context attachments tray', () => {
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

    if (container) {
      fireEvent.dragOver(container);
      fireEvent.drop(container, { dataTransfer });
    }

    expect(useChatStore.getState().attachedContext).toHaveLength(1);
    expect(useChatStore.getState().attachedContext[0].name).toBe('api.ts');
  });

  it('toggles autocomplete menu when typing @ symbol and adds mention', () => {
    render(<ChatInputArea />);

    const textarea = screen.getByPlaceholderText(/Опишите задачу/i);
    act(() => {
      fireEvent.change(textarea, { target: { value: 'Проверь код @' } });
    });

    expect(screen.getByRole('menu', { name: /Быстрый контекст/i })).toBeInTheDocument();
    expect(screen.getByText(/Вся рабочая папка/i)).toBeInTheDocument();
    expect(screen.getByText(/Правила проекта/i)).toBeInTheDocument();

    // Select mention
    fireEvent.click(screen.getByText(/Правила проекта/i));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('enqueues message during isLoading, renders queue button, and clears input field', () => {
    useChatStore.setState({ isLoading: true });
    render(<ChatInputArea />);

    // Initially with empty input during isLoading, only stop button is visible
    expect(screen.getByRole('button', { name: /Остановить генерацию/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Добавить сообщение в очередь/i })).toBeNull();

    const textarea = screen.getByPlaceholderText(/Опишите задачу/i);
    act(() => {
      fireEvent.change(textarea, { target: { value: 'Уточнение вдогонку' } });
    });

    const queueBtn = screen.getByRole('button', { name: /Добавить сообщение в очередь/i });
    expect(queueBtn).toBeInTheDocument();

    fireEvent.click(queueBtn);

    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(useChatStore.getState().queuedMessages).toHaveLength(1);
    expect(useChatStore.getState().queuedMessages[0].prompt).toBe('Уточнение вдогонку');
    expect((textarea as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByTestId('queued-messages-tray')).toBeInTheDocument();
    expect(screen.getByText('Уточнение вдогонку')).toBeInTheDocument();
  });

  it('supports ArrowDown, ArrowUp, Enter, and Escape keyboard navigation in slash command menu', async () => {
    const { useCustomizationsStore } = await import('../../stores/customizationsStore');
    useCustomizationsStore.setState({
      registry: {
        skills_and_rules: [
          {
            id: 's1',
            name: 'skill-creator',
            command: '/skill-creator',
            scope: 'Built In',
            kind: 'skill',
            description: 'Создание скиллов',
            path: 'skills/1',
          },
          {
            id: 's2',
            name: 'stack-audit',
            command: '/stack-audit',
            scope: 'Built In',
            kind: 'skill',
            description: 'Аудит стека',
            path: 'skills/2',
          },
        ],
        custom_agents: [],
        plugins_count: 0,
      },
    });

    render(<ChatInputArea />);
    const textarea = screen.getByPlaceholderText(/Опишите задачу/i);

    act(() => {
      fireEvent.change(textarea, { target: { value: '/s' } });
    });

    expect(screen.getByRole('listbox', { name: /Список команд и скиллов/i })).toBeInTheDocument();
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');

    // ArrowDown moves selection to second item
    fireEvent.keyDown(textarea, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');

    // ArrowUp moves selection back to first item
    fireEvent.keyDown(textarea, { key: 'ArrowUp' });
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');

    // Enter selects item instead of sending incomplete "/s"
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(textarea.textContent).toContain('skill-creator');

    // Escape closes menu without sending
    act(() => {
      fireEvent.change(textarea, { target: { value: '/st' } });
    });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('calls abortPipeline before switchModel when isLoading is true', async () => {
    abortPipelineMock.mockResolvedValueOnce(undefined);
    useChatStore.setState({ isLoading: true });
    render(<ChatInputArea />);

    fireEvent.click(screen.getByRole('button', { name: /Выбрать модель агента/i }));
    fireEvent.click(screen.getByText('DeepSeek R1 Distill'));

    expect(abortPipelineMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(switchModelMock).toHaveBeenCalledWith('model-deepseek');
    });
  });
});
