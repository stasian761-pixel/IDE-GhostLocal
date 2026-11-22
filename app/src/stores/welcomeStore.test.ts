import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AirGappedStatusDto, HardwareStatusDto, RecentProjectDto } from '../core/ipc/types';
import { selectFilteredProjects, useWelcomeStore } from './welcomeStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockProjects: RecentProjectDto[] = [
  {
    id: 'proj-1',
    name: 'BakeCost Pro',
    path: 'K:\\Projects\\BakeCost-Pro',
    gitBranch: 'main',
    isPinned: false,
    lastOpenedAt: '2026-11-20T10:00:00Z',
    existsOnDisk: true,
  },
  {
    id: 'proj-2',
    name: 'LocalGhost Core',
    path: 'K:\\New project IDE',
    gitBranch: 'dev',
    isPinned: true,
    lastOpenedAt: '2026-11-21T12:00:00Z',
    existsOnDisk: true,
  },
  {
    id: 'proj-3',
    name: 'ML Benchmark',
    path: 'D:\\AI\\llama-bench',
    gitBranch: null,
    isPinned: false,
    lastOpenedAt: '2026-11-19T08:00:00Z',
    existsOnDisk: false,
  },
];

const mockHardware: HardwareStatusDto = {
  gpuName: 'AMD Radeon RX 580 Series',
  gpuVramFreeMb: 2600,
  gpuVramTotalMb: 8192,
  systemRamFreeMb: 19200,
  systemRamTotalMb: 24576,
  vulkanReady: true,
  sidecarStatus: 'ready',
};

const mockShield: AirGappedStatusDto = {
  isAirGapped: true,
  outboundBytesTotal: 0,
  activeExternalSockets: 0,
  policy: 'STRICT_OFFLINE',
};

