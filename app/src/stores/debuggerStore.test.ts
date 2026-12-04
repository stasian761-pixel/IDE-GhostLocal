import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DapScope,
  DapSessionStatus,
  DapThread,
  DapVariable,
  DebugLaunchConfig,
  GhostValueAnnotation,
  WatchExpression,
} from '../core/ipc/types';
import { useDebuggerStore } from './debuggerStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('debuggerStore (TASK-031 & TASK-032 / FEAT-SCR10-017..020)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useDebuggerStore.getState().reset();
  });

  it('initializes with default idle state and empty inspector collections', () => {
    const state = useDebuggerStore.getState();
    expect(state.sessionStatus.isActive).toBe(false);
    expect(state.sessionStatus.state).toBe('idle');
    expect(state.breakpoints).toEqual([]);
    expect(state.launchConfigs).toEqual([]);
    expect(state.scopes).toEqual([]);
    expect(state.stackFrames).toEqual([]);
    expect(state.ghostValues).toEqual([]);
    expect(state.watchExpressions).toEqual([]);
    expect(state.activeFrameId).toBeNull();
  });

  it('loads launch configs and sets first config as active', async () => {
    const mockConfigs: DebugLaunchConfig[] = [
      {
        id: 'cfg-1',
        projectId: 'proj-1',
        name: 'Node Tests',
        adapterType: 'node',
        requestType: 'launch',
        program: 'test.js',
      },
    ];

    vi.mocked(invoke).mockResolvedValueOnce(mockConfigs);
    await useDebuggerStore.getState().loadLaunchConfigs('proj-1');

    const state = useDebuggerStore.getState();
    expect(state.launchConfigs).toHaveLength(1);
    expect(state.activeConfigId).toBe('cfg-1');
  });

  it('starts session and loads initial stack trace and watch expressions', async () => {
    const mockStatus: DapSessionStatus = {
      isActive: true,
      state: 'paused_on_breakpoint',
      currentFile: 'src/main.ts',
      currentLine: 42,
      sessionName: 'Node Debug',
      memoryUsedBytes: 42 * 1024 * 1024,
      threadId: 1,
    };

    useDebuggerStore.getState().setActiveConfigId('cfg-1');
    vi.mocked(invoke)
      .mockResolvedValueOnce(mockStatus) // cmd_dap_start_session
      .mockResolvedValueOnce([{ id: 1, name: 'Main Thread', isActive: true }]) // loadThreads
      .mockResolvedValueOnce([
        {
          id: 1,
          name: 'main',
          sourcePath: 'src/main.ts',
          line: 42,
          column: 1,
          isUserCode: true,
        },
      ]) // loadStackTrace
      .mockResolvedValueOnce([{ name: 'Local', variablesReference: 1001, expensive: false }]) // loadScopes
      .mockResolvedValueOnce([{ name: 'x', value: '42', varType: 'number', variablesReference: 0 }]) // loadVariables
      .mockResolvedValueOnce([{ lineNumber: 42, displayText: 'x = 42' }]) // loadGhostValues
      .mockResolvedValueOnce([]); // loadWatchExpressions

    await useDebuggerStore.getState().startSession('proj-1');

    const state = useDebuggerStore.getState();
    expect(state.sessionStatus.isActive).toBe(true);
    expect(state.stackFrames).toHaveLength(1);
    expect(state.ghostValues).toHaveLength(1);
  });

  it('loads scopes and auto-fetches variables for the first scope', async () => {
    const mockScopes: DapScope[] = [
      { name: 'Local', variablesReference: 1001, expensive: false },
      { name: 'Global', variablesReference: 1002, expensive: true },
    ];
    const mockVars: DapVariable[] = [
      {
        name: 'total',
        value: '1500',
        varType: 'number',
        variablesReference: 0,
      },
    ];

    vi.mocked(invoke)
      .mockResolvedValueOnce(mockScopes) // cmd_dap_get_scopes
      .mockResolvedValueOnce(mockVars); // cmd_dap_get_variables

    await useDebuggerStore.getState().loadScopes('proj-1', 1);

    const state = useDebuggerStore.getState();
    expect(state.scopes).toHaveLength(2);
    expect(state.variablesByRef[1001]).toEqual(mockVars);
  });

  it('switches active stack frame and loads associated scopes', async () => {
    const mockScopes: DapScope[] = [
      { name: 'Local (Frame 2)', variablesReference: 2001, expensive: false },
    ];

    vi.mocked(invoke).mockResolvedValueOnce(mockScopes).mockResolvedValueOnce([]);

    await useDebuggerStore.getState().selectStackFrame('proj-1', 2);

    expect(useDebuggerStore.getState().activeFrameId).toBe(2);
    expect(useDebuggerStore.getState().scopes[0].name).toBe('Local (Frame 2)');
  });

  it('loads and manages threads and switches active thread', async () => {
    const mockThreads: DapThread[] = [
      { id: 1, name: 'Main', isActive: true },
      { id: 2, name: 'Worker', isActive: false },
    ];

    vi.mocked(invoke).mockResolvedValueOnce(mockThreads);
    await useDebuggerStore.getState().loadThreads('proj-1');

    expect(useDebuggerStore.getState().threads).toHaveLength(2);
    expect(useDebuggerStore.getState().activeThreadId).toBe(1);

    // Select second thread
    vi.mocked(invoke).mockResolvedValueOnce([]);
    await useDebuggerStore.getState().selectThread('proj-1', 2);
    expect(useDebuggerStore.getState().activeThreadId).toBe(2);
  });

  it('loads ghost value annotations for current line', async () => {
    const mockGhost: GhostValueAnnotation[] = [
      { lineNumber: 18, displayText: 'price = 100 | count = 2' },
    ];

    vi.mocked(invoke).mockResolvedValueOnce(mockGhost);
    await useDebuggerStore.getState().loadGhostValues('proj-1', 'calc.ts', 18);

    expect(useDebuggerStore.getState().ghostValues).toEqual(mockGhost);
  });

  it('manages watch expressions: load, add, evaluate, remove', async () => {
    const initialWatch: WatchExpression = {
      id: 'w-1',
      expression: 'item.price',
      resultValue: '500',
      resultType: 'number',
    };

    vi.mocked(invoke).mockResolvedValueOnce([initialWatch]);
    await useDebuggerStore.getState().loadWatchExpressions('proj-1');
    expect(useDebuggerStore.getState().watchExpressions).toHaveLength(1);

    // Add expression
    const newWatch: WatchExpression = {
      id: 'w-2',
      expression: 'price * 2',
      resultValue: '1000',
      resultType: 'number',
    };
    vi.mocked(invoke).mockResolvedValueOnce(newWatch);
    await useDebuggerStore.getState().addWatchExpression('proj-1', 'price * 2');
    expect(useDebuggerStore.getState().watchExpressions).toHaveLength(2);

    // Remove expression
    vi.mocked(invoke).mockResolvedValueOnce(true);
    await useDebuggerStore.getState().removeWatchExpression('proj-1', 'w-1');
    expect(useDebuggerStore.getState().watchExpressions).toHaveLength(1);
    expect(useDebuggerStore.getState().watchExpressions[0].id).toBe('w-2');
  });

  it('clears session and inspector state on stopSession', async () => {
    useDebuggerStore.setState({
      scopes: [{ name: 'Local', variablesReference: 1, expensive: false }],
      stackFrames: [{ id: 1, name: 'f', line: 1, column: 1, isUserCode: true }],
      ghostValues: [{ lineNumber: 1, displayText: 'v = 1' }],
    });

    vi.mocked(invoke).mockResolvedValueOnce(true);
    await useDebuggerStore.getState().stopSession('proj-1');

    const state = useDebuggerStore.getState();
    expect(state.sessionStatus.state).toBe('terminated');
    expect(state.scopes).toHaveLength(0);
    expect(state.stackFrames).toHaveLength(0);
    expect(state.ghostValues).toHaveLength(0);
  });

  it('evaluates REPL expression, records history and clears input', async () => {
    const mockOutput = {
      expression: 'item.price',
      result: '1200.50',
      resultType: 'number',
      variablesReference: 0,
      isError: false,
      executionTimeMs: 4,
    };

    useDebuggerStore.getState().setReplInput('item.price');
    expect(useDebuggerStore.getState().replInput).toBe('item.price');

    vi.mocked(invoke).mockResolvedValueOnce(mockOutput);
    await useDebuggerStore.getState().evaluateRepl('proj-1', 'item.price');

    const state = useDebuggerStore.getState();
    expect(state.replHistory).toHaveLength(1);
    expect(state.replHistory[0].input).toBe('item.price');
    expect(state.replHistory[0].output.result).toBe('1200.50');
    expect(state.replInput).toBe('');
  });

  it('fetches REPL autocompletions and clears history', async () => {
    vi.mocked(invoke).mockResolvedValueOnce([
      { label: 'price', kind: 'variable', text: 'price' },
      { label: 'quantity', kind: 'variable', text: 'quantity' },
    ]);

    await useDebuggerStore.getState().fetchReplCompletions('proj-1', 'pr');
    expect(useDebuggerStore.getState().replCompletions).toHaveLength(2);

    useDebuggerStore.getState().clearReplHistory();
    expect(useDebuggerStore.getState().replHistory).toHaveLength(0);
  });

  it('intercepts crash, triggers AI analysis and applies patch', async () => {
    const mockSnapshot = {
      id: 'crash-1',
      projectId: 'proj-1',
      sessionId: 'sess-1',
      exceptionType: 'TypeError',
      exceptionMessage: 'item.discount.rate is undefined',
      filePath: 'src/calc.ts',
      lineNumber: 42,
      stackTraceRaw: 'at calculateMargin (calc.ts:42)',
      localScopeSnapshot: {},
      surroundingCode: 'const rate = item.discount.rate;',
      createdAt: '2026-11-28',
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockSnapshot); // cmd_dap_intercept_crash
    const intercepted = await useDebuggerStore
      .getState()
      .interceptCrash(
        'proj-1',
        'TypeError',
        'item.discount.rate is undefined',
        'src/calc.ts',
        42,
        'stack',
      );
    expect(intercepted?.id).toBe('crash-1');
    expect(useDebuggerStore.getState().activeCrashSnapshot?.id).toBe('crash-1');

    // AI Analysis
    const analyzedSnapshot = {
      ...mockSnapshot,
      rootCauseAnalysis: 'Объект discount опционален',
      proposedPatchDiff: '@@ -42 +42 @@\n- rate\n+ rate ?? 0',
    };
    vi.mocked(invoke).mockResolvedValueOnce(analyzedSnapshot); // cmd_dap_analyze_crash_with_ai
    await useDebuggerStore.getState().analyzeCrashWithAi('proj-1', 'crash-1');
    expect(useDebuggerStore.getState().activeCrashSnapshot?.rootCauseAnalysis).toBe(
      'Объект discount опционален',
    );

    // Apply Patch
    vi.mocked(invoke).mockResolvedValueOnce({
      success: true,
      appliedFiles: ['src/calc.ts'],
      message: 'Патч применен',
    });
    const patchRes = await useDebuggerStore.getState().applyCrashPatch('proj-1', 'crash-1');
    expect(patchRes?.success).toBe(true);

    // Save Rule
    vi.mocked(invoke).mockResolvedValueOnce(true);
    const ruleOk = await useDebuggerStore
      .getState()
      .saveCrashToRules('proj-1', 'crash-1', 'Rule Title', 'Content');
    expect(ruleOk).toBe(true);

    useDebuggerStore.getState().closeCrashModal();
    expect(useDebuggerStore.getState().activeCrashSnapshot).toBeNull();
  });
});
