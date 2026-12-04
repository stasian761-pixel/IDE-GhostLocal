import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../stores/appStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { AddRemoteModal } from './AddRemoteModal';

describe('AddRemoteModal (GitHub / Remote Integration & GCM)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitStore.getState().reset();
    useWorkspaceStore.setState({ projectPath: '/workspace/localghost' });
    useAppStore.setState({ activeProjectPath: '/workspace/localghost' });
  });

  it('renders nothing when isAddRemoteModalOpen is false', () => {
    useGitStore.setState({ isAddRemoteModalOpen: false });
    const { container } = render(<AddRemoteModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders GCM security notice, pre-fills existing origin with GitHub badge, and updates URL', async () => {
    const loadRemotesSpy = vi.fn().mockResolvedValue([]);
    const addRemoteSpy = vi.fn().mockResolvedValue(true);
    const prepareSyncSpy = vi.fn().mockResolvedValue(null);

    useGitStore.setState({
      isAddRemoteModalOpen: true,
      syncOperationType: 'push_all',
      remotes: [
        {
          name: 'origin',
          url: 'https://github.com/localghost/old-repo.git',
          isGithub: true,
        },
      ],
      loadRemotes: loadRemotesSpy,
      addRemote: addRemoteSpy,
      prepareRemoteSync: prepareSyncSpy,
    });

    render(<AddRemoteModal />);

    expect(loadRemotesSpy).toHaveBeenCalledWith('/workspace/localghost');
    expect(screen.getByText(/Git Credential Manager/i)).toBeInTheDocument();
    expect(screen.getByText('GitHub подключен')).toBeInTheDocument();

    const urlInput = screen.getByLabelText(/URL репозитория/i) as HTMLInputElement;
    expect(urlInput.value).toBe('https://github.com/localghost/old-repo.git');

    fireEvent.change(urlInput, {
      target: { value: 'https://github.com/localghost/new-repo.git' },
    });

    const submitBtn = screen.getByRole('button', { name: /Обновить URL/i });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    expect(addRemoteSpy).toHaveBeenCalledWith(
      'origin',
      'https://github.com/localghost/new-repo.git',
      '/workspace/localghost',
    );
    expect(prepareSyncSpy).toHaveBeenCalledWith('push_all', '/workspace/localghost');
  });

  it('disconnects existing remote when clicking remove button', async () => {
    const removeRemoteSpy = vi.fn().mockResolvedValue(true);

    useGitStore.setState({
      isAddRemoteModalOpen: true,
      remotes: [
        {
          name: 'origin',
          url: 'https://github.com/localghost/ide.git',
          isGithub: true,
        },
      ],
      loadRemotes: vi.fn().mockResolvedValue([]),
      removeRemote: removeRemoteSpy,
    });

    render(<AddRemoteModal />);

    const removeBtn = screen.getByRole('button', { name: 'Удалить remote origin' });
    await act(async () => {
      fireEvent.click(removeBtn);
    });

    expect(removeRemoteSpy).toHaveBeenCalledWith('origin', '/workspace/localghost');
  });

  it('validates empty URL and closes on Escape key press (Rule 14)', async () => {
    const addRemoteSpy = vi.fn();

    useGitStore.setState({
      isAddRemoteModalOpen: true,
      remotes: [],
      loadRemotes: vi.fn().mockResolvedValue([]),
      addRemote: addRemoteSpy,
    });

    render(<AddRemoteModal />);

    const submitBtn = screen.getByRole('button', { name: /Сохранить и продолжить/i });
    fireEvent.click(submitBtn);

    expect(screen.getByText('Укажите URL удаленного репозитория')).toBeInTheDocument();
    expect(addRemoteSpy).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useGitStore.getState().isAddRemoteModalOpen).toBe(false);
  });

  it('clears stale syncOperationType on Cancel/Escape so later manual remote save does not trigger sync', async () => {
    const addRemoteSpy = vi.fn().mockImplementation(async () => {
      useGitStore.getState().setAddRemoteModalOpen(false);
      return true;
    });
    const prepareSyncSpy = vi.fn().mockResolvedValue(null);

    useGitStore.setState({
      isAddRemoteModalOpen: true,
      syncOperationType: 'push_all',
      remotes: [],
      loadRemotes: vi.fn().mockResolvedValue([]),
      addRemote: addRemoteSpy,
      prepareRemoteSync: prepareSyncSpy,
    });

    const { rerender } = render(<AddRemoteModal />);

    // User cancels the redirected modal -> syncOperationType must reset to null
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(useGitStore.getState().isAddRemoteModalOpen).toBe(false);
    expect(useGitStore.getState().syncOperationType).toBeNull();

    // User later manually opens AddRemoteModal via Globe button and saves URL
    act(() => {
      useGitStore.getState().setAddRemoteModalOpen(true);
    });
    rerender(<AddRemoteModal />);

    const urlInput = screen.getByLabelText(/URL репозитория/i);
    fireEvent.change(urlInput, {
      target: { value: 'https://github.com/localghost/manual-setup.git' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Сохранить и продолжить/i }));
    });

    expect(addRemoteSpy).toHaveBeenCalledWith(
      'origin',
      'https://github.com/localghost/manual-setup.git',
      '/workspace/localghost',
    );
    expect(prepareSyncSpy).not.toHaveBeenCalled();
  });
});
