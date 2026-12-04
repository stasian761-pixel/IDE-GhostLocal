import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { RemoteSyncConsentModal } from './RemoteSyncConsentModal';

describe('RemoteSyncConsentModal (TASK-030 / FEAT-SCR09-021)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitStore.getState().reset();
    useWorkspaceStore.setState({ projectPath: '/workspace/localghost' });
  });

  it('renders nothing when modal is closed', () => {
    useGitStore.setState({
      isSyncConfirmModalOpen: false,
      pendingSyncConfirmation: null,
    });

    const { container } = render(<RemoteSyncConsentModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders modal with remote details, commit count and air-gapped guarantee', () => {
    useGitStore.setState({
      isSyncConfirmModalOpen: true,
      syncOperationType: 'push',
      pendingSyncConfirmation: {
        remoteName: 'origin',
        remoteUrl: 'git@github.com:localghost/ide.git',
        targetBranch: 'release/v1.0',
        outgoingCommitsCount: 3,
        payloadBytesEstimate: 4096,
      },
    });

    render(<RemoteSyncConsentModal />);

    expect(screen.getByText('Шлюз сетевой синхронизации Git')).toBeInTheDocument();
    expect(screen.getByText(/Push \(Отправка коммитов\)/)).toBeInTheDocument();
    expect(screen.getByText('origin')).toBeInTheDocument();
    expect(screen.getByText('git@github.com:localghost/ide.git')).toBeInTheDocument();
    expect(screen.getByText('release/v1.0')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('~4096 байт')).toBeInTheDocument();
    expect(
      screen.getByText(/Сетевой сокет будет закрыт немедленно \(≤ 500 мс\)/),
    ).toBeInTheDocument();
  });

  it('cancels sync on cancel button click', () => {
    useGitStore.setState({
      isSyncConfirmModalOpen: true,
      syncOperationType: 'pull',
      pendingSyncConfirmation: {
        remoteName: 'origin',
        remoteUrl: 'https://github.com/localghost/ide.git',
        targetBranch: 'main',
        outgoingCommitsCount: 0,
        payloadBytesEstimate: 1024,
      },
    });

    render(<RemoteSyncConsentModal />);

    const cancelBtn = screen.getByLabelText('Отменить операцию');
    fireEvent.click(cancelBtn);

    expect(useGitStore.getState().isSyncConfirmModalOpen).toBe(false);
    expect(useGitStore.getState().pendingSyncConfirmation).toBeNull();
    expect(useGitStore.getState().lastActionMessage).toContain('0 байт');
  });

  it('executes sync on confirmation click', async () => {
    const confirmSpy = vi.fn().mockResolvedValue({
      success: true,
      operation: 'push',
      transferredBytes: 2048,
      errorMessage: null,
    });

    useGitStore.setState({
      isSyncConfirmModalOpen: true,
      syncOperationType: 'push',
      pendingSyncConfirmation: {
        remoteName: 'origin',
        remoteUrl: 'https://github.com/localghost/ide.git',
        targetBranch: 'main',
        outgoingCommitsCount: 1,
        payloadBytesEstimate: 2048,
      },
      confirmAndExecuteSync: confirmSpy,
    });

    render(<RemoteSyncConsentModal />);

    const submitBtn = screen.getByLabelText('Подтвердить и разрешить однократную синхронизацию');
    fireEvent.click(submitBtn);

    expect(confirmSpy).toHaveBeenCalledWith('/workspace/localghost');
  });

  it('cancels on Escape key press (A11y Rule 14)', () => {
    useGitStore.setState({
      isSyncConfirmModalOpen: true,
      syncOperationType: 'fetch',
      pendingSyncConfirmation: {
        remoteName: 'origin',
        remoteUrl: 'https://github.com/localghost/ide.git',
        targetBranch: 'main',
        outgoingCommitsCount: 0,
        payloadBytesEstimate: 512,
      },
    });

    render(<RemoteSyncConsentModal />);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(useGitStore.getState().isSyncConfirmModalOpen).toBe(false);
    expect(useGitStore.getState().lastActionMessage).toContain('0 байт');
  });

  it('renders push_all mode with branchesToPush, GitHub badge, upstream (-u) indicator and scope switcher', () => {
    const prepareSpy = vi.fn().mockResolvedValue(null);

    useGitStore.setState({
      isSyncConfirmModalOpen: true,
      syncOperationType: 'push_all',
      prepareRemoteSync: prepareSpy,
      pendingSyncConfirmation: {
        remoteName: 'origin',
        remoteUrl: 'https://github.com/localghost/ide.git',
        targetBranch: 'main',
        outgoingCommitsCount: 5,
        payloadBytesEstimate: 5120,
        isGithub: true,
        branchesToPush: ['main', 'feature/github-gcm'],
        setsUpstream: true,
      },
    });

    render(<RemoteSyncConsentModal />);

    expect(screen.getByText('Push All (Все ветки)')).toBeInTheDocument();
    expect(screen.getByText('GitHub')).toBeInTheDocument();
    expect(screen.getByText('main')).toBeInTheDocument();
    expect(screen.getByText('feature/github-gcm')).toBeInTheDocument();
    expect(screen.getByText(/Привязка upstream \(-u\)/)).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();

    // Switch back to single-branch push (-u)
    fireEvent.click(screen.getByRole('button', { name: /Текущая ветка \(-u\)/i }));
    expect(prepareSpy).toHaveBeenCalledWith('push', '/workspace/localghost');
  });
});
