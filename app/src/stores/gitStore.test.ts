import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocalBranchNames, getMergeCandidateBranches } from './gitSelectors';
import { useGitStore } from './gitStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';

describe('gitStore (TASK-026 / SCR-09 / Git Native Manager)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitStore.getState().reset();
  });

  it('fetches branches, dirty count and commits successfully', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      currentBranch: 'feature/agentic-window',
      branches: ['main', 'feature/agentic-window'],
      dirtyCount: 2,
      commits: [
        {
          hash: 'a1b2c3d',
          shortHash: 'a1b2c3d',
          message: 'feat: add agentic window',
          author: 'Coder',
          date: '2 hours ago',
        },
      ],
    });

    await useGitStore.getState().fetchGitInfo('/projects/demo');

    const state = useGitStore.getState();
    expect(state.currentBranch).toBe('feature/agentic-window');
    expect(state.branches).toEqual(['main', 'feature/agentic-window']);
    expect(state.dirtyCount).toBe(2);
    expect(state.commits).toHaveLength(1);
    expect(state.commits[0].shortHash).toBe('a1b2c3d');
  });

  it('switches branch and refreshes info, branches and status on checkoutBranch', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce('Ветка переключена на dev') // cmd_git_checkout_branch
      .mockResolvedValueOnce({
        currentBranch: 'dev',
        branches: ['main', 'dev'],
        dirtyCount: 0,
        commits: [],
      }) // cmd_git_get_branches_info
      .mockResolvedValueOnce([
        {
          name: 'dev',
          isRemote: false,
          isCurrentHead: true,
          tipSha: 'abc',
          aheadCount: 0,
          behindCount: 0,
        },
        {
          name: 'main',
          isRemote: false,
          isCurrentHead: false,
          tipSha: 'def',
          aheadCount: 0,
          behindCount: 0,
        },
      ]) // cmd_git_get_branches
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'dev',
        isDetachedHead: false,
        headCommitSha: 'abc',
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      }); // cmd_git_get_status

    const success = await useGitStore.getState().checkoutBranch('dev', '/projects/demo');

    expect(success).toBe(true);
    expect(useGitStore.getState().currentBranch).toBe('dev');
    expect(useGitStore.getState().branches).toEqual(['dev', 'main']);
    expect(useGitStore.getState().branchesList).toHaveLength(2);
    expect(useGitStore.getState().lastActionMessage).toBe('Ветка переключена на dev');
  });

  it('executes git pull/push action and refreshes info, status and branches', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce({
        success: true,
        message: 'Already up to date',
        action: 'pull',
      }) // cmd_git_action
      .mockResolvedValueOnce({
        currentBranch: 'main',
        branches: ['main'],
        dirtyCount: 0,
        commits: [],
      }) // cmd_git_get_branches_info
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      }) // cmd_git_get_status
      .mockResolvedValueOnce([]); // cmd_git_get_branches

    const res = await useGitStore.getState().executeGitAction('pull', undefined, '/projects/demo');

    expect(res?.success).toBe(true);
    expect(res?.message).toBe('Already up to date');
    expect(useGitStore.getState().lastActionMessage).toBe('Already up to date');
  });

  it('loads full repo status including staged, unstaged, untracked and lock info', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      isRepo: true,
      currentBranch: 'main',
      isDetachedHead: false,
      headCommitSha: 'abc1234',
      hasIndexLock: true,
      lockOwnerPid: 12345,
      stagedFiles: [
        {
          path: 'src/lib.rs',
          status: 'modified',
          isStaged: true,
          linesAdded: 10,
          linesDeleted: 2,
        },
      ],
      unstagedFiles: [
        {
          path: 'src/main.rs',
          status: 'modified',
          isStaged: false,
          linesAdded: 5,
          linesDeleted: 1,
        },
      ],
      untrackedFiles: [
        {
          path: 'temp.txt',
          status: 'untracked',
          isStaged: false,
          linesAdded: 1,
          linesDeleted: 0,
        },
      ],
    });

    const result = await useGitStore.getState().loadRepoStatus('/projects/my-app');

    expect(result).not.toBeNull();
    const state = useGitStore.getState();
    expect(state.isRepo).toBe(true);
    expect(state.currentBranch).toBe('main');
    expect(state.hasIndexLock).toBe(true);
    expect(state.lockOwnerPid).toBe(12345);
    expect(state.stagedFiles).toHaveLength(1);
    expect(state.unstagedFiles).toHaveLength(1);
    expect(state.untrackedFiles).toHaveLength(1);
    expect(state.dirtyCount).toBe(3);
  });

  it('handles stagePaths and reloads status', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_git_stage_paths
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [
          {
            path: 'file.txt',
            status: 'added',
            isStaged: true,
            linesAdded: 1,
            linesDeleted: 0,
          },
        ],
        unstagedFiles: [],
        untrackedFiles: [],
      });

    const ok = await useGitStore.getState().stagePaths(['file.txt'], '/projects/my-app');

    expect(ok).toBe(true);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_stage_paths', {
      projectPath: '/projects/my-app',
      paths: ['file.txt'],
    });
    expect(useGitStore.getState().stagedFiles).toHaveLength(1);
  });

  it('handles unstagePaths and reloads status', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_git_unstage_paths
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [
          {
            path: 'file.txt',
            status: 'modified',
            isStaged: false,
            linesAdded: 1,
            linesDeleted: 0,
          },
        ],
        untrackedFiles: [],
      });

    const ok = await useGitStore.getState().unstagePaths(['file.txt'], '/projects/my-app');

    expect(ok).toBe(true);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_unstage_paths', {
      projectPath: '/projects/my-app',
      paths: ['file.txt'],
    });
    expect(useGitStore.getState().stagedFiles).toHaveLength(0);
    expect(useGitStore.getState().unstagedFiles).toHaveLength(1);
  });

  it('handles stageHunk patch application', async () => {
    const patch = {
      filePath: 'src/main.rs',
      hunkIndex: 0,
      oldStart: 10,
      oldLines: 2,
      newStart: 10,
      newLines: 4,
      patchHeader: '@@ -10,2 +10,4 @@',
      patchBody: '+added line\n',
    };

    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_git_stage_hunk
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      });

    const ok = await useGitStore.getState().stageHunk(patch, '/projects/my-app');

    expect(ok).toBe(true);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_stage_hunk', {
      projectPath: '/projects/my-app',
      patch,
    });
  });

  it('handles safeDiscardPath returning safety checkpoint id', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce('#CHK-a1b2c3d') // cmd_git_safe_discard_path
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      });

    const chkId = await useGitStore.getState().safeDiscardPath('src/main.rs', '/projects/my-app');

    expect(chkId).toBe('#CHK-a1b2c3d');
    expect(useGitStore.getState().lastActionMessage).toContain('#CHK-a1b2c3d');
  });

  it('handles initRepository for non-repo workspaces and reloads branches and git info', async () => {
    useGitStore.setState({
      branches: ['stale-branch'],
      branchesList: [
        {
          name: 'stale-branch',
          isRemote: false,
          isCurrentHead: true,
          tipSha: 'dead',
          aheadCount: 0,
          behindCount: 0,
        },
      ],
    });

    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_git_init_repository
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'master',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      }) // cmd_git_get_status
      .mockResolvedValueOnce([
        {
          name: 'master',
          isRemote: false,
          isCurrentHead: true,
          tipSha: '',
          aheadCount: 0,
          behindCount: 0,
        },
      ]) // cmd_git_get_branches
      .mockResolvedValueOnce({
        currentBranch: 'master',
        branches: ['master'],
        dirtyCount: 0,
        commits: [],
      }); // cmd_git_get_branches_info

    const ok = await useGitStore.getState().initRepository('rust', '/projects/new-project');

    expect(ok).toBe(true);
    expect(useGitStore.getState().isRepo).toBe(true);
    expect(useGitStore.getState().currentBranch).toBe('master');
    expect(useGitStore.getState().branches).toEqual(['master']);
    expect(useGitStore.getState().branchesList).toHaveLength(1);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_init_repository', {
      projectPath: '/projects/new-project',
      template: 'rust',
    });
  });

  it('handles unlockIndex to release stalled .git/index.lock', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(true) // cmd_git_unlock_index
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      });

    const ok = await useGitStore.getState().unlockIndex(true, '/projects/my-app');

    expect(ok).toBe(true);
    expect(useGitStore.getState().hasIndexLock).toBe(false);
  });

  it('handles error gracefully when command fails', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Index lock active'));

    const res = await useGitStore.getState().loadRepoStatus('/projects/my-app');

    expect(res).toBeNull();
    expect(useGitStore.getState().error).toContain('Index lock active');
  });

  // TASK-027: AI Commit Message Generator Tests
  it('updates commit message and context hint via actions', () => {
    useGitStore.getState().setCommitMessage('feat: add test feature');
    useGitStore.getState().setCommitHint('#SCR-09 task context');

    expect(useGitStore.getState().commitMessage).toBe('feat: add test feature');
    expect(useGitStore.getState().commitHint).toBe('#SCR-09 task context');
  });

  it('generates AI commit message successfully using Qwen model DTO', async () => {
    const mockParsed = {
      commitType: 'feat',
      scope: 'auth',
      subject: 'implement jwt token validation',
      body: '- Add token payload struct\n- Expiry check',
      rawMessage:
        'feat(auth): implement jwt token validation\n\n- Add token payload struct\n- Expiry check',
      headerLength: 42,
      isHeaderValidLength: true,
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockParsed);

    const result = await useGitStore
      .getState()
      .generateAiCommitMessage('/workspace/app', 'auth task');

    expect(result).toEqual(mockParsed);
    expect(useGitStore.getState().isGeneratingCommit).toBe(false);
    expect(useGitStore.getState().commitMessage).toBe(mockParsed.rawMessage);
    expect(useGitStore.getState().parsedCommit).toEqual(mockParsed);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_generate_commit_message', {
      projectId: '/workspace/app',
      hint: 'auth task',
    });
  });

  it('handles AI commit generation failure gracefully', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Sidecar offline'));

    const result = await useGitStore.getState().generateAiCommitMessage('/workspace/app');

    expect(result).toBeNull();
    expect(useGitStore.getState().isGeneratingCommit).toBe(false);
    expect(useGitStore.getState().error).toContain('Sidecar offline');
  });

  it('cancels AI commit generation', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(true);

    const ok = await useGitStore.getState().cancelAiCommitGeneration();

    expect(ok).toBe(true);
    expect(useGitStore.getState().isGeneratingCommit).toBe(false);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_cancel_commit_generation');
  });

  it('commits staged changes successfully and refreshes repo status', async () => {
    useGitStore.getState().setCommitMessage('feat: add awesome feature');

    vi.mocked(invoke)
      .mockResolvedValueOnce({ isAllowed: true, violations: [], scanTimeMicros: 100 }) // cmd_shield_scan_staged_diff
      .mockResolvedValueOnce('c0ffee1234567890abcdef') // cmd_git_commit
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: 'c0ffee1234567890abcdef',
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      });

    const oid = await useGitStore.getState().commitChanges(undefined, false, '/workspace/app');

    expect(oid).toBe('c0ffee1234567890abcdef');
    expect(useGitStore.getState().commitMessage).toBe('');
    expect(useGitStore.getState().lastActionMessage).toContain('c0ffee1');
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_commit', {
      projectId: '/workspace/app',
      message: 'feat: add awesome feature',
      amend: false,
    });
  });

  it('commits with amend flag enabled', async () => {
    useGitStore.getState().setCommitMessage('fix: amend previous commit message');

    vi.mocked(invoke)
      .mockResolvedValueOnce({ isAllowed: true, violations: [], scanTimeMicros: 100 }) // cmd_shield_scan_staged_diff
      .mockResolvedValueOnce('deadbeef1234567890')
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: 'deadbeef1234567890',
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      });

    const oid = await useGitStore.getState().commitChanges(undefined, true, '/workspace/app');

    expect(oid).toBe('deadbeef1234567890');
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_commit', {
      projectId: '/workspace/app',
      message: 'fix: amend previous commit message',
      amend: true,
    });
  });

  it('rejects commit when message is empty or whitespace only', async () => {
    useGitStore.getState().setCommitMessage('   ');

    const oid = await useGitStore.getState().commitChanges();

    expect(oid).toBeNull();
    expect(useGitStore.getState().error).toBe('Сообщение коммита не может быть пустым');
    expect(vi.mocked(invoke)).not.toHaveBeenCalled();
  });

  // TASK-028: Commit Graph & Branch Navigator Store Tests
  it('loads commit graph with pagination', async () => {
    const mockPage = {
      nodes: [
        {
          sha: 'a1b2c3d4e5f6',
          shortSha: 'a1b2c3d',
          parents: [],
          authorName: 'Alex Developer',
          authorEmail: 'alex@localghost.dev',
          authorTimestamp: 1700000000,
          summary: 'feat(core): initial commit',
          branchLabels: ['main', 'HEAD'],
          tagLabels: ['v0.1.0'],
          isHead: true,
          laneIndex: 0,
          passesThrough: [],
        },
      ],
      totalCount: 1,
      hasMore: false,
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockPage);

    const result = await useGitStore.getState().loadCommitGraph('/workspace/app', 50, 0);

    expect(result).toEqual(mockPage);
    expect(useGitStore.getState().graphNodes).toHaveLength(1);
    expect(useGitStore.getState().isGraphLoading).toBe(false);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_get_commit_graph', {
      projectId: '/workspace/app',
      maxCount: 50,
      skip: 0,
    });
  });

  it('selects commit and loads commit details', async () => {
    const mockDetails = {
      sha: 'a1b2c3d4e5f6',
      message: 'feat(core): initial commit\n\n- Description',
      author: 'Alex Developer <alex@localghost.dev>',
      timestamp: 1700000000,
      files: [
        {
          path: 'src/main.rs',
          status: 'added',
          additions: 20,
          deletions: 0,
        },
      ],
      stats: [20, 0] as [number, number],
    };

    vi.mocked(invoke).mockResolvedValueOnce(mockDetails);

    const details = await useGitStore.getState().selectCommit('a1b2c3d4e5f6', '/workspace/app');

    expect(details).toEqual(mockDetails);
    expect(useGitStore.getState().selectedCommitSha).toBe('a1b2c3d4e5f6');
    expect(useGitStore.getState().selectedCommitDetails).toEqual(mockDetails);
  });

  it('loads branches list with ahead/behind counts and syncs local branches and currentBranch', async () => {
    const mockBranches = [
      {
        name: 'my-two',
        isRemote: false,
        isCurrentHead: true,
        tipSha: 'a1b2c3d4e5f6',
        aheadCount: 0,
        behindCount: 0,
      },
      {
        name: 'feature/auth',
        isRemote: false,
        isCurrentHead: false,
        tipSha: 'b2c3d4e5f6a1',
        aheadCount: 2,
        behindCount: 1,
      },
      {
        name: 'origin/main',
        isRemote: true,
        isCurrentHead: false,
        tipSha: 'c3d4e5f6a1b2',
        aheadCount: 0,
        behindCount: 0,
      },
    ];

    vi.mocked(invoke).mockResolvedValueOnce(mockBranches);

    const list = await useGitStore.getState().loadBranches('/workspace/app');

    expect(list).toEqual(mockBranches);
    expect(useGitStore.getState().branchesList).toHaveLength(3);
    expect(useGitStore.getState().branches).toEqual(['my-two', 'feature/auth']);
    expect(useGitStore.getState().currentBranch).toBe('my-two');
  });

  it('creates new branch with sanitization and refreshes branches list and graph', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_git_create_branch
      .mockResolvedValueOnce([
        {
          name: 'my-two',
          isRemote: false,
          isCurrentHead: true,
          tipSha: 'a1b2c3d4e5f6',
          aheadCount: 0,
          behindCount: 0,
        },
        {
          name: 'feature-new-test',
          isRemote: false,
          isCurrentHead: false,
          tipSha: 'a1b2c3d4e5f6',
          aheadCount: 0,
          behindCount: 0,
        },
      ]) // cmd_git_get_branches
      .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
      .mockResolvedValueOnce({
        currentBranch: 'my-two',
        branches: ['my-two', 'feature-new-test'],
        dirtyCount: 0,
        commits: [],
      }); // cmd_git_get_branches_info

    const success = await useGitStore
      .getState()
      .createNewBranch('feature new test', 'a1b2c3d4e5f6', '/workspace/app');

    expect(success).toBe(true);
    expect(useGitStore.getState().currentBranch).toBe('my-two');
    expect(useGitStore.getState().branches).toEqual(['my-two', 'feature-new-test']);
    expect(useGitStore.getState().branchesList).toHaveLength(2);
    expect(useGitStore.getState().lastActionMessage).toContain(
      "Ветка 'feature-new-test' успешно создана",
    );
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_create_branch', {
      projectId: '/workspace/app',
      branchName: 'feature-new-test',
      targetSha: 'a1b2c3d4e5f6',
    });
  });

  it('deletes branch and refreshes branches list and graph', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_git_delete_branch
      .mockResolvedValueOnce([]) // cmd_git_get_branches
      .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
      .mockResolvedValueOnce({
        currentBranch: 'main',
        branches: ['main'],
        dirtyCount: 0,
        commits: [],
      }); // cmd_git_get_branches_info

    const success = await useGitStore.getState().deleteBranch('feature/obsolete', '/workspace/app');

    expect(success).toBe(true);
    expect(useGitStore.getState().lastActionMessage).toContain(
      "Ветка 'feature/obsolete' успешно удалена",
    );
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_delete_branch', {
      projectId: '/workspace/app',
      branchName: 'feature/obsolete',
      force: false,
    });
  });

  it('adds remote, refreshes remotes list and updates repository status', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_git_add_remote
      .mockResolvedValueOnce([
        {
          name: 'origin',
          url: 'https://github.com/org/repo.git',
          isGithub: true,
        },
      ]) // cmd_git_get_remotes
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      }); // cmd_git_get_status

    const success = await useGitStore
      .getState()
      .addRemote('origin', 'https://github.com/org/repo.git', '/workspace/app');

    expect(success).toBe(true);
    expect(useGitStore.getState().lastActionMessage).toContain('успешно подключен');
    expect(useGitStore.getState().remotes).toEqual([
      {
        name: 'origin',
        url: 'https://github.com/org/repo.git',
        isGithub: true,
      },
    ]);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_add_remote', {
      projectId: '/workspace/app',
      name: 'origin',
      url: 'https://github.com/org/repo.git',
    });
  });

  it('loads and removes remotes cleanly', async () => {
    vi.mocked(invoke).mockResolvedValueOnce([
      { name: 'origin', url: 'https://github.com/org/repo.git', isGithub: true },
    ]);

    const loaded = await useGitStore.getState().loadRemotes('/workspace/app');
    expect(loaded).toHaveLength(1);
    expect(useGitStore.getState().remotes[0].isGithub).toBe(true);

    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_git_remove_remote
      .mockResolvedValueOnce([]) // cmd_git_get_remotes
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      }); // cmd_git_get_status

    const removed = await useGitStore.getState().removeRemote('origin', '/workspace/app');
    expect(removed).toBe(true);
    expect(useGitStore.getState().remotes).toEqual([]);
    expect(useGitStore.getState().lastActionMessage).toContain('отключен');
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_remove_remote', {
      projectId: '/workspace/app',
      name: 'origin',
    });
  });

  it('checks out ref and refreshes branches, graph, repo status and git info', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(undefined) // cmd_git_checkout
      .mockResolvedValueOnce([
        {
          name: 'feature/test',
          isRemote: false,
          isCurrentHead: true,
          tipSha: 'abc123',
          aheadCount: 0,
          behindCount: 0,
        },
        {
          name: 'my-two',
          isRemote: false,
          isCurrentHead: false,
          tipSha: 'def456',
          aheadCount: 0,
          behindCount: 0,
        },
      ]) // cmd_git_get_branches
      .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
      .mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'feature/test',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      }) // cmd_git_get_status
      .mockResolvedValueOnce({
        currentBranch: 'feature/test',
        branches: ['feature/test', 'my-two'],
        dirtyCount: 0,
        commits: [],
      }); // cmd_git_get_branches_info

    const success = await useGitStore.getState().checkoutRef('feature/test', '/workspace/app');

    expect(success).toBe(true);
    expect(useGitStore.getState().currentBranch).toBe('feature/test');
    expect(useGitStore.getState().branches).toEqual(['feature/test', 'my-two']);
    expect(useGitStore.getState().branchesList).toHaveLength(2);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_checkout', {
      projectId: '/workspace/app',
      refName: 'feature/test',
    });
  });

  it('explains commit with AI', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(
      'Коммит a1b2c3d внедряет инициализацию репозитория и базовую архитектуру ядра.',
    );

    const explanation = await useGitStore
      .getState()
      .explainCommitWithAi('a1b2c3d4e5f6', '/workspace/app');

    expect(explanation).toContain('внедряет инициализацию');
    expect(useGitStore.getState().aiExplanation).toContain('внедряет инициализацию');
    expect(useGitStore.getState().isExplaining).toBe(false);
  });

  it('toggles full graph modal and updates search query', () => {
    useGitStore.getState().setFullGraphModalOpen(true);
    expect(useGitStore.getState().isFullGraphModalOpen).toBe(true);

    useGitStore.getState().setGraphSearchQuery('fix(auth)');
    expect(useGitStore.getState().graphSearchQuery).toBe('fix(auth)');
  });

  describe('TASK-029 3-Way Merge Conflict Resolver', () => {
    it('merges branch cleanly without conflicts', async () => {
      vi.mocked(invoke)
        .mockResolvedValueOnce({
          success: true,
          hasConflicts: false,
          conflictedFiles: [],
          message: 'Слияние ветки feature успешно завершено',
          commitSha: 'c0ffee123456',
        }) // cmd_git_merge_branch
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: null,
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        }) // cmd_git_get_status
        .mockResolvedValueOnce([]) // cmd_git_get_branches
        .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
        .mockResolvedValueOnce({
          currentBranch: 'main',
          branches: ['main', 'feature'],
          dirtyCount: 0,
          commits: [],
        }); // cmd_git_get_branches_info

      const result = await useGitStore.getState().mergeBranch('feature', '/workspace');

      expect(result).not.toBeNull();
      expect(result?.hasConflicts).toBe(false);
      expect(useGitStore.getState().isMergeModalOpen).toBe(false);
      expect(useGitStore.getState().lastActionMessage).toContain('успешно завершено');
    });

    it('merges branch with conflicts and opens 3-way modal', async () => {
      vi.mocked(invoke)
        .mockResolvedValueOnce({
          success: false,
          hasConflicts: true,
          conflictedFiles: ['src/lib.rs'],
          message: 'Обнаружены конфликты слияния в 1 файлах',
          commitSha: null,
        }) // cmd_git_merge_branch
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: null,
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [
            {
              path: 'src/lib.rs',
              status: 'conflicted',
              isStaged: false,
              oldPath: null,
              linesAdded: 0,
              linesDeleted: 0,
            },
          ],
          untrackedFiles: [],
        }) // cmd_git_get_status
        .mockResolvedValueOnce([]) // cmd_git_get_branches
        .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
        .mockResolvedValueOnce({
          currentBranch: 'main',
          branches: ['main', 'feature'],
          dirtyCount: 1,
          commits: [],
        }) // cmd_git_get_branches_info
        .mockResolvedValueOnce({
          filePath: 'src/lib.rs',
          baseContent: 'base fn',
          oursContent: 'ours fn',
          theirsContent: 'theirs fn',
          workingContent: '<<<<<<< HEAD\nours fn\n=======\ntheirs fn\n>>>>>>> incoming',
          hunks: [
            {
              hunkId: 0,
              baseText: 'base fn',
              oursText: 'ours fn',
              theirsText: 'theirs fn',
              startLineOurs: 1,
              startLineTheirs: 1,
              resolvedText: null,
              isResolved: false,
            },
          ],
          totalConflicts: 1,
          remainingConflicts: 1,
        }); // cmd_git_get_conflict_data

      const result = await useGitStore.getState().mergeBranch('feature', '/workspace');

      expect(result?.hasConflicts).toBe(true);
      expect(useGitStore.getState().isMergeModalOpen).toBe(true);
      expect(useGitStore.getState().activeConflictFile).toBe('src/lib.rs');
      expect(useGitStore.getState().conflictData?.hunks).toHaveLength(1);
    });

    it('loads conflict data directly', async () => {
      vi.mocked(invoke).mockResolvedValueOnce({
        filePath: 'src/main.rs',
        baseContent: 'old',
        oursContent: 'ours',
        theirsContent: 'theirs',
        totalConflicts: 0,
        remainingConflicts: 0,
        hunks: [],
      });

      const data = await useGitStore.getState().loadConflictData('src/main.rs', '/workspace');

      expect(data?.filePath).toBe('src/main.rs');
      expect(useGitStore.getState().conflictData?.filePath).toBe('src/main.rs');
      expect(useGitStore.getState().activeConflictFile).toBe('src/main.rs');
    });

    it('resolves conflict choice for a hunk', async () => {
      vi.mocked(invoke).mockResolvedValueOnce({
        filePath: 'src/main.rs',
        baseContent: '',
        oursContent: 'ours',
        theirsContent: 'theirs',
        totalConflicts: 1,
        remainingConflicts: 0,
        hunks: [
          {
            hunkId: 0,
            baseText: '',
            oursText: 'ours',
            theirsText: 'theirs',
            startLineOurs: 1,
            startLineTheirs: 1,
            resolvedText: 'ours',
            isResolved: true,
          },
        ],
      });

      const updated = await useGitStore
        .getState()
        .resolveConflictChoice('src/main.rs', 0, 'ours', '/workspace');

      expect(updated?.hunks[0].resolvedText).toBe('ours');
      expect(updated?.hunks[0].isResolved).toBe(true);
      expect(useGitStore.getState().conflictData?.hunks[0].resolvedText).toBe('ours');
    });

    it('synthesizes conflict resolution via AI', async () => {
      vi.mocked(invoke)
        .mockResolvedValueOnce({
          hunkId: 0,
          synthesizedCode: 'pub fn combined() {}',
          explanation: 'Семантически объединены реализации обеих веток',
          confidenceScore: 0.95,
        })
        .mockResolvedValueOnce({
          filePath: 'src/main.rs',
          baseContent: '',
          oursContent: 'ours',
          theirsContent: 'theirs',
          totalConflicts: 0,
          remainingConflicts: 0,
          hunks: [],
        });

      const res = await useGitStore
        .getState()
        .aiResolveConflict('src/main.rs', 0, null, '/workspace');

      expect(res?.synthesizedCode).toBe('pub fn combined() {}');
      expect(res?.confidenceScore).toBe(0.95);
      expect(useGitStore.getState().aiConflictResolution?.explanation).toContain(
        'объединены реализации',
      );
    });

    it('runs merge test verification', async () => {
      vi.mocked(invoke).mockResolvedValueOnce({
        passed: true,
        totalTests: 42,
        passedTests: 42,
        failedTests: 0,
        outputLog: 'All tests passed',
      });

      const ver = await useGitStore.getState().runMergeTests(null, '/workspace');

      expect(ver?.passed).toBe(true);
      expect(ver?.totalTests).toBe(42);
      expect(useGitStore.getState().mergeVerification?.passed).toBe(true);
    });

    it('completes conflict resolution and closes modal when all resolved', async () => {
      useGitStore.setState({
        isMergeModalOpen: true,
        conflictedFiles: [
          {
            path: 'src/main.rs',
            status: 'conflicted',
            isStaged: false,
            oldPath: null,
            linesAdded: 0,
            linesDeleted: 0,
          },
        ],
      });

      vi.mocked(invoke)
        .mockResolvedValueOnce(undefined) // cmd_git_complete_conflict_resolution
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: null,
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        });

      const done = await useGitStore
        .getState()
        .completeConflictResolution('src/main.rs', '/workspace');

      expect(done).toBe(true);
      expect(useGitStore.getState().isMergeModalOpen).toBe(false);
      expect(useGitStore.getState().conflictedFiles).toHaveLength(0);
    });

    it('aborts merge and restores clean state', async () => {
      useGitStore.setState({
        isMergeModalOpen: true,
        activeConflictFile: 'src/main.rs',
      });

      vi.mocked(invoke)
        .mockResolvedValueOnce(undefined) // cmd_git_abort_merge
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: null,
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        });

      const aborted = await useGitStore.getState().abortMerge('/workspace');

      expect(aborted).toBe(true);
      expect(useGitStore.getState().isMergeModalOpen).toBe(false);
      expect(useGitStore.getState().activeConflictFile).toBeNull();
      expect(useGitStore.getState().lastActionMessage).toContain('отменено');
    });
  });

  describe('TASK-030: Pre-Commit Secret Shield & Remote Sync Gateway', () => {
    it('scans staged secrets and saves result', async () => {
      vi.mocked(invoke).mockResolvedValueOnce({
        isAllowed: true,
        violations: [],
        scanTimeMicros: 4200,
      });

      const result = await useGitStore.getState().scanStagedSecrets('/project');

      expect(result.isAllowed).toBe(true);
      expect(result.violations).toHaveLength(0);
      expect(useGitStore.getState().isSecretAlertModalOpen).toBe(false);
      expect(useGitStore.getState().secretScanResult).toEqual(result);
    });

    it('blocks commit when secrets are detected and opens alert modal', async () => {
      useGitStore.setState({ commitMessage: 'feat: add config' });

      vi.mocked(invoke).mockResolvedValueOnce({
        isAllowed: false,
        violations: [
          {
            filePath: 'src/config.ts',
            lineNumber: 14,
            secretType: 'OpenAI API Key',
            maskedSnippet: 'sk-p****...****123',
            entropyScore: 4.82,
            suggestion: 'Удалите ключ API',
          },
        ],
        scanTimeMicros: 3500,
      });

      const commitOid = await useGitStore.getState().commitChanges(undefined, false, '/project');

      expect(commitOid).toBeNull();
      expect(useGitStore.getState().isSecretAlertModalOpen).toBe(true);
      expect(useGitStore.getState().error).toContain('Коммит заблокирован Secret Shield');
      // Verified that cmd_git_commit was NOT called
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(invoke).toHaveBeenCalledWith('cmd_shield_scan_staged_diff', { projectId: '/project' });
    });

    it('proceeds with commit when secrets scan is clean', async () => {
      useGitStore.setState({ commitMessage: 'feat: clean commit' });

      vi.mocked(invoke)
        .mockResolvedValueOnce({
          isAllowed: true,
          violations: [],
          scanTimeMicros: 2100,
        }) // scanStagedSecrets
        .mockResolvedValueOnce('a1b2c3d4e5f6') // cmd_git_commit
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: 'a1b2c3d4e5f6',
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        }); // loadRepoStatus

      const commitOid = await useGitStore.getState().commitChanges(undefined, false, '/project');

      expect(commitOid).toBe('a1b2c3d4e5f6');
      expect(useGitStore.getState().isSecretAlertModalOpen).toBe(false);
      expect(useGitStore.getState().lastActionMessage).toContain(
        'Коммит успешно зафиксирован: a1b2c3d',
      );
    });

    it('prepares remote sync and opens confirmation modal', async () => {
      vi.mocked(invoke).mockResolvedValueOnce({
        remoteName: 'origin',
        remoteUrl: 'https://github.com/user/localghost.git',
        targetBranch: 'main',
        outgoingCommitsCount: 3,
        payloadBytesEstimate: 3072,
      });

      const confirmation = await useGitStore.getState().prepareRemoteSync('push', '/project');

      expect(confirmation).not.toBeNull();
      expect(confirmation?.targetBranch).toBe('main');
      expect(useGitStore.getState().isSyncConfirmModalOpen).toBe(true);
      expect(useGitStore.getState().syncOperationType).toBe('push');
      expect(useGitStore.getState().pendingSyncConfirmation).toEqual(confirmation);
    });

    it('confirms and executes sync with air-gapped status', async () => {
      useGitStore.setState({
        isSyncConfirmModalOpen: true,
        syncOperationType: 'push',
        pendingSyncConfirmation: {
          remoteName: 'origin',
          remoteUrl: 'https://github.com/user/repo.git',
          targetBranch: 'main',
          outgoingCommitsCount: 1,
          payloadBytesEstimate: 1024,
        },
      });

      vi.mocked(invoke)
        .mockResolvedValueOnce({
          success: true,
          operation: 'push',
          transferredBytes: 1536,
          errorMessage: null,
        }) // cmd_shield_execute_remote_sync
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: null,
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        }); // loadRepoStatus

      const result = await useGitStore.getState().confirmAndExecuteSync('/project');

      expect(result?.success).toBe(true);
      expect(result?.transferredBytes).toBe(1536);
      expect(useGitStore.getState().isSyncConfirmModalOpen).toBe(false);
      expect(useGitStore.getState().pendingSyncConfirmation).toBeNull();
      expect(useGitStore.getState().lastActionMessage).toContain('100% Air-Gapped');
    });

    it('cancels remote sync with zero external bytes', () => {
      useGitStore.setState({
        isSyncConfirmModalOpen: true,
        syncOperationType: 'pull',
        pendingSyncConfirmation: {
          remoteName: 'origin',
          remoteUrl: 'https://github.com/user/repo.git',
          targetBranch: 'main',
          outgoingCommitsCount: 0,
          payloadBytesEstimate: 1024,
        },
      });

      useGitStore.getState().cancelRemoteSync();

      expect(useGitStore.getState().isSyncConfirmModalOpen).toBe(false);
      expect(useGitStore.getState().pendingSyncConfirmation).toBeNull();
      expect(useGitStore.getState().lastActionMessage).toContain('0 байт');
    });

    it('supports push_all preparation, intercepts PRE_PUSH_SECRET_LEAK, and refreshes branches/remotes on confirm', async () => {
      vi.mocked(invoke).mockResolvedValueOnce({
        remoteName: 'origin',
        remoteUrl: 'https://github.com/user/repo.git',
        targetBranch: 'main',
        outgoingCommitsCount: 4,
        payloadBytesEstimate: 4096,
        isGithub: true,
        branchesToPush: ['main', 'feature/ui'],
        setsUpstream: true,
      });

      const prepAll = await useGitStore.getState().prepareRemoteSync('push_all', '/project');
      expect(prepAll?.branchesToPush).toEqual(['main', 'feature/ui']);
      expect(useGitStore.getState().syncOperationType).toBe('push_all');
      expect(useGitStore.getState().isSyncConfirmModalOpen).toBe(true);

      // Confirm and verify full synchronization refresh (status, branches, graph, info, remotes)
      vi.mocked(invoke)
        .mockResolvedValueOnce({
          success: true,
          operation: 'push_all',
          transferredBytes: 2048,
          errorMessage: null,
        }) // cmd_shield_execute_remote_sync
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: 'abc123',
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        }) // cmd_git_get_status
        .mockResolvedValueOnce([
          {
            name: 'main',
            isRemote: false,
            isCurrentHead: true,
            tipSha: 'abc123',
            aheadCount: 0,
            behindCount: 0,
          },
        ]) // cmd_git_get_branches
        .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
        .mockResolvedValueOnce({
          currentBranch: 'main',
          branches: ['main', 'feature/ui'],
          dirtyCount: 0,
          commits: [],
        }) // cmd_git_get_branches_info
        .mockResolvedValueOnce([
          { name: 'origin', url: 'https://github.com/user/repo.git', isGithub: true },
        ]); // cmd_git_get_remotes

      const execRes = await useGitStore.getState().confirmAndExecuteSync('/project');
      expect(execRes?.operation).toBe('push_all');
      expect(useGitStore.getState().lastActionMessage).toContain('push_all');
      expect(useGitStore.getState().remotes).toHaveLength(1);
      expect(useGitStore.getState().branchesList).toHaveLength(1);

      // Verify PRE_PUSH_SECRET_LEAK sets error directly and does NOT open AddRemoteModal
      vi.mocked(invoke).mockRejectedValueOnce(
        new Error(
          'PRE_PUSH_SECRET_LEAK: Обнаружен секрет перед отправкой в удаленный репозиторий (GitHub Personal Access Token в remote.ts:1)',
        ),
      );

      const blocked = await useGitStore.getState().prepareRemoteSync('push', '/project');
      expect(blocked).toBeNull();
      expect(useGitStore.getState().isAddRemoteModalOpen).toBe(false);
      expect(useGitStore.getState().isSyncConfirmModalOpen).toBe(false);
      expect(useGitStore.getState().error).toContain('PRE_PUSH_SECRET_LEAK');

      // Closing AddRemoteModal when SyncConfirmModal is not open clears syncOperationType
      useGitStore.setState({
        isAddRemoteModalOpen: true,
        isSyncConfirmModalOpen: false,
        syncOperationType: 'push_all',
      });
      useGitStore.getState().setAddRemoteModalOpen(false);
      expect(useGitStore.getState().syncOperationType).toBeNull();
    });
  });

  describe('Branch synchronization, race guards and pure selectors', () => {
    it('resets branchesList, branches, commits and currentBranch on fetchGitInfo error', async () => {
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
        ],
        commits: [
          {
            hash: 'abc',
            shortHash: 'abc',
            message: 'init',
            author: 'Dev',
            date: 'now',
          },
        ],
      });

      vi.mocked(invoke).mockRejectedValueOnce(new Error('Not a git repo'));
      await useGitStore.getState().fetchGitInfo('/not-a-repo');

      const state = useGitStore.getState();
      expect(state.isRepo).toBe(false);
      expect(state.currentBranch).toBe('');
      expect(state.branches).toEqual([]);
      expect(state.branchesList).toEqual([]);
      expect(state.commits).toEqual([]);
      expect(state.error).toContain('Not a git repo');
    });

    it('resets branches and commits on !isRepo in loadRepoStatus, and sets HEAD on isDetachedHead', async () => {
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
        ],
      });

      vi.mocked(invoke).mockResolvedValueOnce({
        isRepo: false,
        currentBranch: null,
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      });

      await useGitStore.getState().loadRepoStatus('/empty');
      expect(useGitStore.getState().isRepo).toBe(false);
      expect(useGitStore.getState().currentBranch).toBe('');
      expect(useGitStore.getState().branches).toEqual([]);
      expect(useGitStore.getState().branchesList).toEqual([]);
      expect(useGitStore.getState().commits).toEqual([]);

      vi.mocked(invoke).mockResolvedValueOnce({
        isRepo: true,
        currentBranch: 'abc1234',
        isDetachedHead: true,
        headCommitSha: 'abc1234',
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      });

      await useGitStore.getState().loadRepoStatus('/repo');
      expect(useGitStore.getState().isRepo).toBe(true);
      expect(useGitStore.getState().currentBranch).toBe('HEAD');
    });

    it('keeps isLoading true until all parallel fetchGitInfo and loadRepoStatus promises settle', async () => {
      let resolveInfo!: (value: unknown) => void;
      let resolveStatus!: (value: unknown) => void;
      const infoPromise = new Promise((res) => {
        resolveInfo = res;
      });
      const statusPromise = new Promise((res) => {
        resolveStatus = res;
      });

      vi.mocked(invoke).mockImplementation((cmd) => {
        if (cmd === 'cmd_git_get_branches_info') return infoPromise;
        if (cmd === 'cmd_git_get_status') return statusPromise;
        return Promise.resolve(null);
      });

      const p1 = useGitStore.getState().fetchGitInfo('/proj');
      const p2 = useGitStore.getState().loadRepoStatus('/proj');
      expect(useGitStore.getState().isLoading).toBe(true);

      resolveInfo({
        currentBranch: 'my-two',
        branches: ['my-two'],
        dirtyCount: 0,
        commits: [],
      });
      await p1;
      expect(useGitStore.getState().isLoading).toBe(true);

      resolveStatus({
        isRepo: true,
        currentBranch: 'my-two',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      });
      await p2;
      expect(useGitStore.getState().isLoading).toBe(false);
    });

    it('createAndCheckoutBranch creates and checks out branch, ignoring empty input', async () => {
      const emptyOk = await useGitStore.getState().createAndCheckoutBranch('   ', '/workspace');
      expect(emptyOk).toBe(false);
      expect(vi.mocked(invoke)).not.toHaveBeenCalled();

      vi.mocked(invoke)
        .mockResolvedValueOnce(undefined) // cmd_git_create_branch
        .mockResolvedValueOnce([]) // cmd_git_get_branches
        .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
        .mockResolvedValueOnce({
          currentBranch: 'my-two',
          branches: ['my-two', 'feat-new'],
          dirtyCount: 0,
          commits: [],
        }) // cmd_git_get_branches_info
        .mockResolvedValueOnce(undefined) // cmd_git_checkout
        .mockResolvedValueOnce([
          {
            name: 'feat-new',
            isRemote: false,
            isCurrentHead: true,
            tipSha: 'abc',
            aheadCount: 0,
            behindCount: 0,
          },
          {
            name: 'my-two',
            isRemote: false,
            isCurrentHead: false,
            tipSha: 'abc',
            aheadCount: 0,
            behindCount: 0,
          },
        ]) // cmd_git_get_branches
        .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'feat-new',
          isDetachedHead: false,
          headCommitSha: 'abc',
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        }) // cmd_git_get_status
        .mockResolvedValueOnce({
          currentBranch: 'feat-new',
          branches: ['feat-new', 'my-two'],
          dirtyCount: 0,
          commits: [],
        }); // cmd_git_get_branches_info

      const ok = await useGitStore.getState().createAndCheckoutBranch(' feat new ', '/workspace');
      expect(ok).toBe(true);
      expect(useGitStore.getState().currentBranch).toBe('feat-new');
      expect(useGitStore.getState().branches).toEqual(['feat-new', 'my-two']);
    });

    it('getLocalBranchNames and getMergeCandidateBranches filter remote and current branches', () => {
      const list = [
        {
          name: 'my-two',
          isRemote: false,
          isCurrentHead: true,
          tipSha: 'a',
          aheadCount: 0,
          behindCount: 0,
        },
        {
          name: 'feature/x',
          isRemote: false,
          isCurrentHead: false,
          tipSha: 'b',
          aheadCount: 0,
          behindCount: 0,
        },
        {
          name: 'origin/main',
          isRemote: true,
          isCurrentHead: false,
          tipSha: 'c',
          aheadCount: 0,
          behindCount: 0,
        },
      ];
      expect(getLocalBranchNames(list, ['stale-main'])).toEqual(['my-two', 'feature/x']);
      expect(getLocalBranchNames([], ['fallback-branch'])).toEqual(['fallback-branch']);
      expect(getMergeCandidateBranches(list, ['stale-main'], 'my-two')).toEqual(['feature/x']);
    });

    it('initAndPublishToGithub validates empty remoteUrl without calling invoke', async () => {
      const ok = await useGitStore.getState().initAndPublishToGithub({
        remoteUrl: '   ',
        projectPath: '/projects/demo',
      });

      expect(ok).toBe(false);
      expect(useGitStore.getState().error).toBe('Укажите URL репозитория GitHub');
      expect(vi.mocked(invoke)).not.toHaveBeenCalled();
    });

    it('initAndPublishToGithub runs full cycle: init -> stage -> commit -> addRemote -> prepareRemoteSync', async () => {
      const cleanStatus = {
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: 'abc1234',
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      };

      vi.mocked(invoke)
        .mockResolvedValueOnce(undefined) // cmd_git_init_repository
        .mockResolvedValueOnce({
          ...cleanStatus,
          headCommitSha: null,
          untrackedFiles: [
            {
              path: 'README.md',
              status: 'untracked',
              isStaged: false,
              linesAdded: 3,
              linesDeleted: 0,
            },
          ],
        }) // cmd_git_get_status (initRepository)
        .mockResolvedValueOnce([]) // cmd_git_get_branches
        .mockResolvedValueOnce({
          currentBranch: 'main',
          branches: ['main'],
          dirtyCount: 1,
          commits: [],
        }) // cmd_git_get_branches_info
        .mockResolvedValueOnce(undefined) // cmd_git_stage_paths
        .mockResolvedValueOnce({
          ...cleanStatus,
          headCommitSha: null,
          stagedFiles: [
            {
              path: 'README.md',
              status: 'added',
              isStaged: true,
              linesAdded: 3,
              linesDeleted: 0,
            },
          ],
        }) // cmd_git_get_status (stagePaths)
        .mockResolvedValueOnce({ isAllowed: true, violations: [], scanTimeMicros: 42 }) // cmd_shield_scan_staged_diff
        .mockResolvedValueOnce('abc1234567890') // cmd_git_commit
        .mockResolvedValueOnce(cleanStatus) // cmd_git_get_status (commitChanges)
        .mockResolvedValueOnce(undefined) // cmd_git_add_remote
        .mockResolvedValueOnce([
          { name: 'origin', url: 'https://github.com/user/demo.git', isGithub: true },
        ]) // cmd_git_get_remotes
        .mockResolvedValueOnce(cleanStatus) // cmd_git_get_status (addRemote)
        .mockResolvedValueOnce({
          operation: 'push',
          remoteName: 'origin',
          remoteUrl: 'https://github.com/user/demo.git',
          branchName: 'main',
          commitsCount: 1,
          estimatedBytes: 256,
          warningMessage: 'Будет отправлен 1 коммит',
        }); // cmd_shield_prepare_remote_sync

      const ok = await useGitStore.getState().initAndPublishToGithub({
        template: 'node',
        remoteUrl: ' https://github.com/user/demo.git ',
        projectPath: '/projects/demo',
      });

      expect(ok).toBe(true);
      expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_init_repository', {
        projectPath: '/projects/demo',
        template: 'node',
      });
      expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_stage_paths', {
        projectPath: '/projects/demo',
        paths: ['README.md'],
      });
      expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_commit', {
        projectId: '/projects/demo',
        message: 'chore: initial commit',
        amend: false,
      });
      expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_add_remote', {
        projectId: '/projects/demo',
        name: 'origin',
        url: 'https://github.com/user/demo.git',
      });
      expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_shield_prepare_remote_sync', {
        projectId: '/projects/demo',
        operation: 'push',
      });
      expect(useGitStore.getState().isSyncConfirmModalOpen).toBe(true);
    });

    it('initAndPublishToGithub stops before addRemote and prepareRemoteSync when Secret Shield blocks commit', async () => {
      vi.mocked(invoke)
        .mockResolvedValueOnce(undefined) // cmd_git_init_repository
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: null,
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [
            {
              path: '.env',
              status: 'untracked',
              isStaged: false,
              linesAdded: 1,
              linesDeleted: 0,
            },
          ],
        }) // cmd_git_get_status
        .mockResolvedValueOnce([]) // cmd_git_get_branches
        .mockResolvedValueOnce({
          currentBranch: 'main',
          branches: ['main'],
          dirtyCount: 1,
          commits: [],
        }) // cmd_git_get_branches_info
        .mockResolvedValueOnce(undefined) // cmd_git_stage_paths
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: null,
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [
            {
              path: '.env',
              status: 'added',
              isStaged: true,
              linesAdded: 1,
              linesDeleted: 0,
            },
          ],
          unstagedFiles: [],
          untrackedFiles: [],
        }) // cmd_git_get_status (stagePaths)
        .mockResolvedValueOnce({
          isAllowed: false,
          violations: [
            {
              ruleId: 'github-pat',
              secretType: 'GitHub PAT',
              filePath: '.env',
              lineNumber: 1,
              maskedValue: 'ghp_***',
              severity: 'critical',
            },
          ],
          scanTimeMicros: 55,
        }); // cmd_shield_scan_staged_diff

      const ok = await useGitStore.getState().initAndPublishToGithub({
        template: 'node',
        remoteUrl: 'https://github.com/user/demo.git',
        projectPath: '/projects/demo',
      });

      expect(ok).toBe(false);
      expect(useGitStore.getState().isSecretAlertModalOpen).toBe(true);
      expect(vi.mocked(invoke)).not.toHaveBeenCalledWith('cmd_git_commit', expect.anything());
      expect(vi.mocked(invoke)).not.toHaveBeenCalledWith('cmd_git_add_remote', expect.anything());
      expect(vi.mocked(invoke)).not.toHaveBeenCalledWith(
        'cmd_shield_prepare_remote_sync',
        expect.anything(),
      );
    });

    it('sets lastMergeReadyToPush on clean mergeBranch and resets on clearMessage', async () => {
      vi.mocked(invoke)
        .mockResolvedValueOnce({
          success: true,
          hasConflicts: false,
          conflictedFiles: [],
          commitSha: 'deadbeef',
          message: 'Ветка успешно объединена',
        }) // cmd_git_merge_branch
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: 'deadbeef',
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        }) // cmd_git_get_status
        .mockResolvedValueOnce([]) // cmd_git_get_branches
        .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
        .mockResolvedValueOnce({
          currentBranch: 'main',
          branches: ['main'],
          dirtyCount: 0,
          commits: [],
        }); // cmd_git_get_branches_info

      const res = await useGitStore.getState().mergeBranch('feature/a', '/workspace');
      expect(res?.success).toBe(true);
      expect(useGitStore.getState().lastMergeReadyToPush).toBe(true);

      useGitStore.getState().clearMessage();
      expect(useGitStore.getState().lastMergeReadyToPush).toBe(false);
    });

    it('sets lastMergeReadyToPush when completeConflictResolution resolves last conflict', async () => {
      useGitStore.setState({
        isMergeModalOpen: true,
        activeConflictFile: 'data.txt',
        conflictedFiles: [
          {
            path: 'data.txt',
            status: 'conflicted',
            isStaged: false,
            linesAdded: 1,
            linesDeleted: 1,
          },
        ],
      });

      vi.mocked(invoke)
        .mockResolvedValueOnce(undefined) // cmd_git_complete_conflict_resolution
        .mockResolvedValueOnce({
          isRepo: true,
          currentBranch: 'main',
          isDetachedHead: false,
          headCommitSha: 'merge123',
          hasIndexLock: false,
          lockOwnerPid: null,
          stagedFiles: [],
          unstagedFiles: [],
          untrackedFiles: [],
        }) // cmd_git_get_status
        .mockResolvedValueOnce([]) // cmd_git_get_branches
        .mockResolvedValueOnce({ nodes: [], totalCount: 0, hasMore: false }) // cmd_git_get_commit_graph
        .mockResolvedValueOnce({
          currentBranch: 'main',
          branches: ['main'],
          dirtyCount: 0,
          commits: [],
        }); // cmd_git_get_branches_info

      const ok = await useGitStore.getState().completeConflictResolution('data.txt', '/workspace');
      expect(ok).toBe(true);
      expect(useGitStore.getState().lastMergeReadyToPush).toBe(true);
      expect(useGitStore.getState().lastActionMessage).toContain('merge-коммит создан');
    });
  });
});
