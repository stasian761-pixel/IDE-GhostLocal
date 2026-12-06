import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../stores/appStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { useQuickOpenStore } from '../../stores/quickOpenStore';
import { TitleBar } from './TitleBar';

// Mock Tauri invoke
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));

// Mock Tauri window
const mockMinimize = vi.fn().mockResolvedValue(undefined);
const mockMaximize = vi.fn().mockResolvedValue(undefined);
const mockUnmaximize = vi.fn().mockResolvedValue(undefined);
const mockIsMaximized = vi.fn().mockResolvedValue(false);

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    minimize: mockMinimize,
    maximize: mockMaximize,
    unmaximize: mockUnmaximize,
    isMaximized: mockIsMaximized,
  }),
}));

import { invoke } from '@tauri-apps/api/core';

describe('TitleBar Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      appMemoryMb: 35.4,
    });
  });

  it('renders application branding and version', () => {
    render(<TitleBar />);
    expect(screen.getByText('LocalGhost IDE')).toBeDefined();
    expect(screen.getByText('v1.0.0-alpha')).toBeDefined();
  });

  it('renders Air-Gapped Shield badge correctly', () => {
    render(<TitleBar />);
    expect(screen.getByText('Air-Gapped Shield: 100% Local')).toBeDefined();
  });

  it('renders memory telemetry indicator from Zustand store', () => {
    render(<TitleBar />);
    expect(screen.getByText('RAM: 35.4 MB')).toBeDefined();
  });

  it('renders fallback memory indicator when appMemoryMb is zero', () => {
    useAppStore.setState({ appMemoryMb: 0 });
    render(<TitleBar />);
    expect(screen.getByText('RAM: < 80 MB')).toBeDefined();
  });

  it('handles minimize window button click', async () => {
    render(<TitleBar />);
    const minimizeBtn = screen.getByRole('button', { name: /Свернуть окно/i });
    fireEvent.click(minimizeBtn);
    expect(mockMinimize).toHaveBeenCalledTimes(1);
  });

  it('handles minimize to tray button click via Tauri invoke', async () => {
    render(<TitleBar />);
    const trayBtn = screen.getByRole('button', { name: /Свернуть в системный трей/i });
    fireEvent.click(trayBtn);
    expect(invoke).toHaveBeenCalledWith('cmd_minimize_to_tray');
  });

  it('handles toggle maximize button click', async () => {
    render(<TitleBar />);
    const maximizeBtn = screen.getByRole('button', { name: /Развернуть окно/i });
    fireEvent.click(maximizeBtn);
    expect(mockIsMaximized).toHaveBeenCalledTimes(1);
  });

  it('handles close application button click via Tauri invoke', async () => {
    render(<TitleBar />);
    const closeBtn = screen.getByRole('button', { name: /Закрыть приложение/i });
    fireEvent.click(closeBtn);
    expect(invoke).toHaveBeenCalledWith('cmd_quit_application');
  });

  it('opens project search overlay on clicking Поиск по проекту button', () => {
    const openSpy = vi.fn();
    useQuickOpenStore.setState({ open: openSpy });

    render(<TitleBar />);
    const searchBtn = screen.getByRole('button', { name: 'Поиск по проекту (Ctrl+P)' });
    fireEvent.click(searchBtn);

    expect(openSpy).toHaveBeenCalledWith('');
  });

  it('opens Model Hub webGateway tab on clicking Web-поиск агента button', () => {
    const openModelHubSpy = vi.fn().mockResolvedValue(undefined);
    useModelHubStore.setState({ openModelHub: openModelHubSpy });

    render(<TitleBar />);
    const webSearchBtn = screen.getByRole('button', { name: 'Web-поиск агента (Shield)' });
    fireEvent.click(webSearchBtn);

    expect(openModelHubSpy).toHaveBeenCalledWith('webGateway');
  });
});
