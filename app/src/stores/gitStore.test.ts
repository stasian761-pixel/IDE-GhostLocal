import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGitStore } from './gitStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';

describe('gitStore (SCR-09 / Git Management)', () => {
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

  it('switches branch and refreshes info on checkoutBranch', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce('Ветка переключена на dev')
      .mockResolvedValueOnce({
        currentBranch: 'dev',
        branches: ['main', 'dev'],
        dirtyCount: 0,
        commits: [],
      });

    const success = await useGitStore.getState().checkoutBranch('dev', '/projects/demo');

    expect(success).toBe(true);
    expect(useGitStore.getState().currentBranch).toBe('dev');
    expect(useGitStore.getState().lastActionMessage).toBe('Ветка переключена на dev');
  });

  it('executes git pull/push/merge action', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce({
        success: true,
        message: 'Already up to date',
        action: 'pull',
      })
      .mockResolvedValueOnce({
        currentBranch: 'main',
        branches: ['main'],
        dirtyCount: 0,
        commits: [],
      });

    const res = await useGitStore.getState().executeGitAction('pull', undefined, '/projects/demo');

    expect(res?.success).toBe(true);
    expect(res?.message).toBe('Already up to date');
    expect(useGitStore.getState().lastActionMessage).toBe('Already up to date');
  });
});
