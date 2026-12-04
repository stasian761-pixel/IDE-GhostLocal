import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  ApplyPatchResult,
  CrashDiagnosticSnapshot,
  DapScope,
  DapSessionStatus,
  DapStackFrame,
  DapThread,
  DapVariable,
  DebugBreakpoint,
  DebugLaunchConfig,
  GhostValueAnnotation,
  ReplCompletionItem,
  ReplEvaluateResult,
  WatchExpression,
} from '../core/ipc/types';

export interface DebuggerState {
  sessionStatus: DapSessionStatus;
  breakpoints: DebugBreakpoint[];
  launchConfigs: DebugLaunchConfig[];
  activeConfigId: string | null;
  isLoading: boolean;
  error: string | null;
  toolbarPosition: { x: number; y: number };
  isDebuggerPanelOpen: boolean;

  // Scope & Variable state (TASK-032 / FEAT-SCR10-019)
  scopes: DapScope[];
  variablesByRef: Record<number, DapVariable[]>;

  // Call Stack & Thread state (TASK-032 / FEAT-SCR10-020)
  stackFrames: DapStackFrame[];
  activeFrameId: number | null;
  threads: DapThread[];
  activeThreadId: number | null;

  // Inline Ghost Values & Watch state (TASK-032 / FEAT-SCR10-019)
  ghostValues: GhostValueAnnotation[];
  watchExpressions: WatchExpression[];
  isEvaluatingWatch: boolean;

  // Debug REPL & AI Crash Analyzer state (TASK-033 / FEAT-SCR10-021..022)
  replHistory: Array<{
    id: string;
    input: string;
    output: ReplEvaluateResult;
    timestamp: number;
  }>;
  replInput: string;
  replCompletions: ReplCompletionItem[];
  activeCrashSnapshot: CrashDiagnosticSnapshot | null;
  isAnalyzingCrash: boolean;
  isApplyingPatch: boolean;
  crashDiagnosticsList: CrashDiagnosticSnapshot[];

  // Basic Actions
  startSession: (projectId: string, configId?: string) => Promise<void>;
  stopSession: (projectId: string) => Promise<void>;
  stepOver: (projectId: string) => Promise<void>;
  stepInto: (projectId: string) => Promise<void>;
  stepOut: (projectId: string) => Promise<void>;
  resume: (projectId: string) => Promise<void>;
  pause: (projectId: string) => Promise<void>;
  toggleBreakpoint: (projectId: string, filePath: string, lineNumber: number) => Promise<void>;
  addBreakpoint: (breakpoint: DebugBreakpoint) => Promise<void>;
  removeBreakpoint: (projectId: string, breakpointId: string) => Promise<void>;
  updateBreakpoint: (projectId: string, breakpoint: DebugBreakpoint) => Promise<void>;
  loadBreakpoints: (projectId: string) => Promise<void>;
  loadLaunchConfigs: (projectId: string) => Promise<void>;
  saveLaunchConfig: (projectId: string, config: DebugLaunchConfig) => Promise<void>;
  setActiveConfigId: (configId: string | null) => void;
  setToolbarPosition: (position: { x: number; y: number }) => void;
  setDebuggerPanelOpen: (open: boolean) => void;

  // Inspector actions (TASK-032)
  loadScopes: (projectId: string, frameId: number) => Promise<void>;
  loadVariables: (projectId: string, variablesReference: number) => Promise<void>;
  loadStackTrace: (projectId: string, threadId?: number) => Promise<void>;
  selectStackFrame: (projectId: string, frameId: number) => Promise<void>;
  loadThreads: (projectId: string) => Promise<void>;
  selectThread: (projectId: string, threadId: number) => Promise<void>;
  loadGhostValues: (projectId: string, filePath: string, lineNumber: number) => Promise<void>;
  loadWatchExpressions: (projectId: string) => Promise<void>;
  evaluateWatchExpression: (
    projectId: string,
    expression: string,
    frameId?: number,
  ) => Promise<void>;
  addWatchExpression: (projectId: string, expression: string) => Promise<void>;
  removeWatchExpression: (projectId: string, expressionId: string) => Promise<void>;

