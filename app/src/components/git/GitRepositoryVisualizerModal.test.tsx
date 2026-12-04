import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { GitRepositoryVisualizerModal } from './GitRepositoryVisualizerModal';

describe('GitRepositoryVisualizerModal (TASK-028 / SCR-09 / Git Commit Graph UI)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitStore.getState().reset();
    useWorkspaceStore.setState({ projectPath: '/workspace/test-repo' });
  });

  it('renders nothing when isFullGraphModalOpen is false', () => {
    useGitStore.setState({ isFullGraphModalOpen: false });

    const { container } = render(<GitRepositoryVisualizerModal />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders 3-panel layout and loads branches and graph when open', () => {
    const loadGraphSpy = vi.fn();
    const loadBranchesSpy = vi.fn();

    useGitStore.setState({
      isFullGraphModalOpen: true,
      loadCommitGraph: loadGraphSpy,
      loadBranches: loadBranchesSpy,
      branchesList: [
        {
          name: 'main',
          isRemote: false,
          isCurrentHead: true,
          tipSha: 'a1b2c3d',
          aheadCount: 0,
          behindCount: 0,
        },
      ],
      graphNodes: [
        {
          sha: 'a1b2c3d4e5f6',
          shortSha: 'a1b2c3d',
          parents: [],
          authorName: 'Senior Coder',
          authorEmail: 'coder@localghost.dev',
          authorTimestamp: 1700000000,
          summary: 'feat(core): initial setup',
          branchLabels: ['main', 'HEAD'],
          tagLabels: [],
          isHead: true,
          laneIndex: 0,
          passesThrough: [],
        },
      ],
    });

    render(<GitRepositoryVisualizerModal />);

    expect(screen.getByRole('dialog', { name: 'Визуализатор истории Git' })).toBeInTheDocument();
    expect(screen.getByText('1 коммитов')).toBeInTheDocument();
    expect(screen.getByText('Ветки (1)')).toBeInTheDocument();
    expect(screen.getByText('feat(core): initial setup')).toBeInTheDocument();
    expect(screen.getByText('Senior Coder')).toBeInTheDocument();
    expect(screen.getByText('Детали коммита')).toBeInTheDocument();

    expect(loadBranchesSpy).toHaveBeenCalledWith('/workspace/test-repo');
    expect(loadGraphSpy).toHaveBeenCalledWith('/workspace/test-repo');
  });

  it('filters commits list based on search query', () => {
    useGitStore.setState({
      isFullGraphModalOpen: true,
      loadCommitGraph: vi.fn(),
      loadBranches: vi.fn(),
      graphNodes: [
        {
          sha: '111111111111',
          shortSha: '1111111',
          parents: [],
          authorName: 'Dev 1',
          authorEmail: 'dev1@test.com',
          authorTimestamp: 1700000000,
          summary: 'feat(auth): login logic',
          branchLabels: [],
          tagLabels: [],
          isHead: false,
          laneIndex: 0,
          passesThrough: [],
        },
        {
          sha: '222222222222',
          shortSha: '2222222',
          parents: [],
          authorName: 'Dev 2',
          authorEmail: 'dev2@test.com',
          authorTimestamp: 1700001000,
          summary: 'fix(ui): button margin',
          branchLabels: [],
          tagLabels: [],
          isHead: true,
          laneIndex: 0,
          passesThrough: [],
        },
      ],
    });

    render(<GitRepositoryVisualizerModal />);

    expect(screen.getByText('feat(auth): login logic')).toBeInTheDocument();
    expect(screen.getByText('fix(ui): button margin')).toBeInTheDocument();

    const searchInput = screen.getByRole('textbox', {
      name: 'Поиск по истории коммитов',
    });
    fireEvent.change(searchInput, { target: { value: 'auth' } });

    expect(screen.getByText('feat(auth): login logic')).toBeInTheDocument();
    expect(screen.queryByText('fix(ui): button margin')).not.toBeInTheDocument();
  });

  it('selects commit on click and displays commit details in inspector', () => {
    const selectCommitSpy = vi.fn();

    useGitStore.setState({
      isFullGraphModalOpen: true,
      loadCommitGraph: vi.fn(),
      loadBranches: vi.fn(),
      selectCommit: selectCommitSpy,
      graphNodes: [
        {
          sha: 'a1b2c3d4e5f6',
          shortSha: 'a1b2c3d',
          parents: [],
          authorName: 'Senior Coder',
          authorEmail: 'coder@localghost.dev',
          authorTimestamp: 1700000000,
          summary: 'feat: add git graph visualizer',
          branchLabels: [],
          tagLabels: [],
          isHead: true,
          laneIndex: 0,
          passesThrough: [],
        },
      ],
    });

    render(<GitRepositoryVisualizerModal />);

    const commitRow = screen.getByRole('button', {
      name: 'Выбрать коммит a1b2c3d',
    });
    fireEvent.click(commitRow);

    expect(selectCommitSpy).toHaveBeenCalledWith('a1b2c3d4e5f6', '/workspace/test-repo');
  });

  it('renders commit details, changed files, and AI explanation', async () => {
    const explainSpy = vi.fn();

    useGitStore.setState({
      isFullGraphModalOpen: true,
      loadCommitGraph: vi.fn(),
      loadBranches: vi.fn(),
      explainCommitWithAi: explainSpy,
      selectedCommitSha: 'a1b2c3d4e5f6',
      selectedCommitDetails: {
        sha: 'a1b2c3d4e5f67890abcdef',
        message:
          'feat(graph): implement interactive commit visualizer\n\n- Add 60 FPS Canvas rendering',
        author: 'Senior Coder <coder@localghost.dev>',
        timestamp: 1700000000,
        files: [
          {
            path: 'src/components/git/CommitGraphCanvas.tsx',
            status: 'added',
            additions: 120,
            deletions: 0,
          },
        ],
        stats: [120, 0],
      },
    });

    render(<GitRepositoryVisualizerModal />);

    expect(screen.getByText('a1b2c3d')).toBeInTheDocument();
    expect(screen.getByText('Senior Coder <coder@localghost.dev>')).toBeInTheDocument();
    expect(screen.getByText(/implement interactive commit visualizer/)).toBeInTheDocument();
    expect(screen.getByText('src/components/git/CommitGraphCanvas.tsx')).toBeInTheDocument();
    expect(screen.getByText('+120')).toBeInTheDocument();

    const aiBtn = screen.getByRole('button', {
      name: 'Получить AI объяснение коммита',
    });
    fireEvent.click(aiBtn);
    expect(explainSpy).toHaveBeenCalledWith('a1b2c3d4e5f67890abcdef', '/workspace/test-repo');
  });

  it('creates new branch from sidebar form', async () => {
    const createBranchSpy = vi.fn().mockResolvedValue(true);

    useGitStore.setState({
      isFullGraphModalOpen: true,
      loadCommitGraph: vi.fn(),
      loadBranches: vi.fn(),
      createNewBranch: createBranchSpy,
      branchesList: [],
    });

    render(<GitRepositoryVisualizerModal />);

    const openCreateBtn = screen.getByRole('button', {
      name: 'Создать новую ветку',
    });
    fireEvent.click(openCreateBtn);

    const branchInput = screen.getByRole('textbox', {
      name: 'Имя новой ветки',
    });
    fireEvent.change(branchInput, {
      target: { value: 'feature/vulkan-support' },
    });

    const submitBtn = screen.getByRole('button', { name: 'Создать' });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    expect(createBranchSpy).toHaveBeenCalledWith(
      'feature/vulkan-support',
      null,
      '/workspace/test-repo',
    );
  });

  it('checks out branch on click', () => {
    const checkoutSpy = vi.fn();

    useGitStore.setState({
      isFullGraphModalOpen: true,
      loadCommitGraph: vi.fn(),
      loadBranches: vi.fn(),
      checkoutRef: checkoutSpy,
      branchesList: [
        {
          name: 'feature/auth',
          isRemote: false,
          isCurrentHead: false,
          tipSha: 'b2c3d4e',
          aheadCount: 0,
          behindCount: 0,
        },
      ],
    });

    render(<GitRepositoryVisualizerModal />);

    const branchBtn = screen.getByRole('button', {
      name: 'Переключиться на ветку feature/auth',
    });
    fireEvent.click(branchBtn);

    expect(checkoutSpy).toHaveBeenCalledWith('feature/auth', '/workspace/test-repo');
  });

  it('closes modal on close button click and on Escape key press (A11y Rule 14)', () => {
    const setOpenSpy = vi.fn();

    useGitStore.setState({
      isFullGraphModalOpen: true,
      setFullGraphModalOpen: setOpenSpy,
      loadCommitGraph: vi.fn(),
      loadBranches: vi.fn(),
    });

    render(<GitRepositoryVisualizerModal />);

    const closeBtn = screen.getByRole('button', {
      name: 'Закрыть визуализатор (Esc)',
    });
    fireEvent.click(closeBtn);
    expect(setOpenSpy).toHaveBeenCalledWith(false);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(setOpenSpy).toHaveBeenCalledWith(false);

    // Test backdrop click
    const dialogBackdrop = screen.getByRole('dialog', {
      name: 'Визуализатор истории Git',
    });
    fireEvent.click(dialogBackdrop);
    expect(setOpenSpy).toHaveBeenCalledWith(false);
  });
});
