import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';

export interface SshVpsProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMode: 'key' | 'password';
  keyPath?: string | null;
  hasPassword: boolean;
  allowAgentSsh: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SshVpsSaveRequest {
  id?: string;
  name: string;
  host: string;
  port?: number;
  username: string;
  authMode: 'key' | 'password';
  keyPath?: string;
  password?: string;
  allowAgentSsh: boolean;
  notes?: string;
}

export interface SshExecResult {
  success: boolean;
  profileName: string;
  host: string;
  command: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  latencyMs: number;
  requiresApproval: boolean;
  riskReason?: string | null;
}

interface SshState {
  profiles: SshVpsProfile[];
  isLoading: boolean;
  testingProfileId: string | null;
  lastTestResult: SshExecResult | null;
  error: string | null;

  fetchProfiles: () => Promise<void>;
  saveProfile: (payload: SshVpsSaveRequest) => Promise<SshVpsProfile | null>;
  deleteProfile: (profileId: string) => Promise<boolean>;
  testConnection: (profileId: string) => Promise<SshExecResult | null>;
  execCommand: (
    profileRef: string,
    command: string,
    forceApproved?: boolean,
  ) => Promise<SshExecResult | null>;
  clearError: () => void;
}

export const useSshStore = create<SshState>((set, get) => ({
  profiles: [],
  isLoading: false,
  testingProfileId: null,
  lastTestResult: null,
  error: null,

  fetchProfiles: async () => {
    set({ isLoading: true, error: null });
    try {
      const profiles = await invoke<SshVpsProfile[]>('cmd_ssh_list_profiles');
      set({ profiles, isLoading: false });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  saveProfile: async (payload) => {
    set({ error: null });
    try {
      const saved = await invoke<SshVpsProfile>('cmd_ssh_save_profile', { payload });
      await get().fetchProfiles();
      return saved;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  deleteProfile: async (profileId) => {
    set({ error: null });
    try {
      await invoke<boolean>('cmd_ssh_delete_profile', { profileId });
      await get().fetchProfiles();
      return true;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  testConnection: async (profileId) => {
    set({ testingProfileId: profileId, error: null });
    try {
      const result = await invoke<SshExecResult>('cmd_ssh_test_connection', { profileId });
      set({ testingProfileId: null, lastTestResult: result });
      return result;
    } catch (err) {
      set({
        testingProfileId: null,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  execCommand: async (profileRef, command, forceApproved = false) => {
    set({ error: null });
    try {
      const result = await invoke<SshExecResult>('cmd_ssh_exec_command', {
        profileRef,
        command,
        forceApproved,
      });
      set({ lastTestResult: result });
      return result;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  clearError: () => set({ error: null }),
}));
