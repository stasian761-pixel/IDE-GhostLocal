import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type { AppSystemInfo, ScreenType } from '../core/ipc/types';

interface RawAppInfo {
  osVersion?: string;
  os_version?: string;
  arch?: string;
  memoryRssMb?: number;
  memory_rss_mb?: number;
  uptimeSeconds?: number;
  uptime_seconds?: number;
}

export interface AppState {
  currentScreen: ScreenType;
  isInitialized: boolean;
  appMemoryMb: number;
  uptimeSeconds: number;
  activeProjectId: string | null;
  activeProjectPath: string | null;
  activeProjectName: string | null;
  systemInfo: AppSystemInfo | null;
  setCurrentScreen: (screen: ScreenType) => void;
  setActiveProject: (
    projectId: string | null,
    projectPath?: string | null,
    projectName?: string | null,
  ) => void;
  initApp: () => Promise<void>;
  pollTelemetry: () => Promise<void>;
}

export const useAppStore = create<AppState>((set) => ({
  currentScreen: 'welcome',
  isInitialized: false,
  appMemoryMb: 0,
  uptimeSeconds: 0,
  activeProjectId: null,
  activeProjectPath: null,
  activeProjectName: null,
  systemInfo: null,

  setCurrentScreen: (screen: ScreenType) => {
    set({ currentScreen: screen });
  },

  setActiveProject: (
    projectId: string | null,
    projectPath?: string | null,
    projectName?: string | null,
  ) => {
    set({
      activeProjectId: projectId,
      activeProjectPath: projectPath ?? null,
      activeProjectName: projectName ?? null,
      currentScreen: projectId ? 'workspace' : 'welcome',
    });
  },

  initApp: async () => {
    try {
      const raw = await invoke<RawAppInfo>('cmd_get_app_info');
      const memoryRssMb = raw.memoryRssMb ?? raw.memory_rss_mb ?? 0;
      const uptimeSeconds = raw.uptimeSeconds ?? raw.uptime_seconds ?? 0;
      const osVersion = raw.osVersion ?? raw.os_version ?? 'Windows 10/11 x64';
      const arch = raw.arch ?? 'x86_64';

      set({
        isInitialized: true,
        appMemoryMb: memoryRssMb,
        uptimeSeconds,
        systemInfo: {
          osVersion,
          arch,
          memoryRssMb,
          uptimeSeconds,
        },
      });
    } catch {
      // In web/preview or before IPC binds, keep app interactive
      set({
        isInitialized: true,
      });
    }
  },

  pollTelemetry: async () => {
    try {
      const raw = await invoke<RawAppInfo>('cmd_get_app_info');
      const memoryRssMb = raw.memoryRssMb ?? raw.memory_rss_mb ?? 0;
      const uptimeSeconds = raw.uptimeSeconds ?? raw.uptime_seconds ?? 0;
      set((state) => ({
        appMemoryMb: memoryRssMb,
        uptimeSeconds,
        systemInfo: state.systemInfo
          ? {
              ...state.systemInfo,
              memoryRssMb,
              uptimeSeconds,
            }
          : null,
      }));
    } catch {
      // Silently ignore telemetry poll failures in disconnected environments
    }
  },
}));
