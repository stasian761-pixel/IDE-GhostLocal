import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from './appStore';

// Mock Tauri invoke
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';

describe('useAppStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      currentScreen: 'welcome',
      isInitialized: false,
      appMemoryMb: 0,
      uptimeSeconds: 0,
      activeProjectId: null,
      systemInfo: null,
    });
  });

  it('should initialize with default state', () => {
    const state = useAppStore.getState();
    expect(state.currentScreen).toBe('welcome');
    expect(state.isInitialized).toBe(false);
    expect(state.appMemoryMb).toBe(0);
    expect(state.uptimeSeconds).toBe(0);
    expect(state.activeProjectId).toBeNull();
    expect(state.systemInfo).toBeNull();
  });

  it('should switch screens correctly via setCurrentScreen', () => {
    useAppStore.getState().setCurrentScreen('workspace');
    expect(useAppStore.getState().currentScreen).toBe('workspace');

    useAppStore.getState().setCurrentScreen('wizard');
    expect(useAppStore.getState().currentScreen).toBe('wizard');

    useAppStore.getState().setCurrentScreen('welcome');
    expect(useAppStore.getState().currentScreen).toBe('welcome');
  });

  it('should update activeProjectId and change screen accordingly', () => {
    useAppStore.getState().setActiveProject('project-alpha');
    expect(useAppStore.getState().activeProjectId).toBe('project-alpha');
    expect(useAppStore.getState().currentScreen).toBe('workspace');

    useAppStore.getState().setActiveProject(null);
    expect(useAppStore.getState().activeProjectId).toBeNull();
    expect(useAppStore.getState().currentScreen).toBe('welcome');
  });

  it('should initialize app and load system telemetry when invoke succeeds', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      memoryRssMb: 42.5,
      uptimeSeconds: 120,
      osVersion: 'Windows 11 Pro',
      arch: 'x86_64',
    });

    await useAppStore.getState().initApp();

    const state = useAppStore.getState();
    expect(state.isInitialized).toBe(true);
    expect(state.appMemoryMb).toBe(42.5);
    expect(state.uptimeSeconds).toBe(120);
    expect(state.systemInfo).toEqual({
      osVersion: 'Windows 11 Pro',
      arch: 'x86_64',
      memoryRssMb: 42.5,
      uptimeSeconds: 120,
    });
    expect(invoke).toHaveBeenCalledWith('cmd_get_app_info');
  });

  it('should support snake_case properties from host response', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      memory_rss_mb: 58.2,
      uptime_seconds: 300,
      os_version: 'Windows 10',
      arch: 'x86_64',
    });

    await useAppStore.getState().initApp();

    const state = useAppStore.getState();
    expect(state.isInitialized).toBe(true);
    expect(state.appMemoryMb).toBe(58.2);
    expect(state.uptimeSeconds).toBe(300);
  });

  it('should gracefully handle invoke failure in initApp', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('IPC unavailable'));

    await useAppStore.getState().initApp();

    const state = useAppStore.getState();
    expect(state.isInitialized).toBe(true);
    expect(state.appMemoryMb).toBe(0);
  });

  it('should update telemetry metrics via pollTelemetry', async () => {
    useAppStore.setState({
      systemInfo: {
        osVersion: 'Windows 11',
        arch: 'x86_64',
        memoryRssMb: 40.0,
        uptimeSeconds: 10,
      },
    });

    vi.mocked(invoke).mockResolvedValueOnce({
      memoryRssMb: 48.9,
      uptimeSeconds: 45,
    });

    await useAppStore.getState().pollTelemetry();

    const state = useAppStore.getState();
    expect(state.appMemoryMb).toBe(48.9);
    expect(state.uptimeSeconds).toBe(45);
    expect(state.systemInfo?.memoryRssMb).toBe(48.9);
    expect(state.systemInfo?.uptimeSeconds).toBe(45);
  });
});
