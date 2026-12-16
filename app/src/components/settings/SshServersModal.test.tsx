import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSshStore } from '../../stores/sshStore';
import { SshServersModal } from './SshServersModal';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue([]),
}));

describe('SshServersModal', () => {
  beforeEach(() => {
    useSshStore.setState({
      profiles: [],
      isLoading: false,
      testingProfileId: null,
      lastTestResult: null,
      error: null,
      fetchProfiles: vi.fn().mockResolvedValue(undefined),
      saveProfile: vi.fn().mockResolvedValue(true),
      deleteProfile: vi.fn().mockResolvedValue(undefined),
      testConnection: vi.fn().mockResolvedValue(null),
      clearError: vi.fn(),
    });
  });

  it('renders nothing when closed', () => {
    const { container } = render(<SshServersModal isOpen={false} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders saved profiles, error state, and closes on Escape', () => {
    const onClose = vi.fn();
    useSshStore.setState({
      profiles: [
        {
          id: 'vps-1',
          name: 'prod-vps',
          host: '10.0.0.10',
          port: 22,
          username: 'deploy',
          authMode: 'key',
          keyPath: '~/.ssh/id_ed25519',
          hasPassword: false,
          allowAgentSsh: true,
          notes: 'Primary VPS',
          createdAt: '2026-12-10T00:00:00Z',
          updatedAt: '2026-12-10T00:00:00Z',
        },
      ],
      error: 'SSH handshake timeout',
    });

    render(<SshServersModal isOpen={true} onClose={onClose} />);
    expect(screen.getByText('prod-vps')).toBeInTheDocument();
    expect(screen.getByText(/10\.0\.0\.10/)).toBeInTheDocument();
    expect(screen.getByText('SSH handshake timeout')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
