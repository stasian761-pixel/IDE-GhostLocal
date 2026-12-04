import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGitStore } from '../../stores/gitStore';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useTerminalStore } from '../../stores/terminalStore';
import { WorkspaceStatusBar } from './WorkspaceStatusBar';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

describe('WorkspaceStatusBar (TASK-019 / FEAT-SCR02-010)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTelemetryStore.setState({
      vramUsedMb: 5420,
      vramTotalMb: 8192,
      vramWarningThresholdMb: 7000,
      isVramWarning: false,
      isVramCritical: false,
      ramUsedMb: 3200,
      ramTotalMb: 16384,
      tokensPerSecEma: 31.8,
      isGenerating: true,
      shieldOk: true,
      gitBranch: 'feature/telemetry',
      gitDirtyCount: 2,
      cursorLine: 12,
      cursorColumn: 5,
      activeLanguage: 'TypeScript',
      isLearnModalOpen: false,
      activeLearnCheckpointId: null,
      isLoadingTelemetry: false,
    });
    useTerminalStore.setState({
      isOpen: false,
    });
    useGitStore.setState({
      isRepo: true,
      currentBranch: 'feature/telemetry',
      dirtyCount: 2,
    });
  });

  it('renders status bar widgets with telemetry and cursor info', () => {
    render(<WorkspaceStatusBar />);

    expect(screen.getByText('feature/telemetry')).toBeInTheDocument();
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByText('100% Local (0 B/s)')).toBeInTheDocument();
    expect(screen.getByText('Стр 12, Кол 5')).toBeInTheDocument();
    expect(screen.getByText('TypeScript')).toBeInTheDocument();
    expect(screen.getByText('VRAM: 5.3 / 8.0 ГБ')).toBeInTheDocument();
    expect(screen.getByText('⚡ 31.8 т/с')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Переключить панель терминала/i }),
    ).toBeInTheDocument();
  });

  it('triggers onOpenAutoTuner when clicking VRAM widget', () => {
    const handleOpenAutoTuner = vi.fn();
    render(<WorkspaceStatusBar onOpenAutoTuner={handleOpenAutoTuner} />);

    const vramButton = screen.getByRole('button', {
      name: /Использование видеопамяти/i,
    });
    fireEvent.click(vramButton);

    expect(handleOpenAutoTuner).toHaveBeenCalledTimes(1);
  });

  it('triggers onGitClick when clicking Git widget', () => {
    const handleGitClick = vi.fn();
    render(<WorkspaceStatusBar onGitClick={handleGitClick} />);

    const gitButton = screen.getByRole('button', {
      name: /Git ветка: feature\/telemetry/i,
    });
    fireEvent.click(gitButton);

    expect(handleGitClick).toHaveBeenCalledTimes(1);
  });

  it('toggles terminal when clicking terminal button', () => {
    render(<WorkspaceStatusBar />);

    const termBtn = screen.getByRole('button', {
      name: /Переключить панель терминала/i,
    });
    fireEvent.click(termBtn);

    expect(useTerminalStore.getState().isOpen).toBe(true);
  });

  it('displays amber styling when VRAM reaches warning threshold', () => {
    useTelemetryStore.setState({
      vramUsedMb: 7200,
      isVramWarning: true,
      isVramCritical: false,
    });

    render(<WorkspaceStatusBar />);
    const vramButton = screen.getByRole('button', {
      name: /Использование видеопамяти: 7.0 из 8.0 ГБ/i,
    });
    expect(vramButton.className).toContain('text-amber-400');
  });

  it('displays pulse red styling when VRAM reaches critical limit', () => {
    useTelemetryStore.setState({
      vramUsedMb: 7800,
      isVramWarning: true,
      isVramCritical: true,
    });

    render(<WorkspaceStatusBar />);
    const vramButton = screen.getByRole('button', {
      name: /Использование видеопамяти: 7.6 из 8.0 ГБ/i,
    });
    expect(vramButton.className).toContain('text-rose-400');
    expect(vramButton.className).toContain('animate-pulse');
  });
});