describe('welcomeStore (TASK-011 / FEAT-SCR01-001)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWelcomeStore.setState({
      recentProjects: [],
      searchQuery: '',
      hardwareStatus: null,
      airGappedStatus: null,
      isLoading: false,
      error: null,
    });
  });

  it('initializes with default empty state', () => {
    const state = useWelcomeStore.getState();
    expect(state.recentProjects).toEqual([]);
    expect(state.searchQuery).toBe('');
    expect(state.hardwareStatus).toBeNull();
    expect(state.airGappedStatus).toBeNull();
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  it('loadInitialData fetches projects, hardware and shield successfully', async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) => {
      if (cmd === 'cmd_welcome_get_recent_projects') {
        return Promise.resolve(mockProjects);
      }
      if (cmd === 'cmd_welcome_get_hardware_status') {
        return Promise.resolve(mockHardware);
      }
      if (cmd === 'cmd_welcome_get_air_gapped_status') {
        return Promise.resolve(mockShield);
      }
      return Promise.reject(new Error(`Unhandled command: ${cmd}`));
    });

    await useWelcomeStore.getState().loadInitialData();

    const state = useWelcomeStore.getState();
    expect(state.isLoading).toBe(false);
    expect(state.recentProjects).toHaveLength(3);
    expect(state.hardwareStatus).toEqual(mockHardware);
    expect(state.airGappedStatus).toEqual(mockShield);
    expect(state.error).toBeNull();
  });

  it('loadInitialData handles IPC error gracefully', async () => {
    vi.mocked(invoke).mockRejectedValue(new Error('IPC Bridge disconnected'));

    await useWelcomeStore.getState().loadInitialData();

    const state = useWelcomeStore.getState();
    expect(state.isLoading).toBe(false);
    expect(state.error).toContain('IPC Bridge disconnected');
  });

  it('selectFilteredProjects filters and sorts projects with pinned on top', () => {
    useWelcomeStore.setState({
      recentProjects: mockProjects,
      searchQuery: '',
    });

    let filtered = selectFilteredProjects(useWelcomeStore.getState());
    // Pinned project proj-2 should be first
    expect(filtered[0].id).toBe('proj-2');
    expect(filtered[1].id).toBe('proj-1');
    expect(filtered[2].id).toBe('proj-3');

    // Filter by name (case-insensitive)
    useWelcomeStore.setState({ searchQuery: 'bake' });
    filtered = selectFilteredProjects(useWelcomeStore.getState());
    expect(filtered).toHaveLength(1);
    expect(filtered[0].name).toBe('BakeCost Pro');

    // Filter by path
    useWelcomeStore.setState({ searchQuery: 'llama-bench' });
    filtered = selectFilteredProjects(useWelcomeStore.getState());
    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe('proj-3');

    // Empty search query with whitespace
    useWelcomeStore.setState({ searchQuery: '   ' });
    filtered = selectFilteredProjects(useWelcomeStore.getState());
    expect(filtered).toHaveLength(3);
  });

  it('togglePin optimistically toggles pin status and handles error rollback', async () => {
    useWelcomeStore.setState({ recentProjects: mockProjects });

    vi.mocked(invoke).mockResolvedValue(true);
    await useWelcomeStore.getState().togglePin('proj-1', true);

    expect(useWelcomeStore.getState().recentProjects.find((p) => p.id === 'proj-1')?.isPinned).toBe(
      true,
    );
    expect(invoke).toHaveBeenCalledWith('cmd_welcome_toggle_pin', {
      projectId: 'proj-1',
      isPinned: true,
    });

    // Test rollback on error
    vi.mocked(invoke).mockRejectedValue(new Error('SQLite Lock Error'));
    await useWelcomeStore.getState().togglePin('proj-1', false);

    expect(useWelcomeStore.getState().recentProjects.find((p) => p.id === 'proj-1')?.isPinned).toBe(
      true,
    );
    expect(useWelcomeStore.getState().error).toContain('SQLite Lock Error');
  });

  it('removeRecent optimistically removes project and rolls back on failure', async () => {
    useWelcomeStore.setState({ recentProjects: mockProjects });

    vi.mocked(invoke).mockResolvedValue(true);
    await useWelcomeStore.getState().removeRecent('proj-3');

    expect(
      useWelcomeStore.getState().recentProjects.find((p) => p.id === 'proj-3'),
    ).toBeUndefined();
    expect(invoke).toHaveBeenCalledWith('cmd_welcome_remove_recent', {
      projectId: 'proj-3',
    });

    // Test rollback on error
    vi.mocked(invoke).mockRejectedValue(new Error('Database Read-Only'));
    await useWelcomeStore.getState().removeRecent('proj-1');

    expect(useWelcomeStore.getState().recentProjects.find((p) => p.id === 'proj-1')).toBeDefined();
    expect(useWelcomeStore.getState().error).toContain('Database Read-Only');
  });

  it('openFolderDialog adds opened project to store or handles cancellation', async () => {
    const newProject: RecentProjectDto = {
      id: 'proj-new',
      name: 'New App',
      path: 'C:\\Users\\Dev\\New-App',
      gitBranch: 'main',
      isPinned: false,
      lastOpenedAt: '2026-11-21T13:00:00Z',
      existsOnDisk: true,
    };

    vi.mocked(invoke).mockResolvedValue(newProject);
    const result = await useWelcomeStore.getState().openFolderDialog();

    expect(result).toEqual(newProject);
    expect(useWelcomeStore.getState().recentProjects[0]).toEqual(newProject);

    // When user cancels dialog (returns null)
    vi.mocked(invoke).mockResolvedValue(null);
    const cancelResult = await useWelcomeStore.getState().openFolderDialog();
    expect(cancelResult).toBeNull();
  });

  it('selectProject updates project and handles validation error', async () => {
    const selected: RecentProjectDto = {
      ...mockProjects[0],
      lastOpenedAt: '2026-11-21T14:00:00Z',
    };

    vi.mocked(invoke).mockResolvedValue(selected);
    const res = await useWelcomeStore.getState().selectProject(mockProjects[0].path);
    expect(res).toEqual(selected);

    // On non-existent path error
    vi.mocked(invoke).mockRejectedValue(new Error('Path not found on disk'));
    const errRes = await useWelcomeStore.getState().selectProject('Z:\\NonExistent');
    expect(errRes).toBeNull();
    expect(useWelcomeStore.getState().error).toContain('Path not found on disk');
  });
});
