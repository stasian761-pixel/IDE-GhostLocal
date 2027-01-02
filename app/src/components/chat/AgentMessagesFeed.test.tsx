import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentMessage } from '../../core/ipc/types';
import { saveUserMemory } from '../../core/ipc/userMemory';
import { useChatStore } from '../../stores/chatStore';
import {
  AgentMessagesFeed,
  extractThinkingAndMainContent,
  sanitizeToolTagsForDisplay,
} from './AgentMessagesFeed';
import { ChatCheckpointBar } from './ChatCheckpointBar';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../../core/ipc/userMemory', () => ({
  saveUserMemory: vi.fn(),
}));

describe('AgentMessagesFeed Component (REQ-SUB-006)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.getState().reset();
  });

  it('renders empty feed placeholder when messages array is empty', () => {
    render(<AgentMessagesFeed messages={[]} />);

    expect(screen.getByText(/Локальный AI-ассистент/i)).toBeInTheDocument();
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

  it('sanitizeToolTagsForDisplay strips raw <write_file> tags (standard, attribute, and unclosed) from chat', () => {
    const rawWithBackendSummary = [
      'Принято. Скилл готов.',
      '<write_file path="K:\\test-git\\skill-creator.md" content="# Skill\nOnly markdown',
      '\n---\n**Выполненные действия в проекте:**\n- ✅ Создан файл `skill-creator.md` (120 байт)',
    ].join('\n');

    const cleaned = sanitizeToolTagsForDisplay(rawWithBackendSummary);
    expect(cleaned).not.toContain('<write_file');
    expect(cleaned).not.toContain('content="# Skill');
    expect(cleaned).toContain('Принято. Скилл готов.');
    expect(cleaned).toContain('Создан файл `skill-creator.md`');

    const streamingRaw = 'Создаю файл:\n<write_file mode="new" path="skill.md">\n# Заголовок';
    const cleanedStreaming = sanitizeToolTagsForDisplay(streamingRaw);
    expect(cleanedStreaming).not.toContain('<write_file');
    expect(cleanedStreaming).toContain('skill.md');

    const editRaw =
      'Обновляю код:\n<edit_file path="src/app.ts">\n<<<SEARCH\nconst a = 1;\n===\nconst a = 2;\n>>>REPLACE\n</edit_file>';
    const cleanedEdit = sanitizeToolTagsForDisplay(editRaw);
    expect(cleanedEdit).not.toContain('<edit_file');
    expect(cleanedEdit).not.toContain('<<<SEARCH');
    expect(cleanedEdit).toContain('app.ts');

    const rememberRaw = [
      'Запомнил ключевые параметры.',
      '<remember trigger="rx580" rule="VRAM <= 7500 MB" kind="learned_fact" />',
      '<remember trigger="цикл" rule="Code -> Test -> Docs" kind="successful_pattern" />',
      'Видимый текст между тегами сохраняется.',
      '<remember trigger="plan -> review" kind="successful_pattern">Используй BEGIN IMMEDIATE</remember>',
      'Готов к следующему шагу.',
    ].join('\n');
    const cleanedRemember = sanitizeToolTagsForDisplay(rememberRaw);
    expect(cleanedRemember).not.toContain('<remember');
    expect(cleanedRemember).not.toContain('</remember>');
    expect(cleanedRemember).not.toContain('Code -> Test -> Docs');
    expect(cleanedRemember).not.toContain('BEGIN IMMEDIATE');
    expect(cleanedRemember).toContain('Запомнил ключевые параметры.');
    expect(cleanedRemember).toContain('Видимый текст между тегами сохраняется.');
    expect(cleanedRemember).toContain('Готов к следующему шагу.');

    const toolTagsWithClosingAndArrows = [
      'Проверяю проект.',
      '<web_search query="a > b"></web_search>',
      '<run_command cmd="echo hi > out.txt"></run_command>',
      '<delete_file path="tmp.txt"></delete_file>',
      '<list_dir path="src"></list_dir>',
      '<read_file path="README.md"></read_file>',
      'Анализ завершён.',
    ].join('\n');
    const cleanedTools = sanitizeToolTagsForDisplay(toolTagsWithClosingAndArrows);
    expect(cleanedTools).not.toContain('web_search');
    expect(cleanedTools).not.toContain('run_command');
    expect(cleanedTools).not.toContain('delete_file');
    expect(cleanedTools).not.toContain('list_dir');
    expect(cleanedTools).not.toContain('read_file');
    expect(cleanedTools).toContain('Проверяю проект.');
    expect(cleanedTools).toContain('Анализ завершён.');
  });

  it('extractThinkingAndMainContent preserves multi-step ReAct visible text and respects isStreaming on unclosed <think>', () => {
    const multiStep = [
      '<think>Шаг 1: читаю структуру проекта</think>',
      'Шаг 1: проверил файлы проекта.',
      '<think>Шаг 2: формирую итоговый ответ</think>',
      'Шаг 2: всё готово!',
    ].join('\n');

    const parsedMulti = extractThinkingAndMainContent(multiStep, false);
    expect(parsedMulti.thinkingContent).toBe(
      'Шаг 1: читаю структуру проекта\n\n---\n\nШаг 2: формирую итоговый ответ',
    );
    expect(parsedMulti.mainContent).toContain('Шаг 1: проверил файлы проекта.');
    expect(parsedMulti.mainContent).toContain('Шаг 2: всё готово!');
    expect(parsedMulti.isThinkingStreaming).toBe(false);

    // Unclosed <think> while actively streaming -> isThinkingStreaming = true
    const unclosed = '<think>Думаю над ответом...';
    const streamingRes = extractThinkingAndMainContent(unclosed, true);
    expect(streamingRes.isThinkingStreaming).toBe(true);
    expect(streamingRes.thinkingContent).toBe('Думаю над ответом...');
    expect(streamingRes.mainContent).toBe('');

    // Same unclosed <think> after abort/stop (isStreaming = false) -> isThinkingStreaming = false
    const stoppedRes = extractThinkingAndMainContent(unclosed, false);
    expect(stoppedRes.isThinkingStreaming).toBe(false);
    expect(stoppedRes.thinkingContent).toBe('Думаю над ответом...');
  });

  it('shows neat fallback label instead of empty hole when finished message contains only tool XML tags', () => {
    const messages: AgentMessage[] = [
      {
        id: 'a-only-tool',
        sessionId: 's-tool',
        role: 'assistant',
        content: '<list_dir path="src"></list_dir><read_file path="index.ts"></read_file>',
        timestamp: 9500,
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);
    expect(screen.getByTestId('empty-tool-action-fallback')).toHaveTextContent('Действие выполнено');
  });

  it('collapses orphan </think> prefix thoughts into Размышления агента spoiler', () => {
    const messages: AgentMessage[] = [
      {
        id: 'msg-orphan-think',
        sessionId: 's-6',
        role: 'assistant',
        content: 'Скрытые размышления без открывающего тега.\n</think>\nГотово, файл создан!',
        timestamp: 8000,
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);
    expect(screen.getByText('Размышления агента')).toBeInTheDocument();
    expect(screen.getByText('Готово, файл создан!')).toBeInTheDocument();
    expect(screen.queryByText(/<\/think>/)).not.toBeInTheDocument();
  });

  it('splits on the LAST </think> even when model quotes <think>...</think> inside thoughts', () => {
    const messages: AgentMessage[] = [
      {
        id: 'msg-nested-think',
        sessionId: 's-7',
        role: 'assistant',
        content:
          '<think>Следую правилу `<think>...</think>` на русском.\nТеперь даю чистый ответ.\n</think>\nПривет! С чего начнём?',
        timestamp: 9000,
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);
    expect(screen.getByText('Размышления агента')).toBeInTheDocument();
    expect(screen.getByText('Привет! С чего начнём?')).toBeInTheDocument();
    expect(screen.queryByText(/Теперь даю чистый ответ/)).not.toBeInTheDocument();
    expect(screen.queryByText(/<\/think>/)).not.toBeInTheDocument();
  });

  it('renders user prompt Copy, Rewind, timestamp, and checkpoint markers without floating left overlay rail', () => {
    const now = Date.now();
    const messages: AgentMessage[] = [
      {
        id: 'u1',
        sessionId: 's-cp',
        role: 'user',
        content: 'Первый запрос',
        timestamp: now - 120_000,
      },
      {
        id: 'a1',
        sessionId: 's-cp',
        role: 'assistant',
        content: 'Первый ответ',
        timestamp: now - 115_000,
      },
      {
        id: 'u2',
        sessionId: 's-cp',
        role: 'user',
        content: '> [Цитата: важный фрагмент] Второй запрос',
        timestamp: now - 10_000,
        attachments: [
          { id: 'att-1', type: 'file', path: 'K:\\test-git\\prompt.md', name: 'prompt.md' },
        ],
      },
      {
        id: 'a2',
        sessionId: 's-cp',
        role: 'assistant',
        content: 'Второй ответ',
        timestamp: now - 5_000,
      },
    ];
    useChatStore.setState({
      currentSessionId: 's-cp',
      messages,
      attachedContext: [],
      activeQuotes: [],
    });

    const { container } = render(<AgentMessagesFeed messages={messages} />);
    // Left floating checkpoint rail was moved to top bar (ChatCheckpointBar)
    expect(
      screen.queryByLabelText('Навигация по контрольным точкам диалога'),
    ).not.toBeInTheDocument();
    expect(container.querySelector('.left-2\\.5')).toBeNull();
    expect(container.querySelectorAll('[data-checkpoint-id]')).toHaveLength(2);
    expect(screen.getByText('2м назад')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Копировать промпт')).toHaveLength(2);

    const rewindButtons = screen.getAllByLabelText('Откатить до этого шага');
    expect(rewindButtons).toHaveLength(2);
    fireEvent.click(rewindButtons[1]);

    expect(useChatStore.getState().messages).toHaveLength(2);
    expect(useChatStore.getState().draftRewindPrompt).toBe('Второй запрос');
    expect(useChatStore.getState().attachedContext).toHaveLength(1);
    expect(useChatStore.getState().attachedContext[0].name).toBe('prompt.md');
    expect(useChatStore.getState().activeQuotes).toHaveLength(1);
    expect(useChatStore.getState().activeQuotes[0].snippetText).toBe('важный фрагмент');
  });

  it('renders slash commands and quotes as styled inline chips and strips <move_file> tags', () => {
    const messages: AgentMessage[] = [
      {
        id: 'u-chips',
        sessionId: 's-chips',
        role: 'user',
        content:
          'Давай /skill-creator > [Цитата: Список технологий с версиями под конкретные вводные] сделаем стек',
        timestamp: Date.now(),
      },
      {
        id: 'a-chips',
        sessionId: 's-chips',
        role: 'assistant',
        content:
          '<move_file path="SKILLS/README.md" to_path="SKILLS/Stack.md" />\nФайл успешно переименован.',
        timestamp: Date.now(),
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);
    const cmdChip = screen.getByTestId('chat-command-chip');
    expect(cmdChip).toHaveTextContent('<>');
    expect(cmdChip).toHaveTextContent('skill-creator');

    const quoteChip = screen.getByTestId('chat-quote-chip');
    expect(quoteChip).toHaveTextContent('“');
    expect(quoteChip).toHaveAttribute(
      'title',
      'Список технологий с версиями под конкретные вводные',
    );

    expect(screen.getByText('Файл успешно переименован.')).toBeInTheDocument();
    expect(screen.queryByText(/<move_file/)).not.toBeInTheDocument();
  });

  it('renders live agent activity block with activeToolStatus and toolActivityLog when isLoading is true', () => {
    const messages: AgentMessage[] = [
      {
        id: 'u-live',
        sessionId: 's-live',
        role: 'user',
        content: 'Проанализируй G:\\Идеи и MVP',
        timestamp: Date.now(),
      },
    ];
    useChatStore.setState({
      isLoading: true,
      pipelineStatus: 'coder_generating',
      activeToolStatus: '📂 Читаю папку: G:\\Идеи и MVP',
      toolActivityLog: ['📂 Читаю папку: G:\\Идеи и MVP', '📄 Читаю файл: V1 MVP/README.md'],
    });

    render(<AgentMessagesFeed messages={messages} />);

    const liveActivity = screen.getByTestId('agent-live-activity');
    expect(liveActivity).toBeInTheDocument();
    expect(liveActivity).toHaveAttribute('aria-live', 'polite');
    expect(liveActivity).toHaveTextContent('📂 Читаю папку: G:\\Идеи и MVP');
    expect(liveActivity).toHaveTextContent('📄 Читаю файл: V1 MVP/README.md');
  });

  it('saves positive experience via 👍 button, disables button, and shows success toast', async () => {
    vi.mocked(saveUserMemory).mockResolvedValueOnce({
      id: 'mem-1',
      kind: 'positive_experience',
      triggerContext: 'Какая погода сегодня?',
      behaviorRule: 'Удачный ответ на запрос: Какая погода сегодня?',
      exampleResponse: '26.12.2026, Новосибирск: -12°C, ясно.',
      keywords: ['погода', 'новосибирск'],
      confidenceScore: 1.0,
      usedCount: 0,
      isActive: true,
      createdAt: '2026-12-26',
      updatedAt: '2026-12-26',
    });

    const messages: AgentMessage[] = [
      {
        id: 'u-pos',
        sessionId: 's-pos',
        role: 'user',
        content: 'Какая погода сегодня?',
        timestamp: 1000,
      },
      {
        id: 'a-pos',
        sessionId: 's-pos',
        role: 'assistant',
        content: '<think>Проверю календарь</think>26.12.2026, Новосибирск: -12°C, ясно.',
        timestamp: 2000,
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);

    const thumbBtn = screen.getByRole('button', { name: /Запомнить удачный опыт/i });
    expect(thumbBtn).toBeEnabled();

    fireEvent.click(thumbBtn);

    await waitFor(() => {
      expect(saveUserMemory).toHaveBeenCalledWith({
        kind: 'positive_experience',
        triggerContext: 'Какая погода сегодня?',
        behaviorRule: 'Удачный ответ на запрос: Какая погода сегодня?',
        exampleResponse: '26.12.2026, Новосибирск: -12°C, ясно.',
      });
    });

    await waitFor(() => {
      expect(thumbBtn).toBeDisabled();
      expect(thumbBtn).toHaveTextContent('Сохранено в память');
      expect(toast.success).toHaveBeenCalledWith(
        'Удачный опыт сохранён в глобальную память агента',
      );
    });
  });

  it('shows error toast and keeps 👍 button enabled when saveUserMemory fails', async () => {
    vi.mocked(saveUserMemory).mockRejectedValueOnce(new Error('DB locked'));

    const messages: AgentMessage[] = [
      {
        id: 'u-err',
        sessionId: 's-err',
        role: 'user',
        content: 'Погода в Новосибирске',
        timestamp: 1000,
      },
      {
        id: 'a-err',
        sessionId: 's-err',
        role: 'assistant',
        content: '26.12.2026: -10°C',
        timestamp: 2000,
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);

    const thumbBtn = screen.getByRole('button', { name: /Запомнить удачный опыт/i });
    fireEvent.click(thumbBtn);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Не удалось сохранить удачный опыт в память');
    });
    expect(thumbBtn).toBeEnabled();
  });

  it('ChatCheckpointBar does not borrow replyPreview from a subsequent turn when a turn has no assistant reply', () => {
    const messages: AgentMessage[] = [
      {
        id: 'u-aborted',
        sessionId: 's-turn',
        role: 'user',
        content: 'Первый прерванный шаг',
        timestamp: 1000,
      },
      {
        id: 'sys-err',
        sessionId: 's-turn',
        role: 'system',
        content: 'Ошибка конвейера: timeout',
        timestamp: 1500,
      },
      {
        id: 'u-ok',
        sessionId: 's-turn',
        role: 'user',
        content: 'Второй успешный шаг',
        timestamp: 2000,
      },
      {
        id: 'a-ok',
        sessionId: 's-turn',
        role: 'assistant',
        content: 'Ответ исключительно для второго шага',
        timestamp: 2500,
      },
    ];

    render(
      <ChatCheckpointBar
        messages={messages}
        activeCheckpointId="u-aborted"
        onSelectCheckpoint={vi.fn()}
      />,
    );

    const step1Btn = screen.getByRole('button', {
      name: /Перейти к шагу 1: Первый прерванный шаг/i,
    });
    fireEvent.mouseEnter(step1Btn.parentElement as HTMLElement);
    const tooltip1 = screen.getByRole('tooltip');
    expect(tooltip1).toHaveTextContent('Первый прерванный шаг');
    expect(tooltip1).not.toHaveTextContent('Ответ исключительно для второго шага');

    const step2Btn = screen.getByRole('button', {
      name: /Перейти к шагу 2: Второй успешный шаг/i,
    });
    fireEvent.mouseEnter(step2Btn.parentElement as HTMLElement);
    const tooltip2 = screen.getByRole('tooltip');
    expect(tooltip2).toHaveTextContent('Второй успешный шаг');
    expect(tooltip2).toHaveTextContent('Ответ исключительно для второго шага');
  });
});
