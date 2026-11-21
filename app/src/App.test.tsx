import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { useAppStore } from './stores/appStore';

// Mock Tauri invoke & window
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue({
    memoryRssMb: 25.0,
    uptimeSeconds: 10,
    osVersion: 'Windows 10',
    arch: 'x86_64',
  }),
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    minimize: vi.fn(),
    maximize: vi.fn(),
    unmaximize: vi.fn(),
    toggleMaximize: vi.fn(),
    isMaximized: vi.fn().mockResolvedValue(false),
    onResized: vi.fn().mockResolvedValue(() => {}),
  }),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock('@xterm/xterm', () => ({
  Terminal: vi.fn().mockImplementation(() => ({
    open: vi.fn(),
    loadAddon: vi.fn(),
    dispose: vi.fn(),
    clear: vi.fn(),
    write: vi.fn(),
    focus: vi.fn(),
    onData: vi.fn().mockReturnValue({ dispose: vi.fn() }),
    cols: 80,
    rows: 24,
  })),
}));

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: vi.fn().mockImplementation(() => ({
    fit: vi.fn(),
  })),
}));

vi.mock('@xterm/addon-canvas', () => ({
  CanvasAddon: vi.fn().mockImplementation(() => ({})),
}));

describe('App Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      currentScreen: 'welcome',
      isInitialized: false,
      appMemoryMb: 20.0,
      uptimeSeconds: 0,
      activeProjectId: null,
    });
  });

  it('renders loading skeleton when not initialized (UI State: loading)', () => {
    useAppStore.setState({ isInitialized: false });
    render(<App />);

    expect(screen.getByText('Инициализация ядра LocalGhost IDE...')).toBeDefined();
  });

  it('renders TitleBar and WelcomeScreen when initialized (UI State: ready / welcome)', () => {
    useAppStore.setState({ isInitialized: true, currentScreen: 'welcome' });
    render(<App />);

    expect(screen.getAllByText('LocalGhost IDE').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Недавние проекты')).toBeDefined();
    expect(screen.getByText('Быстрый старт')).toBeDefined();
  });

  it('renders MainWorkspace when currentScreen is workspace', () => {
    useAppStore.setState({
      isInitialized: true,
      currentScreen: 'workspace',
      activeProjectId: 'proj-1',
    });
    render(<App />);

    expect(screen.getByText('LocalGhost IDE')).toBeDefined();
    expect(screen.getByText('Закрыть проект')).toBeDefined();
  });

  it('renders SetupWizard when currentScreen is wizard', () => {
    useAppStore.setState({ isInitialized: true, currentScreen: 'wizard' });
    render(<App />);

    expect(screen.getByText('LocalGhost IDE')).toBeDefined();
    expect(screen.getByText('Мастер оборудования & Профиль производительности')).toBeDefined();
  });
});
