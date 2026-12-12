import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PipelineStepUpdate } from '../core/ipc/types';
import { useChatStore } from './chatStore';
import { useDiffViewerStore } from './diffViewerStore';
import { useWorkspaceStore } from './workspaceStore';

let lastRegisteredChannel: { onmessage: (update: PipelineStepUpdate) => void } | null = null;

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
    vi.mocked(invoke).mockResolvedValueOnce('session-123');

    await useChatStore.getState().sendMessage('Создай функцию проверки типов', ['src/types.ts']);

    const state = useChatStore.getState();
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].role).toBe('user');
    expect(state.messages[0].content).toBe('Создай функцию проверки типов');
    expect(state.pipelineStatus).toBe('coder_generating');
    expect(state.currentIteration).toBe(1);
    expect(state.isLoading).toBe(true);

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

  it('creates and registers skill from natural language prompt without launching coder pipeline', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_customization_save_skill') {
        return {
          id: 'skill-stack-selector',
          name: 'stack-selector',
          command: '/stack-selector',
          scope: 'Workspace',
          kind: 'skill',
          description:
            'Анализ требований, выбор и валидация архитектурного стека с учетом NFR и Road Map 3.0',
          path: '/test/project/.agents/skills/stack-selector/SKILL.md',
        };
      }
      if (cmd === 'cmd_fs_read_file') {
        return {
          content: '# Stack Selector',
          lineEnding: 'LF',
          encoding: 'utf-8',
          isReadonly: false,
          mtimeMs: 12345,
        };
      }
      return null;
    });

    await useChatStore
      .getState()
      .sendMessage('Создай скилл для правильного определения стека для разработки');

    const state = useChatStore.getState();
    expect(state.messages).toHaveLength(2);
    const systemReply = state.messages[1];
    expect(systemReply.content).toContain('Навык успешно создан и зарегистрирован!');
    expect(systemReply.content).toContain('/stack-selector');
    expect(systemReply.content).toContain('[📝 Открыть SKILL.md в Monaco Editor]');
    expect(systemReply.content).toContain('Сводка навыка (Summary)');

    // File should be opened in Monaco Editor workspace tabs!
    expect(useWorkspaceStore.getState().openTabs.some((t) => t.filePath.includes('SKILL.md'))).toBe(
      true,
    );

    // Pipeline must NOT be started!
    expect(invoke).not.toHaveBeenCalledWith('cmd_pipeline_start', expect.anything());
  });
});
