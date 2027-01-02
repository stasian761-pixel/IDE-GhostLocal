import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PipelineStepUpdate } from '../core/ipc/types';
import { useChatStore } from './chatStore';
import { useDiffViewerStore } from './diffViewerStore';
import { useWorkspaceStore } from './workspaceStore';

let lastRegisteredChannel: { onmessage: (update: PipelineStepUpdate) => void } | null = null;

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  Channel: class MockChannel {
    onmessage: (update: PipelineStepUpdate) => void = () => {};
    constructor() {
      lastRegisteredChannel = this;
    }
  },
}));

describe('chatStore (TASK-015 / FEAT-SCR02-008)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lastRegisteredChannel = null;
    useChatStore.getState().reset();
    useWorkspaceStore.setState({
      projectPath: '/test/project',
      openTabs: [
        {
          id: 'tab-1',
          filePath: 'src/solution.ts',
          fileName: 'solution.ts',
          isDirty: false,
          mtimeMs: 1234,
          content: 'export function solution() { return false; }',
          savedContent: 'export function solution() { return false; }',
        },
      ],
      activeTabId: 'tab-1',
    });
  });

  it('initializes with default state', () => {
    const state = useChatStore.getState();
    expect(state.currentSessionId).toBeNull();
    expect(state.messages).toEqual([]);
    expect(state.pipelineStatus).toBe('idle');
    expect(state.currentIteration).toBe(0);
    expect(state.sidebarWidth).toBe(380);
    expect(state.isSidebarOpen).toBe(true);
    expect(state.isPairMode).toBe(true);
    expect(state.isLoading).toBe(false);
  });

  it('toggles sidebar visibility and clamps sidebar width', () => {
    useChatStore.getState().toggleSidebar();
    expect(useChatStore.getState().isSidebarOpen).toBe(false);

    useChatStore.getState().toggleSidebar();
    expect(useChatStore.getState().isSidebarOpen).toBe(true);

    // Below min
    useChatStore.getState().setSidebarWidth(200);
    expect(useChatStore.getState().sidebarWidth).toBe(280);

    // Above max
    useChatStore.getState().setSidebarWidth(1000);
    expect(useChatStore.getState().sidebarWidth).toBe(800);

    // Normal
    useChatStore.getState().setSidebarWidth(450);
    expect(useChatStore.getState().sidebarWidth).toBe(450);
  });

  it('setIsPairMode updates mode flag', () => {
    useChatStore.getState().setIsPairMode(false);
    expect(useChatStore.getState().isPairMode).toBe(false);
    useChatStore.getState().setIsPairMode(true);
    expect(useChatStore.getState().isPairMode).toBe(true);
  });

  it('sendMessage appends user message, sets loading and calls cmd_pipeline_start', async () => {
    let loadingDuringInvoke = false;
    vi.mocked(invoke).mockImplementationOnce(async () => {
      loadingDuringInvoke = useChatStore.getState().isLoading;
      return 'session-123';
    });

    await useChatStore.getState().sendMessage('Создай функцию проверки типов', ['src/types.ts']);

    const state = useChatStore.getState();
    expect(loadingDuringInvoke).toBe(true);
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].role).toBe('user');
    expect(state.messages[0].content).toBe('Создай функцию проверки типов');
    expect(state.pipelineStatus).toBe('coder_generating');
    expect(state.currentIteration).toBe(1);
    expect(state.isLoading).toBe(false);

    expect(invoke).toHaveBeenCalledWith('cmd_pipeline_start', {
      sessionId: expect.any(String),
      userPrompt: 'Создай функцию проверки типов',
      contextFiles: ['src/types.ts'],
      isPairMode: true,
      projectPath: '/test/project',
      chatMode: 'auto',
      history: [],
      channel: expect.any(Object),
    });
  });

  it('streams conversational assistant reply in chat mode without setting patchDiff or review_passed', async () => {
    vi.mocked(invoke).mockResolvedValueOnce('session-chat-1');
    useChatStore.getState().setChatMode('chat');
    expect(useChatStore.getState().chatMode).toBe('chat');
    expect(useChatStore.getState().isPairMode).toBe(false);

    await useChatStore.getState().sendMessage('Привет! Поболтаем?');

    expect(invoke).toHaveBeenCalledWith('cmd_pipeline_start', {
      sessionId: expect.any(String),
      userPrompt: 'Привет! Поболтаем?',
      contextFiles: [],
      isPairMode: false,
      projectPath: '/test/project',
      chatMode: 'chat',
      history: [],
      channel: expect.any(Object),
    });

    lastRegisteredChannel?.onmessage({
      sessionId: useChatStore.getState().currentSessionId ?? '',
      currentIteration: 0,
      status: 'coder_generating',
      activeRole: 'assistant',
      streamDelta: 'Привет! Конечно, о чём поговорим?',
      testReport: null,
      patchDiff: null,
      explanation: null,
    });
    lastRegisteredChannel?.onmessage({
      sessionId: useChatStore.getState().currentSessionId ?? '',
      currentIteration: 0,
      status: 'idle',
      activeRole: 'assistant',
      streamDelta: null,
      testReport: null,
      patchDiff: null,
      explanation: null,
    });

    const state = useChatStore.getState();
    expect(state.pipelineStatus).toBe('idle');
    expect(state.isLoading).toBe(false);
    expect(state.lastPassedPatch).toBeNull();
    expect(state.messages).toHaveLength(2);
    expect(state.messages[1].role).toBe('assistant');
    expect(state.messages[1].content).toBe('Привет! Конечно, о чём поговорим?');
  });

  it('handles streaming updates from channel for Coder and Reviewer', async () => {
    vi.mocked(invoke).mockResolvedValueOnce('session-123');
    await useChatStore.getState().sendMessage('Напиши сортировку');

    expect(lastRegisteredChannel).not.toBeNull();

    // 1. Coder generates code chunk
    lastRegisteredChannel?.onmessage({
      sessionId: useChatStore.getState().currentSessionId ?? '',
      currentIteration: 1,
      status: 'coder_generating',
      activeRole: 'coder',
      streamDelta: 'function sort(arr) {',
      testReport: null,
      patchDiff: null,
      explanation: null,
    });

    expect(useChatStore.getState().messages).toHaveLength(2);
    expect(useChatStore.getState().messages[1].role).toBe('coder');
    expect(useChatStore.getState().messages[1].content).toBe('function sort(arr) {');

    // 2. Reviewer verifying
    lastRegisteredChannel?.onmessage({
      sessionId: useChatStore.getState().currentSessionId ?? '',
      currentIteration: 1,
      status: 'reviewer_verifying',
      activeRole: 'reviewer',
      streamDelta: 'Запуск Vitest...',
      testReport: null,
      patchDiff: null,
      explanation: null,
    });

    expect(useChatStore.getState().pipelineStatus).toBe('reviewer_verifying');
    expect(useChatStore.getState().messages).toHaveLength(3);
    expect(useChatStore.getState().messages[2].role).toBe('reviewer');

    // 3. Review passed
    lastRegisteredChannel?.onmessage({
      sessionId: useChatStore.getState().currentSessionId ?? '',
      currentIteration: 1,
      status: 'review_passed',
      activeRole: 'reviewer',
      streamDelta: '\n✅ REVIEW PASSED: 4/4 тестов',
      testReport: {
        totalTests: 4,
        passedTests: 4,
        failedTests: 0,
        executionTimeMs: 95,
        rawStdout: 'Tests 4 passed',
        rawStderr: '',
      },
      patchDiff: 'function sort(arr) { return arr.sort(); }',
      explanation: 'Тесты пройдены',
    });

    expect(useChatStore.getState().pipelineStatus).toBe('review_passed');
    expect(useChatStore.getState().lastPassedPatch).toBe(
      'function sort(arr) { return arr.sort(); }',
    );
    expect(useChatStore.getState().activeTestReport?.passedTests).toBe(4);
    expect(useChatStore.getState().isLoading).toBe(false);
  });

  it('abortPipeline calls cmd_pipeline_abort and sets status', async () => {
    vi.mocked(invoke).mockResolvedValueOnce('session-456');
    await useChatStore.getState().sendMessage('Долгая задача');

    vi.mocked(invoke).mockResolvedValueOnce(true);
    await useChatStore.getState().abortPipeline();

    expect(invoke).toHaveBeenCalledWith('cmd_pipeline_abort', {
      sessionId: expect.any(String),
    });
    expect(useChatStore.getState().pipelineStatus).toBe('aborted');
    expect(useChatStore.getState().isLoading).toBe(false);
  });

  it('openDiffForLastPassedRun opens diffViewer with lastPassedPatch', async () => {
    const diffSpy = vi.fn().mockResolvedValue(undefined);
    useDiffViewerStore.setState({ openDiff: diffSpy });

    useChatStore.setState({
      lastPassedPatch: 'export function solution() { return true; }',
    });

    useChatStore.getState().openDiffForLastPassedRun();

    expect(diffSpy).toHaveBeenCalledWith(
      [
        {
          filePath: 'src/solution.ts',
          originalContent: 'export function solution() { return false; }',
          modifiedContent: 'export function solution() { return true; }',
        },
      ],
      expect.objectContaining({
        triggerSource: 'subagent_pipeline',
      }),
    );
  });

  it('clearChat resets messages and status', () => {
    useChatStore.setState({
      currentSessionId: 'sess-1',
      messages: [{ id: '1', sessionId: 'sess-1', role: 'user', content: 'test', timestamp: 1 }],
      pipelineStatus: 'review_passed',
      currentIteration: 2,
    });

    useChatStore.getState().clearChat();

    expect(useChatStore.getState().messages).toEqual([]);
    expect(useChatStore.getState().currentSessionId).toBeNull();
    expect(useChatStore.getState().pipelineStatus).toBe('idle');
  });

  it('handles invocation error by appending system message', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Tauri connection failed'));

    await useChatStore.getState().sendMessage('Сделай расчет');

    expect(useChatStore.getState().error).toBe('Tauri connection failed');
    expect(useChatStore.getState().isLoading).toBe(false);
    expect(useChatStore.getState().messages).toHaveLength(2);
    expect(useChatStore.getState().messages[1].role).toBe('system');
    expect(useChatStore.getState().messages[1].content).toContain('Tauri connection failed');
  });

  it('manages activeQuote state and includes it into prompt on send (REQ-SUB-006)', async () => {
    vi.mocked(invoke).mockResolvedValueOnce('session-quote');

    const { setQuote, sendMessage } = useChatStore.getState();

    setQuote({
      messageId: 'msg-99',
      authorRole: 'coder',
      snippetText: 'const total = items.reduce((acc, x) => acc + x, 0);',
    });

    expect(useChatStore.getState().activeQuote?.authorRole).toBe('coder');

    await sendMessage('Исправь этот расчет на reduceRight');

    expect(invoke).toHaveBeenCalledWith(
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: expect.stringContaining('> [Цитата: const total = items.reduce'),
      }),
    );

    // Active quote must be reset after sending
    expect(useChatStore.getState().activeQuote).toBeNull();
  });

  it('manages attachedContext and combines with mentions on send (REQ-SUB-007)', async () => {
    vi.mocked(invoke).mockResolvedValueOnce('session-ctx');

    const { addContextAttachment, removeContextAttachment, clearContext, sendMessage } =
      useChatStore.getState();

    addContextAttachment({
      id: 'att-folder-1',
      type: 'folder',
      path: 'src/components',
      name: 'components',
    });
    addContextAttachment({
      id: 'att-file-2',
      type: 'file',
      path: 'src/index.ts',
      name: 'index.ts',
    });

    expect(useChatStore.getState().attachedContext).toHaveLength(2);

    removeContextAttachment('att-folder-1');
    expect(useChatStore.getState().attachedContext).toHaveLength(1);
    expect(useChatStore.getState().attachedContext[0].id).toBe('att-file-2');

    // Add back folder
    addContextAttachment({
      id: 'att-folder-1',
      type: 'folder',
      path: 'src/components',
      name: 'components',
    });

    await sendMessage('Реализуй компонент', ['src/types.ts']);

    expect(invoke).toHaveBeenCalledWith(
      'cmd_pipeline_start',
      expect.objectContaining({
        contextFiles: expect.arrayContaining(['src/types.ts', 'src/index.ts', 'src/components']),
      }),
    );

    // Context must be cleared after sending
    expect(useChatStore.getState().attachedContext).toHaveLength(0);

    // Test clearContext
    addContextAttachment({
      id: 'att-temp',
      type: 'file',
      path: 'src/temp.ts',
      name: 'temp.ts',
    });
    clearContext();
    expect(useChatStore.getState().attachedContext).toHaveLength(0);
  });

  it('forwards natural language skill and rule requests directly to cmd_pipeline_start without frontend interception', async () => {
    vi.mocked(invoke).mockResolvedValue('session-direct');

    await useChatStore
      .getState()
      .sendMessage('Создай скилл в корне проекта KaFel_gi_est.md для выбора архитектуры');

    expect(invoke).toHaveBeenCalledWith(
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: 'Создай скилл в корне проекта KaFel_gi_est.md для выбора архитектуры',
      }),
    );
    expect(invoke).not.toHaveBeenCalledWith('cmd_customization_save_skill', expect.anything());

    await useChatStore.getState().sendMessage('Создай правило ESLint для запрета console.log');

    expect(invoke).toHaveBeenCalledWith(
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: 'Создай правило ESLint для запрета console.log',
      }),
    );
  });

  it('preserves attached quotes on /slash commands and passes unknown /paths directly to Rust', async () => {
    const { useCustomizationsStore } = await import('./customizationsStore');
    useCustomizationsStore.setState({
      registry: {
        skills_and_rules: [],
        custom_agents: [
          {
            id: 'agent-coder',
            name: 'coder',
            command: '/coder',
            scope: 'Workspace',
            kind: 'agent',
            description: 'Кодер',
            path: 'Subagents/coder.md',
          },
        ],
        plugins_count: 0,
      },
    });
    vi.mocked(invoke).mockResolvedValue('session-slash');

    useChatStore.getState().setQuote({
      messageId: 'm-q',
      authorRole: 'assistant',
      snippetText: 'Нужно исправить валидацию',
    });
    await useChatStore.getState().sendMessage('/coder сделай фикс');

    expect(invoke).toHaveBeenCalledWith(
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: expect.stringContaining('> [Цитата: Нужно исправить валидацию]'),
      }),
    );
    expect(invoke).toHaveBeenCalledWith(
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: expect.stringContaining('/coder сделай фикс'),
      }),
    );

    // Unknown slash path (e.g. "/api упал") MUST NOT be blocked — forwarded directly to Rust
    await useChatStore.getState().sendMessage('/api упал с 500 ошибкой');
    expect(invoke).toHaveBeenCalledWith(
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: '/api упал с 500 ошибкой',
      }),
    );
  });

  it('passes up to 24 recent user/assistant messages in history to cmd_pipeline_start', async () => {
    vi.mocked(invoke).mockResolvedValueOnce('session-hist');
    const seeded = Array.from({ length: 30 }, (_, idx) => ({
      id: `m-${idx}`,
      sessionId: 'sess-hist',
      role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Сообщение #${idx + 1}`,
      timestamp: idx + 1,
    }));
    useChatStore.setState({ currentSessionId: 'sess-hist', messages: seeded });

    await useChatStore.getState().sendMessage('Новый вопрос');

    const callArgs = vi.mocked(invoke).mock.calls[0]?.[1] as {
      history: Array<{ role: string; content: string }>;
    };
    expect(callArgs.history).toHaveLength(24);
    expect(callArgs.history[0].content).toBe('Сообщение #7');
    expect(callArgs.history[23].content).toBe('Сообщение #30');
  });

  it('syncs session and drains queued message when sendMessage catches a pipeline error', async () => {
    const firstDeferred = createDeferred<string>();
    let rejectFirst!: (err: Error) => void;
    const rejectingPromise = new Promise<string>((_res, rej) => {
      rejectFirst = rej;
    });
    vi.mocked(invoke)
      .mockImplementationOnce(() => rejectingPromise)
      .mockResolvedValueOnce('session-recovered');

    const run1 = useChatStore.getState().sendMessage('Падающая задача');
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    useChatStore.getState().enqueueMessage('Следующая задача в очереди');
    rejectFirst(new Error('llama-server timeout'));
    await run1;

    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledTimes(2);
    });
    expect(useChatStore.getState().queuedMessages).toHaveLength(0);
    expect(useChatStore.getState().sessions.length).toBeGreaterThan(0);
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      'cmd_pipeline_start',
      expect.objectContaining({ userPrompt: 'Следующая задача в очереди' }),
    );
    firstDeferred.resolve('unused');
  });

  it('enqueues message during active isLoading without starting a parallel cmd_pipeline_start', async () => {
    const firstDeferred = createDeferred<string>();
    vi.mocked(invoke).mockImplementationOnce(() => firstDeferred.promise);

    const firstRun = useChatStore.getState().sendMessage('Первая задача');
    expect(useChatStore.getState().isLoading).toBe(true);
    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledTimes(1);
    });

    useChatStore.getState().addContextAttachment({
      id: 'att-q-1',
      type: 'file',
      path: 'src/extra.ts',
      name: 'extra.ts',
    });
    await useChatStore.getState().sendMessage('  Вторая задача вдогонку  ', ['src/a.ts']);

    const state = useChatStore.getState();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(state.queuedMessages).toHaveLength(1);
    expect(state.queuedMessages[0].prompt).toBe('Вторая задача вдогонку');
    expect(state.queuedMessages[0].mentions).toEqual(['src/a.ts']);
    expect(state.queuedMessages[0].attachments).toHaveLength(1);
    expect(state.attachedContext).toHaveLength(0);

    // Cleanup pending first run
    vi.mocked(invoke).mockResolvedValueOnce('session-second');
    firstDeferred.resolve('session-first');
    await firstRun;
  });

  it('supports editQueuedMessage and removeQueuedMessage', () => {
    useChatStore.getState().enqueueMessage('Исходный запрос');
    useChatStore.getState().enqueueMessage('Второй запрос');

    const [first, second] = useChatStore.getState().queuedMessages;
    expect(first.prompt).toBe('Исходный запрос');

    useChatStore.getState().editQueuedMessage(first.id, '  Обновлённый запрос  ');
    expect(useChatStore.getState().queuedMessages[0].prompt).toBe('Обновлённый запрос');

    // Blank edit is ignored
    useChatStore.getState().editQueuedMessage(first.id, '   ');
    expect(useChatStore.getState().queuedMessages[0].prompt).toBe('Обновлённый запрос');

    useChatStore.getState().removeQueuedMessage(second.id);
    expect(useChatStore.getState().queuedMessages).toHaveLength(1);
    expect(useChatStore.getState().queuedMessages[0].id).toBe(first.id);
  });

  it('auto-sends next queued message after current pipeline finishes', async () => {
    const firstDeferred = createDeferred<string>();
    vi.mocked(invoke)
      .mockImplementationOnce(() => firstDeferred.promise)
      .mockResolvedValueOnce('session-second');

    const firstRun = useChatStore.getState().sendMessage('Задача 1');
    useChatStore.getState().enqueueMessage('Задача 2 из очереди', ['src/b.ts']);
    expect(useChatStore.getState().queuedMessages).toHaveLength(1);

    firstDeferred.resolve('session-first');
    await firstRun;

    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledTimes(2);
    });
    expect(useChatStore.getState().queuedMessages).toHaveLength(0);
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: 'Задача 2 из очереди',
        contextFiles: ['src/b.ts'],
      }),
    );
  });

  it('sendQueuedMessageNow aborts active run, ignores stale chunks, and starts queued item immediately', async () => {
    const firstDeferred = createDeferred<string>();
    let firstStarted = false;
    vi.mocked(invoke).mockImplementation((cmd) => {
      if (cmd === 'cmd_pipeline_start' && !firstStarted) {
        firstStarted = true;
        return firstDeferred.promise;
      }
      if (cmd === 'cmd_pipeline_abort') {
        return Promise.resolve(true);
      }
      return Promise.resolve('session-next');
    });

    const firstRun = useChatStore.getState().sendMessage('Долгий первый запрос');
    const staleChannel = lastRegisteredChannel;
    expect(staleChannel).not.toBeNull();

    useChatStore.getState().enqueueMessage('Срочный запрос вдогонку');
    const queuedId = useChatStore.getState().queuedMessages[0].id;

    await useChatStore.getState().sendQueuedMessageNow(queuedId);

    expect(invoke).toHaveBeenCalledWith('cmd_pipeline_abort', {
      sessionId: expect.any(String),
    });
    expect(invoke).toHaveBeenCalledWith(
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: 'Срочный запрос вдогонку',
      }),
    );
    expect(useChatStore.getState().queuedMessages).toHaveLength(0);

    // Late chunk from aborted first run must be completely ignored
    const messagesBeforeStale = useChatStore.getState().messages.length;
    staleChannel?.onmessage({
      sessionId: useChatStore.getState().currentSessionId ?? '',
      currentIteration: 1,
      status: 'coder_generating',
      activeRole: 'assistant',
      streamDelta: 'ЗАПОЗДАВШИЙ МУСОРНЫЙ ЧАНК',
      testReport: null,
      patchDiff: null,
      explanation: null,
    });
    expect(useChatStore.getState().messages).toHaveLength(messagesBeforeStale);
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('ЗАПОЗДАВШИЙ МУСОРНЫЙ ЧАНК')),
    ).toBe(false);

    // Resolving the aborted first run must not disturb state
    firstDeferred.resolve('session-first-aborted');
    await firstRun;
  });

  it('manual abortPipeline keeps queuedMessages intact without auto-sending them', async () => {
    const firstDeferred = createDeferred<string>();
    vi.mocked(invoke).mockImplementation((cmd) => {
      if (cmd === 'cmd_pipeline_start') {
        return firstDeferred.promise;
      }
      return Promise.resolve(true);
    });

    const firstRun = useChatStore.getState().sendMessage('Долгая генерация');
    useChatStore.getState().enqueueMessage('Остаться в очереди');

    await useChatStore.getState().abortPipeline();
    firstDeferred.resolve('aborted');
    await firstRun;

    const state = useChatStore.getState();
    expect(state.pipelineStatus).toBe('aborted');
    expect(state.isLoading).toBe(false);
    expect(state.queuedMessages).toHaveLength(1);
    expect(state.queuedMessages[0].prompt).toBe('Остаться в очереди');
    expect(
      vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'cmd_pipeline_start'),
    ).toHaveLength(1);
  });

  it('preserves live user draft attachedContext and activeQuotes during auto-drain and sendQueuedMessageNow', async () => {
    const firstDeferred = createDeferred<string>();
    vi.mocked(invoke)
      .mockImplementationOnce(() => firstDeferred.promise)
      .mockResolvedValueOnce('session-auto')
      .mockResolvedValueOnce('session-now');

    const firstRun = useChatStore.getState().sendMessage('Базовая задача');

    // Enqueue item #1 with its own attachment and quote
    useChatStore.getState().addContextAttachment({
      id: 'att-queued-1',
      type: 'file',
      path: 'src/queued1.ts',
      name: 'queued1.ts',
    });
    useChatStore.getState().setQuote({
      messageId: 'm-q1',
      authorRole: 'assistant',
      snippetText: 'Цитата из очереди 1',
    });
    useChatStore.getState().enqueueMessage('Авто-задача из очереди');

    // Now user starts composing a NEW live draft with its own attachment & quote
    useChatStore.getState().addContextAttachment({
      id: 'att-draft',
      type: 'file',
      path: 'src/liveDraft.ts',
      name: 'liveDraft.ts',
    });
    useChatStore.getState().setQuote({
      messageId: 'm-draft',
      authorRole: 'coder',
      snippetText: 'Живая цитата черновика',
    });

    // Complete first run -> auto-drains queued item #1
    firstDeferred.resolve('session-first');
    await firstRun;

    await vi.waitFor(() => {
      expect(invoke).toHaveBeenCalledTimes(2);
    });

    // Queued item #1 was sent with its own attachment & quote
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: expect.stringContaining('Цитата из очереди 1'),
        contextFiles: ['src/queued1.ts'],
      }),
    );

    // Live user draft MUST remain completely untouched
    expect(useChatStore.getState().attachedContext).toHaveLength(1);
    expect(useChatStore.getState().attachedContext[0].path).toBe('src/liveDraft.ts');
    expect(useChatStore.getState().activeQuotes).toHaveLength(1);
    expect(useChatStore.getState().activeQuotes[0].snippetText).toBe('Живая цитата черновика');

    // Also test sendQueuedMessageNow with queued item's own attachment/quote while live draft exists
    useChatStore.setState({
      queuedMessages: [
        {
          id: 'q-now-1',
          prompt: 'Срочная задача с контекстом',
          mentions: ['src/mentionNow.ts'],
          attachments: [
            { id: 'att-now', type: 'file', path: 'src/queuedNow.ts', name: 'queuedNow.ts' },
          ],
          quotes: [{ messageId: 'm-now', authorRole: 'reviewer', snippetText: 'Цитата срочная' }],
          createdAt: Date.now(),
        },
      ],
    });

    await useChatStore.getState().sendQueuedMessageNow('q-now-1');

    expect(invoke).toHaveBeenNthCalledWith(
      3,
      'cmd_pipeline_start',
      expect.objectContaining({
        userPrompt: expect.stringContaining('Цитата срочная'),
        contextFiles: expect.arrayContaining(['src/mentionNow.ts', 'src/queuedNow.ts']),
      }),
    );
    // Live draft is STILL untouched after sendQueuedMessageNow!
    expect(useChatStore.getState().attachedContext).toHaveLength(1);
    expect(useChatStore.getState().attachedContext[0].path).toBe('src/liveDraft.ts');
    expect(useChatStore.getState().activeQuotes[0].snippetText).toBe('Живая цитата черновика');
  });

  it('aborts active pipeline, clears queuedMessages, and drops stale deltas on deleteSession and switchSession', async () => {
    // 1. Test deleteSession on active session
    const firstDeferred = createDeferred<string>();
    vi.mocked(invoke).mockImplementation((cmd) => {
      if (cmd === 'cmd_pipeline_start') return firstDeferred.promise;
      return Promise.resolve(true);
    });

    const run1 = useChatStore.getState().sendMessage('Запрос в удаляемой сессии');
    await vi.waitFor(() =>
      expect(
        vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'cmd_pipeline_start'),
      ).toHaveLength(1),
    );
    const channel1 = lastRegisteredChannel;
    const activeId = useChatStore.getState().currentSessionId ?? '';

    useChatStore.getState().enqueueMessage('Сообщение в очереди удаляемой сессии');
    useChatStore.getState().addContextAttachment({
      id: 'att-del',
      type: 'file',
      path: 'src/del.ts',
      name: 'del.ts',
    });

    useChatStore.getState().deleteSession(activeId);

    expect(invoke).toHaveBeenCalledWith('cmd_pipeline_abort', { sessionId: activeId });
    expect(useChatStore.getState().currentSessionId).toBeNull();
    expect(useChatStore.getState().queuedMessages).toEqual([]);
    expect(useChatStore.getState().attachedContext).toEqual([]);
    expect(useChatStore.getState().activeQuote).toBeNull();
    expect(useChatStore.getState().activeQuotes).toEqual([]);

    // Stale delta after deleteSession must be ignored
    channel1?.onmessage({
      sessionId: activeId,
      currentIteration: 1,
      status: 'coder_generating',
      activeRole: 'assistant',
      streamDelta: 'УТЕЧКА ПОСЛЕ УДАЛЕНИЯ',
      testReport: null,
      patchDiff: null,
      explanation: null,
    });
    expect(useChatStore.getState().messages).toEqual([]);
    firstDeferred.resolve('deleted');
    await run1;

    // 2. Test switchSession (seed target session with a message so it persists in sessions list)
    const targetSessionId = 'session-target-keep';
    useChatStore.setState({
      sessions: [
        {
          id: targetSessionId,
          title: 'Существующий чат',
          projectPath: '/test/project',
          projectName: 'project',
          messages: [
            {
              id: 'm-existing',
              sessionId: targetSessionId,
              role: 'user',
              content: 'Предыдущий диалог',
              timestamp: 1,
            },
          ],
          isPinned: false,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    const secondDeferred = createDeferred<string>();
    vi.mocked(invoke).mockImplementation((cmd) => {
      if (cmd === 'cmd_pipeline_start') return secondDeferred.promise;
      return Promise.resolve(true);
    });

    const otherSessionId = useChatStore.getState().createNewSession('/test/project', 'project');
    expect(otherSessionId).not.toBe(targetSessionId);

    const run2 = useChatStore.getState().sendMessage('Запрос в сессии 2');
    await vi.waitFor(() =>
      expect(
        vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'cmd_pipeline_start'),
      ).toHaveLength(2),
    );
    const channel2 = lastRegisteredChannel;

    useChatStore.getState().enqueueMessage('Очередь сессии 2');
    useChatStore.getState().switchSession(targetSessionId);

    expect(invoke).toHaveBeenCalledWith('cmd_pipeline_abort', { sessionId: otherSessionId });
    expect(useChatStore.getState().currentSessionId).toBe(targetSessionId);
    expect(useChatStore.getState().queuedMessages).toEqual([]);

    // Stale delta from session 2 must be ignored after switching to targetSessionId
    channel2?.onmessage({
      sessionId: otherSessionId,
      currentIteration: 1,
      status: 'coder_generating',
      activeRole: 'assistant',
      streamDelta: 'УТЕЧКА ПОСЛЕ ПЕРЕКЛЮЧЕНИЯ',
      testReport: null,
      patchDiff: null,
      explanation: null,
    });
    expect(
      useChatStore.getState().messages.some((m) => m.content.includes('УТЕЧКА ПОСЛЕ ПЕРЕКЛЮЧЕНИЯ')),
    ).toBe(false);
    secondDeferred.resolve('switched');
    await run2;
  });

  it('cancels sendQueuedMessageNow dispatch if session switches while abortPipeline is awaiting', async () => {
    const startDeferred = createDeferred<string>();
    const abortDeferred = createDeferred<boolean>();

    vi.mocked(invoke).mockImplementation((cmd) => {
      if (cmd === 'cmd_pipeline_start') return startDeferred.promise;
      if (cmd === 'cmd_pipeline_abort') return abortDeferred.promise;
      return Promise.resolve('unexpected');
    });

    const otherSessionId = 'session-other-keep';
    useChatStore.setState({
      sessions: [
        {
          id: otherSessionId,
          title: 'Другой чат',
          projectPath: '/test/project',
          projectName: 'project',
          messages: [
            {
              id: 'm-other',
              sessionId: otherSessionId,
              role: 'user',
              content: 'Другой диалог',
              timestamp: 1,
            },
          ],
          isPinned: false,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    useChatStore.getState().createNewSession('/test/project', 'project');

    const run1 = useChatStore.getState().sendMessage('Долгий запрос');
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    useChatStore.getState().enqueueMessage('Срочное сообщение');
    const queuedId = useChatStore.getState().queuedMessages[0].id;

    // Trigger sendQueuedMessageNow -> suspends at await cmd_pipeline_abort
    const sendNowPromise = useChatStore.getState().sendQueuedMessageNow(queuedId);

    // User switches session while abort is still in flight
    useChatStore.getState().switchSession(otherSessionId);
    abortDeferred.resolve(true);
    await sendNowPromise;

    // Must NOT have started a second cmd_pipeline_start in the switched session!
    expect(
      vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'cmd_pipeline_start'),
    ).toHaveLength(1);
    expect(useChatStore.getState().currentSessionId).toBe(otherSessionId);

    startDeferred.resolve('aborted');
    await run1;
  });

  it('tracks activeToolStatus and toolActivityLog from Channel explanation and clears on finish/abort', async () => {
    const runDeferred = createDeferred<string>();
    vi.mocked(invoke).mockImplementation((cmd) => {
      if (cmd === 'cmd_pipeline_start') return runDeferred.promise;
      return Promise.resolve(true);
    });

    const runPromise = useChatStore.getState().sendMessage('Посмотри папку G:\\Идеи и MVP');
    await vi.waitFor(() => expect(lastRegisteredChannel).not.toBeNull());
    const sid = useChatStore.getState().currentSessionId ?? '';

    expect(useChatStore.getState().activeToolStatus).toBeNull();
    expect(useChatStore.getState().toolActivityLog).toEqual([]);

    // Step 1: reading directory
    lastRegisteredChannel?.onmessage({
      sessionId: sid,
      currentIteration: 1,
      status: 'coder_generating',
      activeRole: 'assistant',
      streamDelta: null,
      testReport: null,
      patchDiff: null,
      explanation: '📂 Читаю папку: G:\\Идеи и MVP',
    });
    expect(useChatStore.getState().activeToolStatus).toBe('📂 Читаю папку: G:\\Идеи и MVP');
    expect(useChatStore.getState().toolActivityLog).toEqual(['📂 Читаю папку: G:\\Идеи и MVP']);

    // Duplicate explanation should not duplicate log entry
    lastRegisteredChannel?.onmessage({
      sessionId: sid,
      currentIteration: 1,
      status: 'coder_generating',
      activeRole: 'assistant',
      streamDelta: null,
      testReport: null,
      patchDiff: null,
      explanation: '  📂 Читаю папку: G:\\Идеи и MVP  ',
    });
    expect(useChatStore.getState().toolActivityLog).toEqual(['📂 Читаю папку: G:\\Идеи и MVP']);

    // Step 2: reading file
    lastRegisteredChannel?.onmessage({
      sessionId: sid,
      currentIteration: 2,
      status: 'coder_generating',
      activeRole: 'assistant',
      streamDelta: null,
      testReport: null,
      patchDiff: null,
      explanation: '📄 Читаю файл: V1 MVP/README.md',
    });
    expect(useChatStore.getState().activeToolStatus).toBe('📄 Читаю файл: V1 MVP/README.md');
    expect(useChatStore.getState().toolActivityLog).toEqual([
      '📂 Читаю папку: G:\\Идеи и MVP',
      '📄 Читаю файл: V1 MVP/README.md',
    ]);

    // Finish: idle clears activeToolStatus but keeps toolActivityLog until next message
    lastRegisteredChannel?.onmessage({
      sessionId: sid,
      currentIteration: 2,
      status: 'idle',
      activeRole: 'assistant',
      streamDelta: 'Готово!',
      testReport: null,
      patchDiff: null,
      explanation: null,
    });
    expect(useChatStore.getState().isLoading).toBe(false);
    expect(useChatStore.getState().activeToolStatus).toBeNull();
    expect(useChatStore.getState().toolActivityLog).toEqual([
      '📂 Читаю папку: G:\\Идеи и MVP',
      '📄 Читаю файл: V1 MVP/README.md',
    ]);

    runDeferred.resolve('done');
    await runPromise;

    // Abort clears both activeToolStatus and toolActivityLog
    const run2Deferred = createDeferred<string>();
    vi.mocked(invoke).mockImplementation((cmd) => {
      if (cmd === 'cmd_pipeline_start') return run2Deferred.promise;
      return Promise.resolve(true);
    });
    const run2 = useChatStore.getState().sendMessage('Новый запрос');
    expect(useChatStore.getState().toolActivityLog).toEqual([]);
    lastRegisteredChannel?.onmessage({
      sessionId: useChatStore.getState().currentSessionId ?? '',
      currentIteration: 1,
      status: 'coder_generating',
      activeRole: 'assistant',
      streamDelta: null,
      testReport: null,
      patchDiff: null,
      explanation: '🔍 Ищу по проекту: MVP',
    });
    expect(useChatStore.getState().activeToolStatus).toBe('🔍 Ищу по проекту: MVP');

    await useChatStore.getState().abortPipeline();
    expect(useChatStore.getState().activeToolStatus).toBeNull();
    expect(useChatStore.getState().toolActivityLog).toEqual([]);

    run2Deferred.resolve('aborted');
    await run2;
  });

  it('supports renameSession, toggleUnreadSession (+ auto-clear on switchSession), and toggleArchiveSession', () => {
    const s1 = {
      id: 'sess-ops-1',
      title: 'Исходный чат',
      projectPath: '/test/project',
      projectName: 'project',
      messages: [
        {
          id: 'm1',
          sessionId: 'sess-ops-1',
          role: 'user' as const,
          content: 'Привет',
          timestamp: 100,
        },
      ],
      isPinned: false,
      createdAt: 100,
      updatedAt: 100,
    };
    useChatStore.setState({ sessions: [s1], currentSessionId: null, messages: [] });

    // renameSession trims and ignores blank
    useChatStore.getState().renameSession('sess-ops-1', '   ');
    expect(useChatStore.getState().sessions[0].title).toBe('Исходный чат');

    useChatStore.getState().renameSession('sess-ops-1', '  Переименованный чат  ');
    expect(useChatStore.getState().sessions[0].title).toBe('Переименованный чат');
    expect(useChatStore.getState().sessions[0].updatedAt).toBeGreaterThanOrEqual(100);

    // toggleUnreadSession toggles isUnread
    useChatStore.getState().toggleUnreadSession('sess-ops-1');
    expect(useChatStore.getState().sessions[0].isUnread).toBe(true);

    // switchSession automatically clears isUnread
    useChatStore.getState().switchSession('sess-ops-1');
    expect(useChatStore.getState().currentSessionId).toBe('sess-ops-1');
    expect(useChatStore.getState().sessions[0].isUnread).toBe(false);

    // toggleArchiveSession toggles isArchived
    useChatStore.getState().toggleArchiveSession('sess-ops-1');
    expect(useChatStore.getState().sessions[0].isArchived).toBe(true);
    useChatStore.getState().toggleArchiveSession('sess-ops-1');
    expect(useChatStore.getState().sessions[0].isArchived).toBe(false);
  });

  it('supports forkSession and splitSession (both >2 messages and <=2 messages)', () => {
    const longSession = {
      id: 'sess-long',
      title: 'Длинный диалог',
      projectPath: '/test/project',
      projectName: 'project',
      messages: [
        {
          id: 'm1',
          sessionId: 'sess-long',
          role: 'user' as const,
          content: 'Вопрос 1',
          timestamp: 1,
        },
        {
          id: 'm2',
          sessionId: 'sess-long',
          role: 'assistant' as const,
          content: 'Ответ 1',
          timestamp: 2,
        },
        {
          id: 'm3',
          sessionId: 'sess-long',
          role: 'user' as const,
          content: 'Вопрос 2',
          timestamp: 3,
        },
        {
          id: 'm4',
          sessionId: 'sess-long',
          role: 'assistant' as const,
          content: 'Ответ 2',
          timestamp: 4,
        },
      ],
      isPinned: true,
      createdAt: 1,
      updatedAt: 4,
    };
    const shortSession = {
      id: 'sess-short',
      title: 'Короткий диалог',
      projectPath: '/test/project',
      projectName: 'project',
      messages: [
        {
          id: 's1',
          sessionId: 'sess-short',
          role: 'user' as const,
          content: 'Привет',
          timestamp: 1,
        },
        {
          id: 's2',
          sessionId: 'sess-short',
          role: 'assistant' as const,
          content: 'Хай',
          timestamp: 2,
        },
      ],
      isPinned: false,
      createdAt: 1,
      updatedAt: 2,
    };
    useChatStore.setState({
      sessions: [longSession, shortSession],
      currentSessionId: 'sess-long',
      messages: longSession.messages,
    });

    // forkSession clones all messages into "{title} (ветка)" and switches to it
    const forkedId = useChatStore.getState().forkSession('sess-long');
    expect(forkedId).not.toBeNull();
    expect(useChatStore.getState().currentSessionId).toBe(forkedId);
    const forked = useChatStore.getState().sessions.find((s) => s.id === forkedId);
    expect(forked?.title).toBe('Длинный диалог (ветка)');
    expect(forked?.messages).toHaveLength(4);
    expect(forked?.messages[0].id).not.toBe('m1');
    expect(forked?.messages[0].sessionId).toBe(forkedId);
    expect(forked?.isPinned).toBe(false);

    // splitSession on >2 messages slices from the last user message
    const splitLongId = useChatStore.getState().splitSession('sess-long');
    expect(splitLongId).not.toBeNull();
    expect(useChatStore.getState().currentSessionId).toBe(splitLongId);
    const splitLong = useChatStore.getState().sessions.find((s) => s.id === splitLongId);
    expect(splitLong?.title).toBe('Длинный диалог (часть 2)');
    expect(splitLong?.messages.map((m) => m.content)).toEqual(['Вопрос 2', 'Ответ 2']);

    // splitSession on <=2 messages keeps full copy
    const splitShortId = useChatStore.getState().splitSession('sess-short');
    expect(splitShortId).not.toBeNull();
    const splitShort = useChatStore.getState().sessions.find((s) => s.id === splitShortId);
    expect(splitShort?.title).toBe('Короткий диалог (часть 2)');
    expect(splitShort?.messages.map((m) => m.content)).toEqual(['Привет', 'Хай']);
  });
});
