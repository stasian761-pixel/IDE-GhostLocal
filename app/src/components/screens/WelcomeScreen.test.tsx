import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AirGappedStatusDto, HardwareStatusDto, RecentProjectDto } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import { useProjectWizardStore } from '../../stores/projectWizardStore';
import { useWelcomeStore } from '../../stores/welcomeStore';
import { WelcomeScreen } from './WelcomeScreen';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockProjects: RecentProjectDto[] = [
  {
    id: 'proj-1',
    name: 'BakeCost Pro (Mobile App)',
    path: 'K:\\Projects\\BakeCost-Pro',
    gitBranch: 'main',
    isPinned: true,
    lastOpenedAt: '2026-11-21T12:00:00Z',
    existsOnDisk: true,
  },
  {
    id: 'proj-2',
    name: 'LocalGhost Core (IDE Backend)',
    path: 'K:\\New project IDE',
    gitBranch: 'dev',
    isPinned: false,
    lastOpenedAt: '2026-11-20T10:00:00Z',
    existsOnDisk: true,
  },
  {
    id: 'proj-missing',
    name: 'Old Archival Project',
    path: 'D:\\Removed\\Folder',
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

describe('WelcomeScreen Component (TASK-011 / SCR-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      currentScreen: 'welcome',
      activeProjectId: null,
    });
    useWelcomeStore.setState({
      recentProjects: mockProjects,
      searchQuery: '',
      hardwareStatus: mockHardware,
      airGappedStatus: mockShield,
      isLoading: false,
      error: null,
      loadInitialData: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('renders WelcomeScreen banner, hardware cards and Air-Gapped widget', () => {
    render(<WelcomeScreen />);

    expect(screen.getByText('LocalGhost IDE')).toBeInTheDocument();
    expect(screen.getByText(/Автономная среда разработки/i)).toBeInTheDocument();
    expect(screen.getByText('Air-Gapped Shield')).toBeInTheDocument();
    expect(screen.getByText(/STRICT_OFFLINE/i)).toBeInTheDocument();
    expect(screen.getByText(/AMD RX 580 \+ Vulkan 1\.3/i)).toBeInTheDocument();
    expect(screen.getByText('BakeCost Pro (Mobile App)')).toBeInTheDocument();
    expect(screen.getByText('LocalGhost Core (IDE Backend)')).toBeInTheDocument();
  });

  it('displays warning badge for missing projects on disk', () => {
    render(<WelcomeScreen />);

    expect(screen.getByText('Old Archival Project')).toBeInTheDocument();
    expect(screen.getByText('Путь не найден')).toBeInTheDocument();
  });

  it('filters projects by search input', () => {
    render(<WelcomeScreen />);

    const searchInput = screen.getByRole('textbox', {
      name: /фильтр недавних проектов/i,
    });
    act(() => {
      fireEvent.change(searchInput, { target: { value: 'BakeCost' } });
    });

    expect(screen.getByText('BakeCost Pro (Mobile App)')).toBeInTheDocument();
    expect(screen.queryByText('LocalGhost Core (IDE Backend)')).not.toBeInTheDocument();
  });

  it('toggles pin status on pin button click', async () => {
    const togglePinSpy = vi.fn().mockResolvedValue(undefined);
    useWelcomeStore.setState({ togglePin: togglePinSpy });

    render(<WelcomeScreen />);

    const unpinButton = screen.getByRole('button', {
      name: /открепить проект BakeCost Pro/i,
    });
    await act(async () => {
      fireEvent.click(unpinButton);
    });

    expect(togglePinSpy).toHaveBeenCalledWith('proj-1', false);
  });

  it('removes project on trash button click', async () => {
    const removeSpy = vi.fn().mockResolvedValue(undefined);
    useWelcomeStore.setState({ removeRecent: removeSpy });

    render(<WelcomeScreen />);

    const removeButton = screen.getByRole('button', {
      name: /удалить проект LocalGhost Core .* из недавних/i,
    });
    await act(async () => {
      fireEvent.click(removeButton);
    });

    expect(removeSpy).toHaveBeenCalledWith('proj-2');
  });

  it('triggers folder dialog on open folder click', async () => {
    const openFolderSpy = vi.fn().mockResolvedValue({
      id: 'proj-opened',
      name: 'Opened Folder',
      path: 'C:\\Users\\Dev\\Folder',
      isPinned: false,
      lastOpenedAt: '2026-11-21T14:00:00Z',
      existsOnDisk: true,
    });
    useWelcomeStore.setState({ openFolderDialog: openFolderSpy });

    render(<WelcomeScreen />);

    const openButton = screen.getByRole('button', {
      name: /открыть папку с диска/i,
    });
    await act(async () => {
      fireEvent.click(openButton);
    });

    expect(openFolderSpy).toHaveBeenCalled();
    expect(useAppStore.getState().activeProjectId).toBe('proj-opened');
    expect(useAppStore.getState().currentScreen).toBe('workspace');
  });

  it('opens Project Wizard modal on new project button click and switches to hardware wizard on settings click', () => {
    useProjectWizardStore.getState().reset();
    render(<WelcomeScreen />);

    const newProjectButton = screen.getByRole('button', {
      name: /новый проект \(ctrl\+shift\+n\)/i,
    });
    act(() => {
      fireEvent.click(newProjectButton);
    });
    expect(useProjectWizardStore.getState().isOpen).toBe(true);

    const hardwareWizardButton = screen.getByRole('button', {
      name: /настройки среды и оборудования/i,
    });
    act(() => {
      fireEvent.click(hardwareWizardButton);
    });

    expect(useAppStore.getState().currentScreen).toBe('wizard');
  });

  it('displays dynamic active model name in footer with fallback when no model is loaded', () => {
    const { rerender } = render(<WelcomeScreen />);
    expect(screen.getByText('Модель: Не загружена')).toBeInTheDocument();

    act(() => {
      useWelcomeStore.setState({
        hardwareStatus: {
          ...mockHardware,
          activeModelName: 'Qwen 2.5 Coder 14B',
        },
      });
    });
    rerender(<WelcomeScreen />);

    expect(screen.getByText('Модель: Qwen 2.5 Coder 14B')).toBeInTheDocument();
  });

  it('renders RecentProjectsList inside responsive framed scroll container without clipping and avoids double border on empty state', () => {
    const { rerender } = render(<WelcomeScreen />);

    const scrollContainer = screen.getByTestId('recent-projects-scroll-container');
    expect(scrollContainer.className).toContain('max-h-[min(520px,52vh)]');
    expect(scrollContainer.className).not.toContain('max-h-[380px]');
    expect(scrollContainer.className).toContain('border');

    act(() => {
      useWelcomeStore.setState({ recentProjects: [] });
    });
    rerender(<WelcomeScreen />);

    expect(screen.queryByTestId('recent-projects-scroll-container')).not.toBeInTheDocument();
    expect(screen.getByText('Список недавних проектов пуст')).toBeInTheDocument();
  });
});
