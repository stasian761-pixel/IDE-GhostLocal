import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTerminalStore } from './terminalStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockImplementation(async (cmd: string) => {
    if (cmd === 'cmd_terminal_close') return null;
    return null;
  }),
}));

describe('terminalStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTerminalStore.getState().reset();
  });

  it('initializes with default hidden state and pre-configured tabs', () => {
    const state = useTerminalStore.getState();
    expect(state.isOpen).toBe(false);
    expect(state.panelHeight).toBe(260);
    expect(state.sessions.length).toBe(3);
    expect(state.sessions[0].title).toBe('Терминал 1');
    expect(state.sessions[0].type).toBe('terminal');
    expect(state.sessions[1].title).toBe('Debug REPL');
    expect(state.sessions[1].type).toBe('repl');
    expect(state.sessions[2].title).toBe('Логи Sidecar');
    expect(state.sessions[2].type).toBe('sidecar_logs');
    expect(state.activeSessionId).toBe('term-1');
    expect(state.isMaximized).toBe(false);
  });

  it('toggleTerminal opens terminal and keeps default sessions intact', async () => {
    useTerminalStore.getState().toggleTerminal();

    const state = useTerminalStore.getState();
    expect(state.isOpen).toBe(true);
    expect(state.sessions.length).toBe(3);
    expect(state.activeSessionId).toBe('term-1');

    // Toggle again closes
    useTerminalStore.getState().toggleTerminal();
    expect(useTerminalStore.getState().isOpen).toBe(false);
  });

  it('openTerminal and closeTerminal manage visibility', () => {
    useTerminalStore.getState().openTerminal();
    expect(useTerminalStore.getState().isOpen).toBe(true);

    useTerminalStore.getState().closeTerminal();
    expect(useTerminalStore.getState().isOpen).toBe(false);
  });

  it('setPanelHeight clamps height to [120, 600]', () => {
    useTerminalStore.getState().setPanelHeight(50);
    expect(useTerminalStore.getState().panelHeight).toBe(120);

    useTerminalStore.getState().setPanelHeight(800);
    expect(useTerminalStore.getState().panelHeight).toBe(600);

    useTerminalStore.getState().setPanelHeight(350);
    expect(useTerminalStore.getState().panelHeight).toBe(350);
  });

  it('toggleMaximize toggles isMaximized state', () => {
    useTerminalStore.getState().toggleMaximize();
    expect(useTerminalStore.getState().isMaximized).toBe(true);

    useTerminalStore.getState().toggleMaximize();
    expect(useTerminalStore.getState().isMaximized).toBe(false);
  });

  it('createSession creates terminal and sidecar_logs sessions correctly', async () => {
    useTerminalStore.setState({
      sessions: [],
      activeSessionId: null,
      isOpen: false,
    });

    const id1 = await useTerminalStore.getState().createSession('terminal');
    const id2 = await useTerminalStore.getState().createSession('sidecar_logs');

    const state = useTerminalStore.getState();
    expect(state.sessions.length).toBe(2);
    expect(state.sessions[0].id).toBe(id1);
    expect(state.sessions[0].title).toBe('Терминал 1');
    expect(state.sessions[1].id).toBe(id2);
    expect(state.sessions[1].title).toBe('Логи Sidecar');
    expect(state.activeSessionId).toBe(id2);
  });

  it('closeSession closes session and shifts active session or closes panel', async () => {
    useTerminalStore.setState({
      sessions: [],
      activeSessionId: null,
      isOpen: true,
    });

    const id1 = await useTerminalStore.getState().createSession('terminal', 'T1');
    const id2 = await useTerminalStore.getState().createSession('terminal', 'T2');

    expect(useTerminalStore.getState().activeSessionId).toBe(id2);

    // Close active T2 -> should switch to T1
    await useTerminalStore.getState().closeSession(id2);
    expect(useTerminalStore.getState().sessions.length).toBe(1);
    expect(useTerminalStore.getState().activeSessionId).toBe(id1);
    expect(useTerminalStore.getState().isOpen).toBe(true);

    // Close last session -> closes panel
    await useTerminalStore.getState().closeSession(id1);
    expect(useTerminalStore.getState().sessions.length).toBe(0);
    expect(useTerminalStore.getState().activeSessionId).toBeNull();
    expect(useTerminalStore.getState().isOpen).toBe(false);
  });

  it('setActiveSession updates activeSessionId', async () => {
    const id1 = await useTerminalStore.getState().createSession('terminal', 'T1');
    const id2 = await useTerminalStore.getState().createSession('terminal', 'T2');

    useTerminalStore.getState().setActiveSession(id1);
    expect(useTerminalStore.getState().activeSessionId).toBe(id1);

    useTerminalStore.getState().setActiveSession(id2);
    expect(useTerminalStore.getState().activeSessionId).toBe(id2);
  });
});