  // REPL & Crash Actions (TASK-033)
  evaluateRepl: (projectId: string, expression: string, frameId?: number) => Promise<void>;
  setReplInput: (input: string) => void;
  fetchReplCompletions: (
    projectId: string,
    text: string,
    column?: number,
    frameId?: number,
  ) => Promise<void>;
  clearReplHistory: () => void;
  interceptCrash: (
    projectId: string,
    exceptionType: string,
    exceptionMessage: string,
    filePath: string,
    lineNumber: number,
    stackTrace: string,
  ) => Promise<CrashDiagnosticSnapshot | null>;
  analyzeCrashWithAi: (projectId: string, diagnosticId: string) => Promise<void>;
  applyCrashPatch: (projectId: string, diagnosticId: string) => Promise<ApplyPatchResult | null>;
  saveCrashToRules: (
    projectId: string,
    diagnosticId: string,
    ruleTitle: string,
    ruleContent: string,
  ) => Promise<boolean>;
  loadCrashDiagnostics: (projectId: string) => Promise<void>;
  closeCrashModal: () => void;

  clearError: () => void;
  reset: () => void;
}

const INITIAL_SESSION_STATUS: DapSessionStatus = {
  isActive: false,
  state: 'idle',
  sessionName: 'No Active Session',
  memoryUsedBytes: 0,
};

const INITIAL_TOOLBAR_POS = { x: 380, y: 72 };

