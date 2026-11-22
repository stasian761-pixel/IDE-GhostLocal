import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveTelemetryDto } from '../core/ipc/types';
import {
  selectCursorInfo,
  selectGitInfo,
  selectVramInfo,
  useTelemetryStore,
} from './telemetryStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('useTelemetryStore (TASK-019)', () => {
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
      tokensPerSecEma: 0.0,
      isGenerating: false,
      shieldOk: true,
      gitBranch: 'main',
      gitDirtyCount: 0,
      cursorLine: 1,
      cursorColumn: 1,
      activeLanguage: 'TypeScript',
      isLearnModalOpen: false,
      activeLearnCheckpointId: null,
      isLoadingTelemetry: false,
    });
  });

  it('updates cursor position correctly with boundary safeguards', () => {
    const { setCursorPosition } = useTelemetryStore.getState();
    setCursorPosition(42, 18);

    expect(useTelemetryStore.getState().cursorLine).toBe(42);
    expect(useTelemetryStore.getState().cursorColumn).toBe(18);

    // Safeguard check: negative or zero must be clamped to 1
    setCursorPosition(0, -5);
    expect(useTelemetryStore.getState().cursorLine).toBe(1);
    expect(useTelemetryStore.getState().cursorColumn).toBe(1);
  });

  it('updates active language correctly', () => {
    const { setActiveLanguage } = useTelemetryStore.getState();
    setActiveLanguage('Rust');
    expect(useTelemetryStore.getState().activeLanguage).toBe('Rust');

    // Empty fallback
    setActiveLanguage('   ');
    expect(useTelemetryStore.getState().activeLanguage).toBe('PlainText');
  });

  it('updates telemetry state from live dto', () => {
    const { updateFromTelemetry } = useTelemetryStore.getState();

    const sampleDto: LiveTelemetryDto = {
      vramUsedMb: 7250,
      vramTotalMb: 8192,
      vramWarningThresholdMb: 7000,
      isVramWarning: true,
      isVramCritical: false,
      ramUsedMb: 4100,
      ramTotalMb: 16384,
      tokensPerSecondEma: 31.8,
      isGenerating: true,
      airGappedShieldOk: true,
      gitBranch: 'feature/telemetry',
      gitDirtyCount: 3,
    };

    updateFromTelemetry(sampleDto);

    const state = useTelemetryStore.getState();
    expect(state.vramUsedMb).toBe(7250);
    expect(state.isVramWarning).toBe(true);
    expect(state.isVramCritical).toBe(false);
    expect(state.tokensPerSecEma).toBe(31.8);
    expect(state.isGenerating).toBe(true);
    expect(state.gitBranch).toBe('feature/telemetry');
    expect(state.gitDirtyCount).toBe(3);
  });

  it('fetches live telemetry via cmd_telemetry_get_current IPC', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const mockDto: LiveTelemetryDto = {
      vramUsedMb: 5800,
      vramTotalMb: 8192,
      vramWarningThresholdMb: 7000,
      isVramWarning: false,
      isVramCritical: false,
      ramUsedMb: 3500,
      ramTotalMb: 16384,
      tokensPerSecondEma: 28.5,
      isGenerating: false,
      airGappedShieldOk: true,
      gitBranch: 'dev',
      gitDirtyCount: 1,
    };
    vi.mocked(invoke).mockResolvedValueOnce(mockDto);

    await useTelemetryStore.getState().fetchTelemetry();

    expect(invoke).toHaveBeenCalledWith('cmd_telemetry_get_current');
    expect(useTelemetryStore.getState().vramUsedMb).toBe(5800);
    expect(useTelemetryStore.getState().gitBranch).toBe('dev');
    expect(useTelemetryStore.getState().isLoadingTelemetry).toBe(false);
  });

  it('handles error in fetchTelemetry gracefully', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockRejectedValueOnce(new Error('IPC failure'));

    await useTelemetryStore.getState().fetchTelemetry();
    expect(useTelemetryStore.getState().isLoadingTelemetry).toBe(false);
  });

  it('controls learn modal lifecycle and saves error rule', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockResolvedValueOnce('rule-uuid-999');

    const { openLearnModal, closeLearnModal, saveErrorRule } = useTelemetryStore.getState();

    openLearnModal('chk-456');
    expect(useTelemetryStore.getState().isLearnModalOpen).toBe(true);
    expect(useTelemetryStore.getState().activeLearnCheckpointId).toBe('chk-456');

    closeLearnModal();
    expect(useTelemetryStore.getState().isLearnModalOpen).toBe(false);
    expect(useTelemetryStore.getState().activeLearnCheckpointId).toBe(null);

    // Reopen and save rule
    openLearnModal('chk-789');
    const ruleId = await saveErrorRule({
      checkpointId: 'chk-789',
      ruleTitle: 'Запрет any',
      ruleCategory: 'antipattern-rollback',
      instruction: 'Всегда типизировать строго',
    });

    expect(ruleId).toBe('rule-uuid-999');
    expect(invoke).toHaveBeenCalledWith('cmd_bridge_save_error_rule', {
      payload: {
        checkpointId: 'chk-789',
        ruleTitle: 'Запрет any',
        ruleCategory: 'antipattern-rollback',
        instruction: 'Всегда типизировать строго',
      },
    });
    // Modal remains open until PostRollbackLearnModal handles success animation and calls closeLearnModal
    expect(useTelemetryStore.getState().isLearnModalOpen).toBe(true);
    closeLearnModal();
    expect(useTelemetryStore.getState().isLearnModalOpen).toBe(false);
  });

  it('calls exportGitCommit and generateUnifiedPatch via IPC', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke)
      .mockResolvedValueOnce('commit-sha-abc')
      .mockResolvedValueOnce('--- a/file\n+++ b/file');

    const sha = await useTelemetryStore.getState().exportGitCommit({
      checkpointId: 'chk-1',
      commitMessage: 'feat: ready',
      authorName: 'Dev',
      authorEmail: 'dev@test.com',
    });
    expect(sha).toBe('commit-sha-abc');

    const patch = await useTelemetryStore.getState().generateUnifiedPatch('chk-1');
    expect(patch).toContain('--- a/file');
  });

  it('provides memoized selectors for status bar widgets', () => {
    const state = useTelemetryStore.getState();
    const vramInfo = selectVramInfo(state);
    expect(vramInfo).toEqual({
      used: 5420,
      total: 8192,
      isWarning: false,
      isCritical: false,
    });

    const gitInfo = selectGitInfo(state);
    expect(gitInfo).toEqual({
      branch: 'main',
      dirtyCount: 0,
    });

    const cursorInfo = selectCursorInfo(state);
    expect(cursorInfo).toEqual({
      line: 1,
      column: 1,
      language: 'TypeScript',
    });
  });
});
