import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../stores/appStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { ChatTopBar } from './ChatTopBar';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';

describe('ChatTopBar Component (Project Switcher & Git Management)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitStore.getState().reset();
    useAppStore.setState({
      activeProjectName: 'Proxy TG',
      activeProjectPath: '/projects/proxy-tg',
    });
    useWorkspaceStore.setState({ projectPath: '/projects/proxy-tg' });
  });

  it('renders Project Name and Git Branch, and does NOT render "Локальный ПК"', () => {
    useGitStore.setState({ isRepo: true, currentBranch: 'main' });
    render(<ChatTopBar projectPath="/projects/proxy-tg" projectName="Proxy TG" />);

    expect(screen.getByText('Proxy TG')).toBeInTheDocument();
    expect(screen.getByText('main')).toBeInTheDocument();
    // Rule: "Левый элемент 'Локальный ПК' убери он не нужен"
    expect(screen.queryByText('Локальный ПК')).toBeNull();
  });

  it('renders "Git: —" and initialization menu when repository is not initialized', async () => {
    useGitStore.setState({ isRepo: false });
    render(<ChatTopBar projectPath="/projects/proxy-tg" projectName="Proxy TG" />);

    expect(screen.getByText('Git: —')).toBeInTheDocument();
    const gitBtn = screen.getByRole('button', { name: /Git не инициализирован/i });
    fireEvent.click(gitBtn);

    expect(screen.getByText('Git-репозиторий не обнаружен')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Инициализировать Git-репозиторий/i }),
    ).toBeInTheDocument();
  });

  it('opens Project Switcher menu with recent projects and open folder option', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_welcome_get_recent_projects') {
        return [
          {
            id: 'p-1',
            name: 'LocalGhost IDE',
            path: '/projects/localghost',
            isPinned: false,
            lastOpenedAt: '2026-01-01',
            existsOnDisk: true,
          },
        ];
      }
      return null;
    });

    render(<ChatTopBar projectPath="/projects/proxy-tg" projectName="Proxy TG" />);

    const projectBtn = screen.getByRole('button', { name: /Выбрать или открыть проект/i });
    fireEvent.click(projectBtn);

    expect(screen.getByRole('menu', { name: /Меню выбора проекта/i })).toBeInTheDocument();
    expect(screen.getByText(/Открыть папку с диска.../i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('LocalGhost IDE')).toBeInTheDocument();
    });

    // Selecting a recent project updates active project
    fireEvent.click(screen.getByText('LocalGhost IDE'));
    expect(useAppStore.getState().activeProjectName).toBe('LocalGhost IDE');
    expect(useWorkspaceStore.getState().projectPath).toBe('/projects/localghost');
  });

  it('opens Git menu, displays branches, dirty status and routes Pull, Push and Push All through prepareRemoteSync', async () => {
    const prepareSyncSpy = vi.fn().mockResolvedValue({
      remoteName: 'origin',
      remoteUrl: 'https://github.com/localghost/proxy-tg.git',
      targetBranch: 'main',
      outgoingCommitsCount: 1,
      payloadBytesEstimate: 1024,
      isGithub: true,
      branchesToPush: ['main'],
      setsUpstream: false,
    });

    useGitStore.setState({
      currentBranch: 'main',
      branches: ['main', 'dev', 'feat/chat'],
      dirtyCount: 3,
      prepareRemoteSync: prepareSyncSpy,
      commits: [
        {
          hash: 'c123456789',
          shortHash: 'c123456',
          message: 'chore: update git engine',
          author: 'Dev',
          date: '5m ago',
        },
      ],
    });

    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_git_get_remotes') {
        return [
          {
            name: 'origin',
            url: 'https://github.com/localghost/proxy-tg.git',
            isGithub: true,
          },
        ];
      }
      if (cmd === 'cmd_git_get_branches_info') {
        return {
          currentBranch: 'main',
          branches: ['main', 'dev', 'feat/chat'],
          dirtyCount: 3,
          commits: [
            {
              hash: 'c123456789',
              shortHash: 'c123456',
              message: 'chore: update git engine',
              author: 'Dev',
              date: '5m ago',
            },
          ],
        };
      }
      if (cmd === 'cmd_git_get_branches') {
        return [
          {
            name: 'main',
            isRemote: false,
            isCurrentHead: true,
            tipSha: 'c123',
            aheadCount: 0,
            behindCount: 0,
          },
          {
            name: 'dev',
            isRemote: false,
            isCurrentHead: false,
            tipSha: 'd456',
            aheadCount: 0,
            behindCount: 0,
          },
          {
            name: 'feat/chat',
            isRemote: false,
            isCurrentHead: false,
            tipSha: 'e789',
            aheadCount: 0,
            behindCount: 0,
          },
        ];
      }
      if (cmd === 'cmd_git_get_status') {
        return {
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: 'c123456789',
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [
            { path: 'a.ts', status: 'modified', isStaged: true, linesAdded: 1, linesDeleted: 0 },
          ],
          unstagedFiles: [
            { path: 'b.ts', status: 'modified', isStaged: false, linesAdded: 1, linesDeleted: 0 },
          ],
          untrackedFiles: [
            { path: 'c.ts', status: 'untracked', isStaged: false, linesAdded: 1, linesDeleted: 0 },
          ],
        };
      }
      return null;
    });

    render(<ChatTopBar projectPath="/projects/proxy-tg" projectName="Proxy TG" />);

    // Wait for initial mount fetch to complete
    await waitFor(() => {
      expect(useGitStore.getState().isLoading).toBe(false);
    });

    const gitBtn = screen.getByRole('button', { name: /Управление веткой Git/i });
    fireEvent.click(gitBtn);

    expect(screen.getByRole('menu', { name: /Меню Git/i })).toBeInTheDocument();
    expect(screen.getByText('3 изм.')).toBeInTheDocument();
    expect(screen.getByText('feat/chat')).toBeInTheDocument();
    expect(screen.getByText('chore: update git engine')).toBeInTheDocument();

    // 1. Trigger Pull via Air-Gapped Gateway
    const pullBtn = screen.getByRole('button', { name: 'Pull' });
    await waitFor(() => {
      expect(pullBtn).not.toBeDisabled();
    });
    await act(async () => {
      fireEvent.click(pullBtn);
    });
    expect(prepareSyncSpy).toHaveBeenCalledWith('pull', '/projects/proxy-tg');

    // Reopen menu and test Push
    fireEvent.click(gitBtn);
    const pushBtn = screen.getByRole('button', { name: 'Push' });
    await waitFor(() => {
      expect(pushBtn).not.toBeDisabled();
    });
    await act(async () => {
      fireEvent.click(pushBtn);
    });
    expect(prepareSyncSpy).toHaveBeenCalledWith('push', '/projects/proxy-tg');

    // Reopen menu and test Push All ("Все ветки")
    fireEvent.click(gitBtn);
    const pushAllBtn = screen.getByRole('button', { name: 'Отправить все ветки (Push All)' });
    await waitFor(() => {
      expect(pushAllBtn).not.toBeDisabled();
    });
    await act(async () => {
      fireEvent.click(pushAllBtn);
    });
    expect(prepareSyncSpy).toHaveBeenCalledWith('push_all', '/projects/proxy-tg');

    // Reopen menu and test GitHub / Remote modal button
    fireEvent.click(gitBtn);
    const remoteBtn = screen.getByRole('button', { name: 'Настроить GitHub / Remote' });
    await waitFor(() => {
      expect(useGitStore.getState().isLoading).toBe(false);
    });
    fireEvent.click(remoteBtn);
    expect(useGitStore.getState().isAddRemoteModalOpen).toBe(true);
  });

  it('creates and switches to a new branch via "+ новая ветка" input and "Создать" button', async () => {
    let activeBranch = 'my-two';
    let branchNames = ['my-two'];

    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      const payload = (args ?? {}) as Record<string, unknown>;
      if (cmd === 'cmd_git_create_branch') {
        const name = String(payload.branchName);
        if (!branchNames.includes(name)) branchNames = [...branchNames, name];
        return undefined;
      }
      if (cmd === 'cmd_git_checkout') {
        activeBranch = String(payload.refName);
        return undefined;
      }
      if (cmd === 'cmd_git_get_branches') {
        return branchNames.map((name) => ({
          name,
          isRemote: false,
          isCurrentHead: name === activeBranch,
          tipSha: 'abc123',
          aheadCount: 0,
          behindCount: 0,
        }));
      }
      if (cmd === 'cmd_git_get_commit_graph') {
        return { nodes: [], totalCount: 0, hasMore: false };
      }
      if (cmd === 'cmd_git_get_status') {
        return {
          isRepo: true,
          currentBranch: activeBranch,
          isDetachedHead: false,
          headCommitSha: 'abc123',
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        };
      }
      if (cmd === 'cmd_git_get_branches_info') {
        return {
          currentBranch: activeBranch,
          branches: branchNames,
          dirtyCount: 0,
          commits: [],
        };
      }
      return null;
    });

    render(<ChatTopBar projectPath="/projects/proxy-tg" projectName="Proxy TG" />);

    await waitFor(() => {
      expect(useGitStore.getState().currentBranch).toBe('my-two');
    });

    fireEvent.click(screen.getByRole('button', { name: /Управление веткой Git/i }));
    fireEvent.click(screen.getByRole('button', { name: /новая ветка/i }));

    const input = screen.getByPlaceholderText('имя-ветки...') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'feat sync branches' } });

    const createBtn = screen.getByRole('button', { name: 'Создать' });
    await waitFor(() => {
      expect(createBtn).not.toBeDisabled();
    });

    await act(async () => {
      fireEvent.click(createBtn);
    });

    await waitFor(() => {
      expect(useGitStore.getState().currentBranch).toBe('feat-sync-branches');
    });

    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_create_branch', {
      projectId: '/projects/proxy-tg',
      branchName: 'feat-sync-branches',
      targetSha: null,
    });
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_checkout', {
      projectId: '/projects/proxy-tg',
      refName: 'feat-sync-branches',
    });
    expect(screen.queryByPlaceholderText('имя-ветки...')).not.toBeInTheDocument();
    expect(useGitStore.getState().branches).toEqual(['my-two', 'feat-sync-branches']);
  });

  it('uses mergeBranch in Merge button and disables Merge when only one local branch exists', async () => {
    const mergeSpy = vi.fn().mockResolvedValue({
      success: true,
      hasConflicts: false,
      conflictedFiles: [],
      commitSha: 'c0ffee',
      message: 'Ветка feature/x успешно объединена',
    });

    useGitStore.setState({
      isRepo: true,
      currentBranch: 'my-two',
      branches: ['my-two'],
      branchesList: [
        {
          name: 'my-two',
          isRemote: false,
          isCurrentHead: true,
          tipSha: 'abc',
          aheadCount: 0,
          behindCount: 0,
        },
        {
          name: 'origin/main',
          isRemote: true,
          isCurrentHead: false,
          tipSha: 'def',
          aheadCount: 0,
          behindCount: 0,
        },
      ],
      fetchGitInfo: vi.fn().mockResolvedValue(undefined),
      loadRepoStatus: vi.fn().mockResolvedValue(null),
      loadBranches: vi.fn().mockResolvedValue([]),
      mergeBranch: mergeSpy,
    });

    render(<ChatTopBar projectPath="/projects/proxy-tg" projectName="Proxy TG" />);
    fireEvent.click(screen.getByRole('button', { name: /Управление веткой Git/i }));

    const mergeBtnDisabled = screen.getByRole('button', { name: 'Merge' });
    expect(mergeBtnDisabled).toBeDisabled();

    // Add a real local candidate branch
    act(() => {
      useGitStore.setState({
        branches: ['my-two', 'feature/x'],
        branchesList: [
          {
            name: 'my-two',
            isRemote: false,
            isCurrentHead: true,
            tipSha: 'abc',
            aheadCount: 0,
            behindCount: 0,
          },
          {
            name: 'feature/x',
            isRemote: false,
            isCurrentHead: false,
            tipSha: 'ghi',
            aheadCount: 1,
            behindCount: 0,
          },
        ],
      });
    });

    const mergeBtn = screen.getByRole('button', { name: 'Merge' });
    expect(mergeBtn).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(mergeBtn);
    });
    expect(mergeSpy).toHaveBeenCalledWith('feature/x', '/projects/proxy-tg');
  });
});
