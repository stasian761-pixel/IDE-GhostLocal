import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type { TerminalSession } from '../core/ipc/types';

export type { TerminalSession };

export interface TerminalState {
  isOpen: boolean;
  panelHeight: number;
  sessions: TerminalSession[];
  activeSessionId: string | null;
  isMaximized: boolean;

  toggleTerminal: () => void;
  openTerminal: () => void;
  closeTerminal: () => void;
  setPanelHeight: (height: number) => void;
  toggleMaximize: () => void;
  createSession: (
    type?: 'terminal' | 'sidecar_logs' | 'repl',
    title?: string,
    cwd?: string,
  ) => Promise<string>;
  closeSession: (sessionId: string) => Promise<void>;
  setActiveSession: (sessionId: string) => void;
  reset: () => void;
}

const MIN_HEIGHT = 120;
const MAX_HEIGHT = 600;
const DEFAULT_HEIGHT = 260;

const DEFAULT_SESSIONS: TerminalSession[] = [
  {
    id: 'term-1',
    title: 'Терминал 1',
    type: 'terminal',
    isRunning: true,
  },
  {
    id: 'debug-repl',
    title: 'Debug REPL',
    type: 'repl',
    isRunning: true,
  },
  {
    id: 'sidecar-logs',
    title: 'Логи Sidecar',
    type: 'sidecar_logs',
    isRunning: true,
  },
];

export const useTerminalStore = create<TerminalState>((set, get) => ({
  isOpen: false,
  panelHeight: DEFAULT_HEIGHT,
  sessions: DEFAULT_SESSIONS,
  activeSessionId: 'term-1',
  isMaximized: false,

  toggleTerminal: () => {
    const { isOpen, sessions } = get();
    if (!isOpen) {
      if (sessions.length === 0) {
        set({ sessions: DEFAULT_SESSIONS, activeSessionId: 'term-1' });
      }
      set({ isOpen: true });
    } else {
      set({ isOpen: false });
    }
  },

  openTerminal: () => {
    const { sessions } = get();
    if (sessions.length === 0) {
      set({ sessions: DEFAULT_SESSIONS, activeSessionId: 'term-1' });
    }
    set({ isOpen: true });
  },

  closeTerminal: () => {
    set({ isOpen: false });
  },

  setPanelHeight: (height: number) => {
    const clamped = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(height)));
    set({ panelHeight: clamped });
  },

  toggleMaximize: () => {
    set((state) => ({ isMaximized: !state.isMaximized }));
  },

  createSession: async (type = 'terminal', title?: string, cwd?: string) => {
    const id = `term_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const currentSessions = get().sessions;

    let defaultTitle = title;
    if (!defaultTitle) {
      if (type === 'sidecar_logs') {
        defaultTitle = 'Логи Sidecar';
      } else {
        const terminalCount = currentSessions.filter((s) => s.type === 'terminal').length;
        defaultTitle = `Терминал ${terminalCount + 1}`;
      }
    }

    const newSession: TerminalSession = {
      id,
      title: defaultTitle,
      type,
      cwd,
      isRunning: true,
    };

    set({
      sessions: [...currentSessions, newSession],
      activeSessionId: id,
      isOpen: true,
    });

    return id;
  },

  closeSession: async (sessionId: string) => {
    try {
      await invoke('cmd_terminal_close', { sessionId }).catch(() => {});
    } catch {
      // safe fallback
    }

    const { sessions, activeSessionId } = get();
    const remaining = sessions.filter((s) => s.id !== sessionId);

    let nextActiveId = activeSessionId;
    if (activeSessionId === sessionId) {
      nextActiveId = remaining.length > 0 ? remaining[remaining.length - 1].id : null;
    }

    set({
      sessions: remaining,
      activeSessionId: nextActiveId,
      isOpen: remaining.length > 0 ? get().isOpen : false,
    });
  },

  setActiveSession: (sessionId: string) => {
    set({ activeSessionId: sessionId });
  },

  reset: () => {
    set({
      isOpen: false,
      panelHeight: DEFAULT_HEIGHT,
      sessions: DEFAULT_SESSIONS,
      activeSessionId: 'term-1',
      isMaximized: false,
    });
  },
}));