export const useDebuggerStore = create<DebuggerState>((set, get) => ({
  sessionStatus: INITIAL_SESSION_STATUS,
  breakpoints: [],
  launchConfigs: [],
  activeConfigId: null,
  isLoading: false,
  error: null,
  toolbarPosition: INITIAL_TOOLBAR_POS,
  isDebuggerPanelOpen: false,

  scopes: [],
  variablesByRef: {},
  stackFrames: [],
  activeFrameId: null,
  threads: [],
  activeThreadId: null,
  ghostValues: [],
  watchExpressions: [],
  isEvaluatingWatch: false,

  replHistory: [],
  replInput: '',
  replCompletions: [],
  activeCrashSnapshot: null,
  isAnalyzingCrash: false,
  isApplyingPatch: false,
  crashDiagnosticsList: [],

  startSession: async (projectId: string, configId?: string) => {
    const targetConfigId = configId || get().activeConfigId;
    if (!targetConfigId) {
      set({ error: 'No launch configuration selected for debugging session' });
      return;
    }
    set({ isLoading: true, error: null });
    try {
      const status = await invoke<DapSessionStatus>('cmd_dap_start_session', {
        projectId,
        configId: targetConfigId,
      });
      set({ sessionStatus: status, isLoading: false });
      if (status.isActive) {
        await get().loadThreads(projectId);
        await get().loadStackTrace(projectId);
        if (status.currentFile && status.currentLine) {
          await get().loadGhostValues(projectId, status.currentFile, status.currentLine);
        }
        await get().loadWatchExpressions(projectId);
      }
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  stopSession: async (projectId: string) => {
    set({ isLoading: true, error: null });
    try {
      await invoke<boolean>('cmd_dap_stop_session', { projectId });
      set({
        sessionStatus: {
          ...INITIAL_SESSION_STATUS,
          state: 'terminated',
        },
        scopes: [],
        variablesByRef: {},
        stackFrames: [],
        activeFrameId: null,
        ghostValues: [],
        isLoading: false,
      });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  stepOver: async (projectId: string) => {
    set({ error: null });
    try {
      const status = await invoke<DapSessionStatus>('cmd_dap_step_over', { projectId });
      set({ sessionStatus: status });
      await get().loadStackTrace(projectId);
      if (status.currentFile && status.currentLine) {
        await get().loadGhostValues(projectId, status.currentFile, status.currentLine);
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  stepInto: async (projectId: string) => {
    set({ error: null });
    try {
      const status = await invoke<DapSessionStatus>('cmd_dap_step_into', { projectId });
      set({ sessionStatus: status });
      await get().loadStackTrace(projectId);
      if (status.currentFile && status.currentLine) {
        await get().loadGhostValues(projectId, status.currentFile, status.currentLine);
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  stepOut: async (projectId: string) => {
    set({ error: null });
    try {
      const status = await invoke<DapSessionStatus>('cmd_dap_step_out', { projectId });
      set({ sessionStatus: status });
      await get().loadStackTrace(projectId);
      if (status.currentFile && status.currentLine) {
        await get().loadGhostValues(projectId, status.currentFile, status.currentLine);
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  resume: async (projectId: string) => {
    set({ error: null });
    try {
      const status = await invoke<DapSessionStatus>('cmd_dap_resume', { projectId });
      set({ sessionStatus: status });
      if (status.state.startsWith('paused')) {
        await get().loadStackTrace(projectId);
        if (status.currentFile && status.currentLine) {
          await get().loadGhostValues(projectId, status.currentFile, status.currentLine);
        }
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  pause: async (projectId: string) => {
    set({ error: null });
    try {
      const status = await invoke<DapSessionStatus>('cmd_dap_pause', { projectId });
      set({ sessionStatus: status });
      await get().loadStackTrace(projectId);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  loadScopes: async (projectId: string, frameId: number) => {
    try {
      const scopes = await invoke<DapScope[]>('cmd_dap_get_scopes', {
        projectId,
        frameId,
      });
      set({ scopes });
      if (scopes.length > 0) {
        await get().loadVariables(projectId, scopes[0].variablesReference);
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  loadVariables: async (projectId: string, variablesReference: number) => {
    try {
      const variables = await invoke<DapVariable[]>('cmd_dap_get_variables', {
        projectId,
        variablesReference,
      });
      set((state) => ({
        variablesByRef: {
          ...state.variablesByRef,
          [variablesReference]: variables,
        },
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  loadStackTrace: async (projectId: string, threadId?: number) => {
    try {
      const frames = await invoke<DapStackFrame[]>('cmd_dap_get_stack_trace', {
        projectId,
        threadId: threadId ?? get().activeThreadId,
      });
      set({
        stackFrames: frames,
        activeFrameId: frames.length > 0 ? frames[0].id : null,
      });
      if (frames.length > 0) {
        await get().loadScopes(projectId, frames[0].id);
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  selectStackFrame: async (projectId: string, frameId: number) => {
    set({ activeFrameId: frameId });
    await get().loadScopes(projectId, frameId);
  },

  loadThreads: async (projectId: string) => {
    try {
      const threads = await invoke<DapThread[]>('cmd_dap_get_threads', { projectId });
      const active = threads.find((t) => t.isActive) || (threads.length > 0 ? threads[0] : null);
      set({
        threads,
        activeThreadId: active ? active.id : null,
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  selectThread: async (projectId: string, threadId: number) => {
    set({ activeThreadId: threadId });
    await get().loadStackTrace(projectId, threadId);
  },

  loadGhostValues: async (projectId: string, filePath: string, lineNumber: number) => {
    try {
      const ghostValues = await invoke<GhostValueAnnotation[]>('cmd_dap_get_ghost_values', {
        projectId,
        filePath,
        lineNumber,
      });
      set({ ghostValues });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  loadWatchExpressions: async (projectId: string) => {
    try {
      const list = await invoke<WatchExpression[]>('cmd_dap_get_watch_expressions', {
        projectId,
      });
      set({ watchExpressions: list });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  evaluateWatchExpression: async (projectId: string, expression: string, frameId?: number) => {
    set({ isEvaluatingWatch: true });
    try {
      const result = await invoke<WatchExpression>('cmd_dap_evaluate_watch', {
        projectId,
        expression,
        frameId: frameId ?? get().activeFrameId,
      });
      set((state) => ({
        watchExpressions: state.watchExpressions.map((w) =>
          w.expression === expression ? result : w,
        ),
        isEvaluatingWatch: false,
      }));
    } catch (err) {
      set({
        isEvaluatingWatch: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  addWatchExpression: async (projectId: string, expression: string) => {
    try {
      const saved = await invoke<WatchExpression>('cmd_dap_save_watch_expression', {
        projectId,
        expression,
      });
      set((state) => ({
        watchExpressions: [...state.watchExpressions, saved],
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  removeWatchExpression: async (projectId: string, expressionId: string) => {
    try {
      await invoke<boolean>('cmd_dap_delete_watch_expression', {
        projectId,
        id: expressionId,
      });
      set((state) => ({
        watchExpressions: state.watchExpressions.filter((w) => w.id !== expressionId),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  // ---------------------------------------------------------------------------
  // REPL & Crash Actions (TASK-033)
  // ---------------------------------------------------------------------------

  evaluateRepl: async (projectId: string, expression: string, frameId?: number) => {
    const trimmed = expression.trim();
    if (!trimmed) return;

    let output: ReplEvaluateResult | null = null;
    const start = performance.now();

    // 1. Client-side evaluation for arithmetic and JavaScript expressions (e.g. 2+569 = 571)
    try {
      const fn = new Function(`"use strict"; return (${trimmed});`);
      const val = fn();
      if (val !== undefined) {
        const valType = typeof val;
        output = {
          expression: trimmed,
          result: valType === 'string' ? `"${val}"` : String(val),
          resultType: valType,
          variablesReference: 0,
          isError: false,
          executionTimeMs: Math.max(1, Math.round(performance.now() - start)),
        };
      }
    } catch {
      // Expression is not a pure arithmetic/JS literal; fall back to DAP backend
    }

    // 2. Query DAP backend if not resolved client-side
    if (!output) {
      try {
        output = await invoke<ReplEvaluateResult>('cmd_dap_repl_evaluate', {
          projectId,
          frameId: frameId ?? get().activeFrameId,
          expression: trimmed,
        });
      } catch (err) {
        output = {
          expression: trimmed,
          result: err instanceof Error ? err.message : String(err),
          resultType: 'error',
          variablesReference: 0,
          isError: true,
          executionTimeMs: Math.max(1, Math.round(performance.now() - start)),
        };
      }
    }

    set((state) => ({
      replHistory: [
        ...state.replHistory,
        {
          id: `repl-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          input: trimmed,
          output,
          timestamp: Date.now(),
        },
      ],
      replInput: '',
    }));
  },

  setReplInput: (input: string) => {
    set({ replInput: input });
  },

  fetchReplCompletions: async (
    projectId: string,
    text: string,
    column?: number,
    frameId?: number,
  ) => {
    try {
      const completions = await invoke<ReplCompletionItem[]>('cmd_dap_repl_get_completions', {
        projectId,
        frameId: frameId ?? get().activeFrameId,
        text,
        column: column ?? text.length,
      });
      set({ replCompletions: completions });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  clearReplHistory: () => {
    set({ replHistory: [] });
  },

  interceptCrash: async (
    projectId: string,
    exceptionType: string,
    exceptionMessage: string,
    filePath: string,
    lineNumber: number,
    stackTrace: string,
  ) => {
    try {
      const snapshot = await invoke<CrashDiagnosticSnapshot>('cmd_dap_intercept_crash', {
        projectId,
        exceptionType,
        exceptionMessage,
        filePath,
        lineNumber,
        stackTrace,
      });
      set((state) => ({
        activeCrashSnapshot: snapshot,
        crashDiagnosticsList: [...state.crashDiagnosticsList, snapshot],
      }));
      return snapshot;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  analyzeCrashWithAi: async (projectId: string, diagnosticId: string) => {
    set({ isAnalyzingCrash: true });
    try {
      const updated = await invoke<CrashDiagnosticSnapshot>('cmd_dap_analyze_crash_with_ai', {
        projectId,
        diagnosticId,
      });
      set((state) => ({
        activeCrashSnapshot: updated,
        crashDiagnosticsList: state.crashDiagnosticsList.map((c) =>
          c.id === diagnosticId ? updated : c,
        ),
        isAnalyzingCrash: false,
      }));
    } catch (err) {
      set({
        isAnalyzingCrash: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  applyCrashPatch: async (projectId: string, diagnosticId: string) => {
    set({ isApplyingPatch: true });
    try {
      const result = await invoke<ApplyPatchResult>('cmd_dap_apply_crash_patch', {
        projectId,
        diagnosticId,
      });
      set({ isApplyingPatch: false });
      return result;
    } catch (err) {
      set({
        isApplyingPatch: false,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  saveCrashToRules: async (
    projectId: string,
    diagnosticId: string,
    ruleTitle: string,
    ruleContent: string,
  ) => {
    try {
      return await invoke<boolean>('cmd_dap_save_crash_rule', {
        projectId,
        diagnosticId,
        ruleTitle,
        ruleContent,
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  loadCrashDiagnostics: async (projectId: string) => {
    try {
      const list = await invoke<CrashDiagnosticSnapshot[]>('cmd_dap_get_crash_diagnostics', {
        projectId,
      });
      set({ crashDiagnosticsList: list });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  closeCrashModal: () => {
    set({ activeCrashSnapshot: null });
  },

  loadBreakpoints: async (projectId: string) => {
    set({ isLoading: true, error: null });
    try {
      const breakpoints = await invoke<DebugBreakpoint[]>('cmd_dap_get_breakpoints', {
        projectId,
      });
      set({ breakpoints, isLoading: false });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  toggleBreakpoint: async (projectId: string, filePath: string, lineNumber: number) => {
    const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();
    const targetNorm = norm(filePath);
    const existing = get().breakpoints.find(
      (b) => norm(b.filePath) === targetNorm && b.lineNumber === lineNumber,
    );
    let nextBreakpoints: DebugBreakpoint[];
    if (existing) {
      nextBreakpoints = get().breakpoints.filter((b) => b.id !== existing.id);
    } else {
      const newBp: DebugBreakpoint = {
        id: `bp-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        projectId,
        filePath,
        lineNumber,
        isEnabled: true,
        kind: 'standard',
        isVerified: true,
      };
      nextBreakpoints = [...get().breakpoints, newBp];
    }

    // Optimistic UI update so red breakpoint dot renders immediately
    set({ breakpoints: nextBreakpoints });

    try {
      const updated = await invoke<DebugBreakpoint[]>('cmd_dap_set_breakpoints', {
        projectId,
        filePath,
        breakpoints: nextBreakpoints.filter((b) => norm(b.filePath) === targetNorm),
      });
      const otherFiles = nextBreakpoints.filter((b) => norm(b.filePath) !== targetNorm);
      set({ breakpoints: [...otherFiles, ...updated] });
    } catch (err) {
      // IPC sync error is non-fatal; keep optimistic state
      console.warn('cmd_dap_set_breakpoints sync error:', err);
    }
  },

  addBreakpoint: async (breakpoint: DebugBreakpoint) => {
    const { projectId, filePath } = breakpoint;
    const currentForFile = get().breakpoints.filter((b) => b.filePath === filePath);
    const updatedForFile = [...currentForFile, breakpoint];

    try {
      const synced = await invoke<DebugBreakpoint[]>('cmd_dap_set_breakpoints', {
        projectId,
        filePath,
        breakpoints: updatedForFile,
      });
      const otherFiles = get().breakpoints.filter((b) => b.filePath !== filePath);
      set({ breakpoints: [...otherFiles, ...synced] });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  removeBreakpoint: async (projectId: string, breakpointId: string) => {
    const target = get().breakpoints.find((b) => b.id === breakpointId);
    if (!target) return;
    const nextList = get().breakpoints.filter((b) => b.id !== breakpointId);

    try {
      const synced = await invoke<DebugBreakpoint[]>('cmd_dap_set_breakpoints', {
        projectId,
        filePath: target.filePath,
        breakpoints: nextList.filter((b) => b.filePath === target.filePath),
      });
      const otherFiles = nextList.filter((b) => b.filePath !== target.filePath);
      set({ breakpoints: [...otherFiles, ...synced] });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  updateBreakpoint: async (projectId: string, breakpoint: DebugBreakpoint) => {
    const nextList = get().breakpoints.map((b) => (b.id === breakpoint.id ? breakpoint : b));
    try {
      const synced = await invoke<DebugBreakpoint[]>('cmd_dap_set_breakpoints', {
        projectId,
        filePath: breakpoint.filePath,
        breakpoints: nextList.filter((b) => b.filePath === breakpoint.filePath),
      });
      const otherFiles = nextList.filter((b) => b.filePath !== breakpoint.filePath);
      set({ breakpoints: [...otherFiles, ...synced] });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  loadLaunchConfigs: async (projectId: string) => {
    set({ isLoading: true, error: null });
    try {
      const configs = await invoke<DebugLaunchConfig[]>('cmd_dap_get_launch_configs', {
        projectId,
      });
      set({
        launchConfigs: configs,
        activeConfigId: get().activeConfigId || (configs.length > 0 ? configs[0].id : null),
        isLoading: false,
      });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  saveLaunchConfig: async (projectId: string, config: DebugLaunchConfig) => {
    set({ isLoading: true, error: null });
    try {
      const saved = await invoke<DebugLaunchConfig>('cmd_dap_save_launch_config', {
        projectId,
        config,
      });
      const existing = get().launchConfigs;
      const idx = existing.findIndex((c) => c.id === saved.id);
      const updated =
        idx >= 0 ? existing.map((c) => (c.id === saved.id ? saved : c)) : [...existing, saved];
      set({ launchConfigs: updated, activeConfigId: saved.id, isLoading: false });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  setActiveConfigId: (configId: string | null) => {
    set({ activeConfigId: configId });
  },

  setToolbarPosition: (position: { x: number; y: number }) => {
    set({ toolbarPosition: position });
  },

  setDebuggerPanelOpen: (open: boolean) => {
    set({ isDebuggerPanelOpen: open });
  },

  clearError: () => {
    set({ error: null });
  },

  reset: () => {
    set({
      sessionStatus: INITIAL_SESSION_STATUS,
      breakpoints: [],
      launchConfigs: [],
      activeConfigId: null,
      isLoading: false,
      error: null,
      toolbarPosition: INITIAL_TOOLBAR_POS,
      isDebuggerPanelOpen: false,
      scopes: [],
      variablesByRef: {},
      stackFrames: [],
      activeFrameId: null,
      threads: [],
      activeThreadId: null,
      ghostValues: [],
      watchExpressions: [],
      isEvaluatingWatch: false,
      replHistory: [],
      replInput: '',
      replCompletions: [],
      activeCrashSnapshot: null,
      isAnalyzingCrash: false,
      isApplyingPatch: false,
      crashDiagnosticsList: [],
    });
  },
}));
