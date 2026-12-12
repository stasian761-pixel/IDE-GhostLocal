import '@testing-library/jest-dom/vitest';
import { invoke } from '@tauri-apps/api/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GitStatusEntry } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { ReviewChangesPanel } from './ReviewChangesPanel';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('./GitStagingPanel', () => ({
  GitStagingPanel: () => <div data-testid="git-staging-panel-mock">GitStagingPanel</div>,
}));

vi.mock('./GitInitWorkspaceView', () => ({
  GitInitWorkspaceView: () => <div data-testid="git-init-view-mock">GitInitWorkspaceView</div>,
}));

const mockedInvoke = vi.mocked(invoke);

function setupStore(overrides: {
  isRepo?: boolean;
  stagedFiles?: GitStatusEntry[];
  unstagedFiles?: GitStatusEntry[];
  untrackedFiles?: GitStatusEntry[];
}) {
  const stagePaths = vi.fn().mockResolvedValue(true);
  const unstagePaths = vi.fn().mockResolvedValue(true);
  const safeDiscardPath = vi.fn().mockResolvedValue('cp-1');
  const loadRepoStatus = vi.fn().mockResolvedValue(null);

  useAppStore.setState({ activeProjectPath: 'C:/TestRepo' });
  useWorkspaceStore.setState({ projectPath: 'C:/TestRepo' });
  useGitStore.setState({
    isRepo: overrides.isRepo ?? true,
    stagedFiles: overrides.stagedFiles ?? [],
    unstagedFiles: overrides.unstagedFiles ?? [],
    untrackedFiles: overrides.untrackedFiles ?? [],
    isLoading: false,
    reviewDiffStats: { additions: 0, deletions: 0 },
    loadRepoStatus,
    stagePaths,
    unstagePaths,
    safeDiscardPath,
  });

  return { stagePaths, unstagePaths, safeDiscardPath, loadRepoStatus };
}

describe('ReviewChangesPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders red removed lines, green added lines, +N -M totals, and syncs reviewDiffStats', async () => {
    setupStore({
      unstagedFiles: [
        {
          path: 'src/app.ts',
          status: 'modified',
          isStaged: false,
          linesAdded: 0,
          linesDeleted: 0,
        },
      ],
    });

    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'cmd_fs_read_file') {
        return { content: 'const a = 1;\nconst b = 42;\nconst c = 3;\n' };
      }
      if (cmd === 'cmd_git_get_file_head_content') {
        return 'const a = 1;\nconst b = 2;\n';
      }
      return null;
    });

    render(<ReviewChangesPanel />);

    await waitFor(() => {
      expect(screen.getByText('const b = 2;')).toBeInTheDocument();
      expect(screen.getByText('const b = 42;')).toBeInTheDocument();
      expect(screen.getByText('const c = 3;')).toBeInTheDocument();
    });

    const removedRow = screen.getByText('const b = 2;').closest('[data-diff-line-type]');
    const addedRow = screen.getByText('const b = 42;').closest('[data-diff-line-type]');
    expect(removedRow).toHaveAttribute('data-diff-line-type', 'removed');
    expect(addedRow).toHaveAttribute('data-diff-line-type', 'added');

    const summaryBadge = screen.getByTestId('review-summary-badge');
    expect(within(summaryBadge).getByText('+2')).toBeInTheDocument();
    expect(within(summaryBadge).getByText('-1')).toBeInTheDocument();
    expect(useGitStore.getState().reviewDiffStats).toEqual({ additions: 2, deletions: 1 });
  });

  it('calls stagePaths when clicking "Принять изменения" and shows "Принято ✓" once staged', async () => {
    const fileEntry: GitStatusEntry = {
      path: 'src/index.ts',
      status: 'modified',
      isStaged: false,
      linesAdded: 1,
      linesDeleted: 0,
    };

    const { stagePaths } = setupStore({ unstagedFiles: [fileEntry] });
    stagePaths.mockImplementation(async () => {
      useGitStore.setState({
        unstagedFiles: [],
        stagedFiles: [{ ...fileEntry, isStaged: true }],
      });
      return true;
    });

    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'cmd_fs_read_file') return { content: 'hello\nworld\n' };
      if (cmd === 'cmd_git_get_file_head_content') return 'hello\n';
      return null;
    });

    render(<ReviewChangesPanel />);

    const acceptBtn = await screen.findByRole('button', {
      name: 'Принять изменения в src/index.ts',
    });
    fireEvent.click(acceptBtn);

    expect(stagePaths).toHaveBeenCalledWith(['src/index.ts'], 'C:/TestRepo');
    await waitFor(() => {
      expect(screen.getByText('Принято ✓')).toBeInTheDocument();
      expect(screen.getByText('Вернуть в ревью')).toBeInTheDocument();
    });
  });

  it('calls stagePaths for all unstaged and untracked files on "Принять все"', async () => {
    const { stagePaths } = setupStore({
      unstagedFiles: [
        { path: 'src/a.ts', status: 'modified', isStaged: false, linesAdded: 1, linesDeleted: 0 },
      ],
      untrackedFiles: [
        {
          path: 'src/new.ts',
          status: 'untracked',
          isStaged: false,
          linesAdded: 2,
          linesDeleted: 0,
        },
      ],
    });

    mockedInvoke.mockResolvedValue({ content: 'export const x = 1;\n' });

    render(<ReviewChangesPanel />);

    const acceptAllBtn = screen.getByRole('button', {
      name: 'Принять все непринятые изменения',
    });
    fireEvent.click(acceptAllBtn);

    expect(stagePaths).toHaveBeenCalledWith(['src/a.ts', 'src/new.ts'], 'C:/TestRepo');
  });

  it('calls safeDiscardPath when clicking "Отклонить"', async () => {
    const { safeDiscardPath } = setupStore({
      unstagedFiles: [
        {
          path: 'src/discard.ts',
          status: 'modified',
          isStaged: false,
          linesAdded: 1,
          linesDeleted: 1,
        },
      ],
    });

    mockedInvoke.mockResolvedValue({ content: 'modified\n' });

    render(<ReviewChangesPanel />);

    const discardBtn = screen.getByRole('button', {
      name: 'Отклонить изменения в src/discard.ts',
    });
    fireEvent.click(discardBtn);

    expect(safeDiscardPath).toHaveBeenCalledWith('src/discard.ts', 'C:/TestRepo');
  });

  it('switches to Git / Коммит mode and renders GitStagingPanel', () => {
    setupStore({});
    render(<ReviewChangesPanel />);

    fireEvent.click(screen.getByRole('tab', { name: 'Git / Коммит' }));
    expect(screen.getByTestId('git-staging-panel-mock')).toBeInTheDocument();
  });

  it('renders clean empty state when there are no uncommitted changes', () => {
    setupStore({ isRepo: true, stagedFiles: [], unstagedFiles: [], untrackedFiles: [] });
    render(<ReviewChangesPanel />);

    expect(screen.getByText('Нет непринятых изменений в проекте')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Принять все непринятые изменения' })).toBeDisabled();
  });

  it('renders GitInitWorkspaceView when workspace is not a Git repository', () => {
    setupStore({ isRepo: false });
    render(<ReviewChangesPanel />);

    expect(screen.getByTestId('git-init-view-mock')).toBeInTheDocument();
  });
});
