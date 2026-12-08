import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type SshExecResult, type SshVpsProfile, useSshStore } from './sshStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';

const mockedInvoke = vi.mocked(invoke);

const sampleProfile: SshVpsProfile = {
  id: 'vps-1',
  name: 'Main VPS',
  host: '132.243.29.40',
  port: 22,
  username: 'root',
  authMode: 'key',
  keyPath: null,
  hasPassword: false,
  allowAgentSsh: true,
  notes: 'Production',
  createdAt: '2026-12-07',
  updatedAt: '2026-12-07',
};

describe('sshStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSshStore.setState({
      profiles: [],
      isLoading: false,
      testingProfileId: null,
      lastTestResult: null,
      error: null,
    });
  });

  it('fetches, saves, and tests SSH VPS profiles cleanly', async () => {
    mockedInvoke.mockResolvedValueOnce([sampleProfile]);
    await useSshStore.getState().fetchProfiles();
    expect(useSshStore.getState().profiles).toHaveLength(1);
    expect(useSshStore.getState().profiles[0].host).toBe('132.243.29.40');

    const testRes: SshExecResult = {
      success: true,
      profileName: 'Main VPS',
      host: '132.243.29.40',
      command: 'echo LOCALGHOST_SSH_OK && uname -a',
      exitCode: 0,
      stdout: 'LOCALGHOST_SSH_OK\nLinux vps 6.1',
      stderr: '',
      latencyMs: 142,
      requiresApproval: false,
    };
    mockedInvoke.mockResolvedValueOnce(testRes);
    const res = await useSshStore.getState().testConnection('vps-1');
    expect(res?.success).toBe(true);
    expect(useSshStore.getState().lastTestResult?.latencyMs).toBe(142);
  });
});
