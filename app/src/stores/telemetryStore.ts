import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  CreateRuleFromErrorPayload,
  ExportGitCommitPayload,
  LearnedRuleDto,
  LiveTelemetryDto,
} from '../core/ipc/types';

export interface TelemetryState {
  vramUsedMb: number;
  vramTotalMb: number;
  vramWarningThresholdMb: number;
  isVramWarning: boolean;
  isVramCritical: boolean;
  ramUsedMb: number;
  ramTotalMb: number;
  tokensPerSecEma: number;
  isGenerating: boolean;
  shieldOk: boolean;
  gitBranch: string | null;
  gitDirtyCount: number;
  cursorLine: number;
  cursorColumn: number;
  activeLanguage: string;
  isLearnModalOpen: boolean;
  activeLearnCheckpointId: string | null;
  isLoadingTelemetry: boolean;
  learnedRules: LearnedRuleDto[];
  isRulesViewerOpen: boolean;

  setCursorPosition: (line: number, column: number) => void;
  setActiveLanguage: (lang: string) => void;
  updateFromTelemetry: (dto: LiveTelemetryDto) => void;
  fetchTelemetry: () => Promise<void>;
  openLearnModal: (checkpointId?: string) => void;
  closeLearnModal: () => void;
  openRulesViewer: () => void;
  closeRulesViewer: () => void;
  fetchLearnedRules: () => Promise<void>;
  deleteLearnedRule: (ruleId: string) => Promise<void>;
  saveErrorRule: (payload: CreateRuleFromErrorPayload) => Promise<string>;
  exportGitCommit: (payload: ExportGitCommitPayload) => Promise<string>;
  generateUnifiedPatch: (checkpointId: string) => Promise<string>;
}

export const useTelemetryStore = create<TelemetryState>((set, get) => ({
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
  learnedRules: [],
  isRulesViewerOpen: false,

  setCursorPosition: (line: number, column: number) =>
    set({
      cursorLine: Math.max(1, line),
      cursorColumn: Math.max(1, column),
    }),

  setActiveLanguage: (lang: string) =>
    set({
      activeLanguage: lang.trim() || 'PlainText',
    }),

  updateFromTelemetry: (dto: LiveTelemetryDto) =>
    set({
      vramUsedMb: dto.vramUsedMb,
      vramTotalMb: dto.vramTotalMb,
      vramWarningThresholdMb: dto.vramWarningThresholdMb,
      isVramWarning: dto.isVramWarning,
      isVramCritical: dto.isVramCritical,
      ramUsedMb: dto.ramUsedMb,
      ramTotalMb: dto.ramTotalMb,
      tokensPerSecEma: dto.tokensPerSecondEma,
      isGenerating: dto.isGenerating,
      shieldOk: dto.airGappedShieldOk,
      gitBranch: dto.gitBranch,
      gitDirtyCount: dto.gitDirtyCount,
    }),

  fetchTelemetry: async () => {
    try {
      set({ isLoadingTelemetry: true });
      const dto = await invoke<LiveTelemetryDto>('cmd_telemetry_get_current');
      set({
        vramUsedMb: dto.vramUsedMb,
        vramTotalMb: dto.vramTotalMb,
        vramWarningThresholdMb: dto.vramWarningThresholdMb,
        isVramWarning: dto.isVramWarning,
        isVramCritical: dto.isVramCritical,
        ramUsedMb: dto.ramUsedMb,
        ramTotalMb: dto.ramTotalMb,
        tokensPerSecEma: dto.tokensPerSecondEma,
        isGenerating: dto.isGenerating,
        shieldOk: dto.airGappedShieldOk,
        gitBranch: dto.gitBranch,
        gitDirtyCount: dto.gitDirtyCount,
        isLoadingTelemetry: false,
      });
    } catch {
      set({ isLoadingTelemetry: false });
    }
  },

  openLearnModal: (checkpointId?: string) =>
    set({
      isLearnModalOpen: true,
      activeLearnCheckpointId: checkpointId ?? null,
    }),

  closeLearnModal: () =>
    set({
      isLearnModalOpen: false,
      activeLearnCheckpointId: null,
    }),

  openRulesViewer: () => {
    set({ isRulesViewerOpen: true });
    get().fetchLearnedRules();
  },

  closeRulesViewer: () => set({ isRulesViewerOpen: false }),

  fetchLearnedRules: async () => {
    try {
      const list = await invoke<LearnedRuleDto[]>('cmd_bridge_get_learned_rules');
      set({ learnedRules: Array.isArray(list) ? list : [] });
    } catch (err) {
      console.warn('Failed to fetch learned rules:', err);
    }
  },

  deleteLearnedRule: async (ruleId: string) => {
    try {
      await invoke('cmd_bridge_delete_learned_rule', { ruleId });
      set((state) => ({
        learnedRules: state.learnedRules.filter((r) => r.id !== ruleId),
      }));
    } catch (err) {
      console.warn('Failed to delete rule:', err);
    }
  },

  saveErrorRule: async (payload: CreateRuleFromErrorPayload) => {
    const ruleId = await invoke<string>('cmd_bridge_save_error_rule', {
      payload,
    });
    return ruleId;
  },

  exportGitCommit: async (payload: ExportGitCommitPayload) => {
    return await invoke<string>('cmd_bridge_export_to_git_commit', { payload });
  },

  generateUnifiedPatch: async (checkpointId: string) => {
    return await invoke<string>('cmd_bridge_generate_unified_patch', {
      checkpointId,
    });
  },
}));

// Selectors
export const selectVramInfo = (state: TelemetryState) => ({
  used: state.vramUsedMb,
  total: state.vramTotalMb,
  isWarning: state.isVramWarning,
  isCritical: state.isVramCritical,
});

export const selectGitInfo = (state: TelemetryState) => ({
  branch: state.gitBranch,
  dirtyCount: state.gitDirtyCount,
});

export const selectCursorInfo = (state: TelemetryState) => ({
  line: state.cursorLine,
  column: state.cursorColumn,
  language: state.activeLanguage,
});

export const selectIsLearnModalOpen = (state: TelemetryState) => state.isLearnModalOpen;
