import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type { AirGappedStatusDto, HardwareStatusDto, RecentProjectDto } from '../core/ipc/types';

export interface WelcomeState {
  recentProjects: RecentProjectDto[];
  searchQuery: string;
  hardwareStatus: HardwareStatusDto | null;
  airGappedStatus: AirGappedStatusDto | null;
  isLoading: boolean;
  error: string | null;

  loadInitialData: () => Promise<void>;
  refreshHardwareStatus: () => Promise<void>;
  setSearchQuery: (query: string) => void;
  togglePin: (id: string, isPinned: boolean) => Promise<void>;
  removeRecent: (id: string) => Promise<void>;
  openFolderDialog: () => Promise<RecentProjectDto | null>;
  selectProject: (path: string) => Promise<RecentProjectDto | null>;
  resetError: () => void;
}

export const selectFilteredProjects = (state: WelcomeState): RecentProjectDto[] => {
  const projects = Array.isArray(state?.recentProjects) ? state.recentProjects : [];
  const query = state?.searchQuery ? state.searchQuery.trim().toLowerCase() : '';
  const list =
    query.length === 0
      ? [...projects]
      : projects.filter(
          (p) =>
            (p.name?.toLowerCase() || '').includes(query) ||
            (p.path?.toLowerCase() || '').includes(query),
        );

  return list.sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }
    const timeA = new Date(a.lastOpenedAt).getTime();
    const timeB = new Date(b.lastOpenedAt).getTime();
    return timeB - timeA;
  });
};

export const useWelcomeStore = create<WelcomeState>((set, get) => ({
  recentProjects: [],
  searchQuery: '',
  hardwareStatus: null,
  airGappedStatus: null,
  isLoading: false,
  error: null,

  loadInitialData: async () => {
    set({ isLoading: true, error: null });
    try {
      const [projects, hardware, shield] = await Promise.all([
        invoke<RecentProjectDto[]>('cmd_welcome_get_recent_projects'),
        invoke<HardwareStatusDto>('cmd_welcome_get_hardware_status'),
        invoke<AirGappedStatusDto>('cmd_welcome_get_air_gapped_status'),
      ]);

      set({
        recentProjects: Array.isArray(projects) ? projects : [],
        hardwareStatus: hardware ?? null,
        airGappedStatus: shield ?? null,
        isLoading: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({
        isLoading: false,
        error: `Ошибка загрузки данных экрана приветствия: ${message}`,
      });
    }
  },

  refreshHardwareStatus: async () => {
    try {
      const hardware = await invoke<HardwareStatusDto>('cmd_welcome_get_hardware_status');
      if (hardware) {
        set({ hardwareStatus: hardware });
      }
    } catch {
      // Silent background telemetry poll — do not overwrite user-facing errors
    }
  },

  setSearchQuery: (query: string) => {
    set({ searchQuery: query });
  },

  togglePin: async (id: string, isPinned: boolean) => {
    const prevProjects = get().recentProjects;
    // Optimistic update
    set({
      recentProjects: prevProjects.map((p) => (p.id === id ? { ...p, isPinned } : p)),
    });

    try {
      await invoke('cmd_welcome_toggle_pin', { projectId: id, isPinned });
    } catch (err) {
      // Rollback on error
      const message = err instanceof Error ? err.message : String(err);
      set({
        recentProjects: prevProjects,
        error: `Не удалось изменить статус закрепления: ${message}`,
      });
    }
  },

  removeRecent: async (id: string) => {
    const prevProjects = get().recentProjects;
    // Optimistic removal
    set({
      recentProjects: prevProjects.filter((p) => p.id !== id),
    });

    try {
      await invoke('cmd_welcome_remove_recent', { projectId: id });
    } catch (err) {
      // Rollback on error
      const message = err instanceof Error ? err.message : String(err);
      set({
        recentProjects: prevProjects,
        error: `Не удалось удалить проект из списка: ${message}`,
      });
    }
  },

  openFolderDialog: async () => {
    try {
      const project = await invoke<RecentProjectDto | null>('cmd_welcome_open_folder_dialog');
      if (project) {
        set((state) => {
          const exists = state.recentProjects.some((p) => p.id === project.id);
          const updated = exists
            ? state.recentProjects.map((p) => (p.id === project.id ? project : p))
            : [project, ...state.recentProjects];
          return { recentProjects: updated, error: null };
        });
        return project;
      }
      return null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка выбора папки: ${message}` });
      return null;
    }
  },

  selectProject: async (path: string) => {
    try {
      const project = await invoke<RecentProjectDto>('cmd_welcome_select_project', {
        projectPath: path,
      });
      if (project) {
        set((state) => {
          const exists = state.recentProjects.some((p) => p.id === project.id);
          const updated = exists
            ? state.recentProjects.map((p) => (p.id === project.id ? project : p))
            : [project, ...state.recentProjects];
          return { recentProjects: updated, error: null };
        });
        return project;
      }
      return null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: `Ошибка открытия проекта: ${message}` });
      return null;
    }
  },

  resetError: () => {
    set({ error: null });
  },
}));
