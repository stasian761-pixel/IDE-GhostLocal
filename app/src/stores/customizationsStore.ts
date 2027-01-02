import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';

export interface CustomizationItem {
  id: string;
  name: string;
  command: string; // e.g. "/dev-doc-guide"
  scope: 'Built In' | 'Workspace' | 'Global' | string;
  kind: 'skill' | 'rule' | 'agent' | string;
  description: string;
  path: string;
}

export interface CustomizationFileDetails {
  path: string;
  title: string;
  content: string;
}

export interface CustomizationsRegistry {
  skills_and_rules: CustomizationItem[];
  custom_agents: CustomizationItem[];
  plugins_count: number;
}

export interface CustomizationsState {
  registry: CustomizationsRegistry | null;
  activeFile: CustomizationFileDetails | null;
  searchQuery: string;
  scopeFilter: 'all' | 'Built In' | 'Workspace' | 'Global';
  isLoading: boolean;
  error: string | null;

  fetchCustomizations: (projectPath?: string) => Promise<void>;
  readFileContent: (filePath: string) => Promise<CustomizationFileDetails | null>;
  closeFileViewer: () => void;
  setSearchQuery: (query: string) => void;
  setScopeFilter: (scope: 'all' | 'Built In' | 'Workspace' | 'Global') => void;
  saveNewSkill: (
    projectPath: string | null,
    skillName: string,
    description: string,
    instructions: string,
  ) => Promise<CustomizationItem | null>;
  findSkillByCommand: (command: string) => CustomizationItem | undefined;
}

export const useCustomizationsStore = create<CustomizationsState>((set, get) => ({
  registry: null,
  activeFile: null,
  searchQuery: '',
  scopeFilter: 'all',
  isLoading: false,
  error: null,

  fetchCustomizations: async (projectPath?: string) => {
    set({ isLoading: true, error: null });
    try {
      const reg = await invoke<CustomizationsRegistry>('cmd_customizations_list', {
        projectPath: projectPath || null,
      });
      set({ registry: reg, isLoading: false });
    } catch (err) {
      set({ error: String(err), isLoading: false });
    }
  },

  readFileContent: async (filePath: string) => {
    set({ isLoading: true, error: null });
    try {
      const details = await invoke<CustomizationFileDetails>('cmd_customization_read_file', {
        filePath,
      });
      set({ activeFile: details, isLoading: false });
      return details;
    } catch (err) {
      set({ error: String(err), isLoading: false });
      return null;
    }
  },

  closeFileViewer: () => {
    set({ activeFile: null });
  },

  setSearchQuery: (query: string) => {
    set({ searchQuery: query });
  },

  setScopeFilter: (scope: 'all' | 'Built In' | 'Workspace' | 'Global') => {
    set({ scopeFilter: scope });
  },

  saveNewSkill: async (
    projectPath: string | null,
    skillName: string,
    description: string,
    instructions: string,
  ) => {
    try {
      const created = await invoke<CustomizationItem>('cmd_customization_save_skill', {
        projectPath: projectPath || null,
        skillName,
        description,
        instructions,
      });

      // Refresh registry after saving
      await get().fetchCustomizations(projectPath || undefined);
      return created;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  findSkillByCommand: (command: string) => {
    const { registry } = get();
    if (!registry) return undefined;
    const normalizedName = command.replace(/^\//, '').toLowerCase();
    const cleanCmd = `/${normalizedName}`;
    const matchesCommand = (item: CustomizationItem): boolean =>
      item.command.toLowerCase() === cleanCmd || item.name.toLowerCase() === normalizedName;

    const fromSkills = registry.skills_and_rules.find(
      (item) => item.kind === 'skill' && matchesCommand(item),
    );
    if (fromSkills) return fromSkills;

    return registry.custom_agents.find(matchesCommand);
  },
}));
