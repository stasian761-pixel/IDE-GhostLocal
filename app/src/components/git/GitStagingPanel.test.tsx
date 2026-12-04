import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { GitStagingPanel } from './GitStagingPanel';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';

describe('GitStagingPanel (TASK-026 / SCR-09 / Git Native Manager UI)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitStore.getState().reset();
    useDiffViewerStore.getState().reset();
    useWorkspaceStore.setState({ projectPath: '/projects/demo-app' });
  });

  it('renders non-repo state when isRepo is false', () => {
    vi.mocked(invoke).mockResolvedValue({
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

    useGitStore.setState({
      isRepo: false,
      stagedFiles: [],
      unstagedFiles: [],
      untrackedFiles: [],
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    expect(screen.getByText('Git-репозиторий не обнаружен')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Инициализировать Git-репозиторий' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Выбор шаблона gitignore' })).toBeInTheDocument();
  });

  it('calls initRepository when clicking initialize repo button', () => {
    const initSpy = vi.fn();
    useGitStore.setState({
      isRepo: false,
      initRepository: initSpy,
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    const initBtn = screen.getByRole('button', {
      name: 'Инициализировать Git-репозиторий',
    });
    fireEvent.click(initBtn);

    expect(initSpy).toHaveBeenCalledWith('node', '/projects/demo-app');
  });

  it('calls initAndPublishToGithub when entering GitHub URL and clicking publish button', async () => {
    const publishSpy = vi.fn().mockResolvedValue(true);
    useGitStore.setState({
      isRepo: false,
      initAndPublishToGithub: publishSpy,
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    const publishBtn = screen.getByRole('button', {
      name: 'Инициализировать и перенести в GitHub',
    });
    expect(publishBtn).toBeDisabled();

    const urlInput = screen.getByRole('textbox', {
      name: 'URL репозитория GitHub для переноса',
    });
    fireEvent.change(urlInput, {
      target: { value: 'https://github.com/user/demo.git' },
    });
    expect(publishBtn).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(publishBtn);
    });

    expect(publishSpy).toHaveBeenCalledWith({
      template: 'node',
      remoteUrl: 'https://github.com/user/demo.git',
      projectPath: '/projects/demo-app',
    });
  });

  it('renders clean working tree state when repo has no changes', () => {
    useGitStore.setState({
      isRepo: true,
      currentBranch: 'feature/staging',
      stagedFiles: [],
      unstagedFiles: [],
      untrackedFiles: [],
      hasIndexLock: false,
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    expect(screen.getByText('feature/staging')).toBeInTheDocument();
    expect(screen.getByText('Нет незакоммиченных изменений')).toBeInTheDocument();
    expect(screen.getByText('Рабочая копия чиста')).toBeInTheDocument();
  });

  it('renders IndexLockBanner when hasIndexLock is true', () => {
    const unlockSpy = vi.fn();
    useGitStore.setState({
      isRepo: true,
      hasIndexLock: true,
      lockOwnerPid: 9876,
      unlockIndex: unlockSpy,
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    expect(screen.getByText(/Обнаружен замок \.git\/index\.lock/i)).toBeInTheDocument();
    expect(screen.getByText(/PID: 9876/i)).toBeInTheDocument();

    const unlockBtn = screen.getByRole('button', {
      name: 'Снять блокировку index.lock',
    });
    fireEvent.click(unlockBtn);

    expect(unlockSpy).toHaveBeenCalledWith(true, '/projects/demo-app');
  });

  it('renders staged, unstaged and untracked files with accordions and action buttons', () => {
    const stageSpy = vi.fn();
    const unstageSpy = vi.fn();
    const openFileSpy = vi.fn();
    useWorkspaceStore.setState({ openFile: openFileSpy });

    useGitStore.setState({
      isRepo: true,
      currentBranch: 'main',
      stagePaths: stageSpy,
      unstagePaths: unstageSpy,
      loadRepoStatus: vi.fn(),
      stagedFiles: [
        {
          path: 'src/lib.rs',
          status: 'modified',
          isStaged: true,
          linesAdded: 15,
          linesDeleted: 3,
        },
      ],
      unstagedFiles: [
        {
          path: 'src/main.rs',
          status: 'modified',
          isStaged: false,
          linesAdded: 4,
          linesDeleted: 1,
        },
      ],
      untrackedFiles: [
        {
          path: 'README.md',
          status: 'untracked',
          isStaged: false,
          linesAdded: 1,
          linesDeleted: 0,
        },
      ],
    });

    render(<GitStagingPanel />);

    expect(screen.getByText(/Подготовленные \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Изменения \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Неотслеживаемые \(1\)/i)).toBeInTheDocument();

    expect(screen.getByText('lib.rs')).toBeInTheDocument();
    expect(screen.getByText('main.rs')).toBeInTheDocument();
    expect(screen.getByText('README.md')).toBeInTheDocument();

    // Line diff count badges
    expect(screen.getByText('+15')).toBeInTheDocument();
    expect(screen.getByText('-3')).toBeInTheDocument();

    // Clicking unstage button for staged file
    const unstageBtn = screen.getByRole('button', {
      name: 'Отменить стейджинг src/lib.rs',
    });
    fireEvent.click(unstageBtn);
    expect(unstageSpy).toHaveBeenCalledWith(['src/lib.rs'], '/projects/demo-app');

    // Clicking stage button for unstaged file
    const stageBtn = screen.getByRole('button', {
      name: 'Стейджинг src/main.rs',
    });
    fireEvent.click(stageBtn);
    expect(stageSpy).toHaveBeenCalledWith(['src/main.rs'], '/projects/demo-app');

    // Keyboard Spacebar on file row opens diff
    const fileRowBtn = screen.getByRole('button', {
      name: 'Открыть дифф src/lib.rs',
    });
    fireEvent.keyDown(fileRowBtn, { key: ' ' });
    expect(openFileSpy).toHaveBeenCalledWith('src/lib.rs');
  });

  it('handles safe discard confirmation modal dialog', async () => {
    const safeDiscardSpy = vi.fn().mockResolvedValue('#CHK-001');

    useGitStore.setState({
      isRepo: true,
      currentBranch: 'main',
      safeDiscardPath: safeDiscardSpy,
      loadRepoStatus: vi.fn(),
      stagedFiles: [],
      unstagedFiles: [
        {
          path: 'src/corrupted.rs',
          status: 'modified',
          isStaged: false,
          linesAdded: 10,
          linesDeleted: 5,
        },
      ],
      untrackedFiles: [],
    });

    render(<GitStagingPanel />);

    const discardBtn = screen.getByRole('button', {
      name: 'Безопасный откат src/corrupted.rs',
    });
    fireEvent.click(discardBtn);

    // Modal appears
    expect(screen.getByText('Сбросить изменения?')).toBeInTheDocument();
    expect(screen.getByText('src/corrupted.rs')).toBeInTheDocument();
    expect(screen.getByText(/Будет автоматически создан защитный снимок/i)).toBeInTheDocument();

    // Confirm discard
    const confirmBtn = screen.getByRole('button', {
      name: 'Подтвердить безопасный откат',
    });
    await act(async () => {
      fireEvent.click(confirmBtn);
    });

    expect(safeDiscardSpy).toHaveBeenCalledWith('src/corrupted.rs', '/projects/demo-app');
  });

  it('closes safe discard dialog on cancel button click', () => {
    const safeDiscardSpy = vi.fn();

    useGitStore.setState({
      isRepo: true,
      safeDiscardPath: safeDiscardSpy,
      loadRepoStatus: vi.fn(),
      unstagedFiles: [
        {
          path: 'src/test.rs',
          status: 'modified',
          isStaged: false,
          linesAdded: 1,
          linesDeleted: 0,
        },
      ],
    });

    render(<GitStagingPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Безопасный откат src/test.rs' }));
    expect(screen.getByText('Сбросить изменения?')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Отмена отката' }));
    expect(screen.queryByText('Сбросить изменения?')).not.toBeInTheDocument();
    expect(safeDiscardSpy).not.toHaveBeenCalled();
  });

  it('closes safe discard dialog on Escape key press (A11y Rule 14)', () => {
    useGitStore.setState({
      isRepo: true,
      loadRepoStatus: vi.fn(),
      unstagedFiles: [
        {
          path: 'src/test.rs',
          status: 'modified',
          isStaged: false,
          linesAdded: 1,
          linesDeleted: 0,
        },
      ],
    });

    render(<GitStagingPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Безопасный откат src/test.rs' }));
    expect(screen.getByText('Сбросить изменения?')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Сбросить изменения?')).not.toBeInTheDocument();
  });

  it('closes safe discard dialog on backdrop click (A11y Rule 14)', () => {
    useGitStore.setState({
      isRepo: true,
      loadRepoStatus: vi.fn(),
      unstagedFiles: [
        {
          path: 'src/test.rs',
          status: 'modified',
          isStaged: false,
          linesAdded: 1,
          linesDeleted: 0,
        },
      ],
    });

    render(<GitStagingPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Безопасный откат src/test.rs' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog);
    expect(screen.queryByText('Сбросить изменения?')).not.toBeInTheDocument();
  });

  // TASK-027: Conventional Commits & AI Commit Generator UI Tests
  it('renders commit input section with 72-char counter and action controls', () => {
    useGitStore.setState({
      isRepo: true,
      stagedFiles: [
        {
          path: 'src/lib.rs',
          status: 'modified',
          isStaged: true,
          linesAdded: 5,
          linesDeleted: 1,
        },
      ],
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    expect(screen.getByText('Коммит изменений')).toBeInTheDocument();
    expect(screen.getByTestId('commit-header-counter')).toHaveTextContent('0 / 72');
    expect(screen.getByRole('textbox', { name: 'Сообщение коммита' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Сгенерировать AI коммит' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Зафиксировать коммит' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /amend/i })).toBeInTheDocument();
  });

  it('calculates header length and reflects conventional commit length limit', () => {
    useGitStore.setState({
      isRepo: true,
      commitMessage: 'feat(auth): add jwt authentication handler\n\n- Detailed body bullet point',
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    const counter = screen.getByTestId('commit-header-counter');
    expect(counter).toHaveTextContent('42 / 72');
    expect(counter).toHaveClass('text-[#5bf0b8]');
  });

  it('triggers AI commit generation on button click and via Ctrl+Alt+C', () => {
    const generateSpy = vi.fn();

    useGitStore.setState({
      isRepo: true,
      stagedFiles: [
        {
          path: 'src/auth.rs',
          status: 'modified',
          isStaged: true,
          linesAdded: 10,
          linesDeleted: 2,
        },
      ],
      generateAiCommitMessage: generateSpy,
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    const aiBtn = screen.getByRole('button', {
      name: 'Сгенерировать AI коммит',
    });
    fireEvent.click(aiBtn);
    expect(generateSpy).toHaveBeenCalledTimes(1);

    // Test shortcut Ctrl+Alt+C
    fireEvent.keyDown(window, { key: 'c', ctrlKey: true, altKey: true });
    expect(generateSpy).toHaveBeenCalledTimes(2);
  });

  it('shows cancellation button during generation and allows stopping via button or Escape', () => {
    const cancelSpy = vi.fn();

    useGitStore.setState({
      isRepo: true,
      isGeneratingCommit: true,
      cancelAiCommitGeneration: cancelSpy,
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    expect(screen.getByText('Qwen 2.5 Coder анализирует diff...')).toBeInTheDocument();

    const stopBtn = screen.getByRole('button', {
      name: 'Прервать генерацию коммита',
    });
    fireEvent.click(stopBtn);
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(cancelSpy).toHaveBeenCalledTimes(2);
  });

  it('submits commit on button click and on Ctrl+Enter in textarea', async () => {
    const commitSpy = vi.fn();

    useGitStore.setState({
      isRepo: true,
      commitMessage: 'feat(core): implement feature',
      stagedFiles: [
        {
          path: 'src/core.rs',
          status: 'modified',
          isStaged: true,
          linesAdded: 5,
          linesDeleted: 0,
        },
      ],
      commitChanges: commitSpy,
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    const commitBtn = screen.getByRole('button', {
      name: 'Зафиксировать коммит',
    });
    await act(async () => {
      fireEvent.click(commitBtn);
    });
    expect(commitSpy).toHaveBeenCalledWith(
      'feat(core): implement feature',
      false,
      '/projects/demo-app',
    );

    const textarea = screen.getByRole('textbox', { name: 'Сообщение коммита' });
    await act(async () => {
      fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });
    });
    expect(commitSpy).toHaveBeenCalledTimes(2);
  });

  it('supports Amend mode even without new staged files', async () => {
    const commitSpy = vi.fn();

    useGitStore.setState({
      isRepo: true,
      commitMessage: 'fix: amend last commit',
      stagedFiles: [],
      commitChanges: commitSpy,
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    const amendCheckbox = screen.getByRole('checkbox', { name: /amend/i });
    fireEvent.click(amendCheckbox);

    expect(screen.getByText('amend')).toBeInTheDocument();

    const commitBtn = screen.getByRole('button', {
      name: 'Зафиксировать коммит',
    });
    expect(commitBtn).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(commitBtn);
    });
    expect(commitSpy).toHaveBeenCalledWith('fix: amend last commit', true, '/projects/demo-app');
  });

  it('auto-stages untracked/unstaged files on commit when stagedFiles is empty', async () => {
    const stageSpy = vi.fn().mockResolvedValue(true);
    const commitSpy = vi.fn().mockResolvedValue('abc1234');

    useGitStore.setState({
      isRepo: true,
      commitMessage: 'feat: init',
      stagedFiles: [],
      unstagedFiles: [],
      untrackedFiles: [
        {
          path: 'git.txt',
          status: 'untracked',
          isStaged: false,
          linesAdded: 1,
          linesDeleted: 0,
        },
      ],
      stagePaths: stageSpy,
      commitChanges: commitSpy,
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    const commitBtn = screen.getByRole('button', { name: 'Зафиксировать коммит' });
    expect(commitBtn).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(commitBtn);
    });

    expect(stageSpy).toHaveBeenCalledWith(['git.txt'], '/projects/demo-app');
    expect(commitSpy).toHaveBeenCalledWith('feat: init', false, '/projects/demo-app');
  });

  it('disables Amend checkbox when repository has 0 commits (headCommitSha === null)', () => {
    useGitStore.setState({
      isRepo: true,
      repoState: {
        isRepo: true,
        currentBranch: 'main',
        isDetachedHead: false,
        headCommitSha: null,
        hasIndexLock: false,
        lockOwnerPid: null,
        stagedFiles: [],
        unstagedFiles: [],
        untrackedFiles: [],
      },
      loadRepoStatus: vi.fn(),
    });

    render(<GitStagingPanel />);

    const amendCheckbox = screen.getByRole('checkbox', { name: /amend/i });
    expect(amendCheckbox).toBeDisabled();
  });

  it('renders interactive branch switcher, merge action, and remote config buttons', () => {
    useGitStore.setState({
      isRepo: true,
      currentBranch: 'main',
      branches: ['main', 'feature/login'],
      loadRepoStatus: vi.fn(),
      loadBranches: vi.fn(),
    });

    render(<GitStagingPanel />);

    // Branch selector button
    const branchBtn = screen.getByRole('button', { name: /Текущая ветка: main/i });
    expect(branchBtn).toBeInTheDocument();
    fireEvent.click(branchBtn);

    // List of branches and new branch input
    expect(screen.getByRole('menu', { name: /Список веток/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('новая-ветка...')).toBeInTheDocument();

    // Merge button
    const mergeBtn = screen.getByRole('button', { name: /Слияние веток/i });
    expect(mergeBtn).toBeInTheDocument();

    // Remote setup button
    const remoteBtn = screen.getByRole('button', { name: /Настроить Remote URL/i });
    expect(remoteBtn).toBeInTheDocument();
  });

  it('triggers prepareRemoteSync for Pull, Push and Push All buttons in toolbar', () => {
    const prepareSyncSpy = vi.fn().mockResolvedValue(null);

    useGitStore.setState({
      isRepo: true,
      currentBranch: 'main',
      remotes: [{ name: 'origin', url: 'https://github.com/org/repo.git', isGithub: true }],
      loadRepoStatus: vi.fn(),
      loadBranches: vi.fn(),
      loadRemotes: vi.fn().mockResolvedValue([]),
      prepareRemoteSync: prepareSyncSpy,
    });

    render(<GitStagingPanel />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Получить изменения из удаленного репозитория (Pull)',
      }),
    );
    expect(prepareSyncSpy).toHaveBeenCalledWith('pull', '/projects/demo-app');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Отправить коммиты в удаленный репозиторий (Push)',
      }),
    );
    expect(prepareSyncSpy).toHaveBeenCalledWith('push', '/projects/demo-app');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Отправить все ветки в удаленный репозиторий (Push All)',
      }),
    );
    expect(prepareSyncSpy).toHaveBeenCalledWith('push_all', '/projects/demo-app');
  });

  it('renders Merge popover from branchesList without phantom main and excludes currentBranch', async () => {
    const loadBranchesSpy = vi.fn().mockResolvedValue([]);
    const mergeBranchSpy = vi.fn().mockResolvedValue({
      success: true,
      hasConflicts: false,
      conflictedFiles: [],
      message: 'Merged cleanly',
    });

    useGitStore.setState({
      isRepo: true,
      currentBranch: 'my-two',
      // Simulate stale legacy `branches` having phantom 'main' while `branchesList` is up-to-date
      branches: ['main', 'my-two'],
      branchesList: [
        {
          name: 'my-two',
          isRemote: false,
          isCurrentHead: true,
          tipSha: 'aaa',
          aheadCount: 0,
          behindCount: 0,
        },
        {
          name: 'feature/real-branch',
          isRemote: false,
          isCurrentHead: false,
          tipSha: 'bbb',
          aheadCount: 1,
          behindCount: 0,
        },
        {
          name: 'origin/main',
          isRemote: true,
          isCurrentHead: false,
          tipSha: 'ccc',
          aheadCount: 0,
          behindCount: 0,
        },
      ],
      loadRepoStatus: vi.fn(),
      loadBranches: loadBranchesSpy,
      mergeBranch: mergeBranchSpy,
    });

    render(<GitStagingPanel />);

    const mergeBtn = screen.getByRole('button', { name: 'Слияние веток (Merge)' });
    fireEvent.click(mergeBtn);

    expect(loadBranchesSpy).toHaveBeenCalledWith('/projects/demo-app');
    expect(screen.getByRole('menu', { name: 'Диалог слияния ветки' })).toBeInTheDocument();

    const select = screen.getByLabelText('Выберите ветку-источник:') as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).toEqual(['feature/real-branch']);
    expect(optionValues).not.toContain('main');
    expect(optionValues).not.toContain('my-two');
    expect(optionValues).not.toContain('origin/main');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Слить feature/real-branch' }));
    });
    expect(mergeBranchSpy).toHaveBeenCalledWith('feature/real-branch', '/projects/demo-app');
  });

  it('triggers merge and GitHub push via GitMergePopover and shows post-merge push banner button', async () => {
    const mergeBranchSpy = vi.fn().mockResolvedValue({
      success: true,
      hasConflicts: false,
      conflictedFiles: [],
      message: 'Ветка успешно объединена',
    });
    const prepareSyncSpy = vi.fn().mockResolvedValue(null);

    useGitStore.setState({
      isRepo: true,
      currentBranch: 'main',
      remotes: [{ name: 'origin', url: 'https://github.com/org/repo.git', isGithub: true }],
      branchesList: [
        {
          name: 'main',
          isRemote: false,
          isCurrentHead: true,
          tipSha: 'aaa',
          aheadCount: 0,
          behindCount: 0,
        },
        {
          name: 'feature/push-me',
          isRemote: false,
          isCurrentHead: false,
          tipSha: 'bbb',
          aheadCount: 1,
          behindCount: 0,
        },
      ],
      lastActionMessage: 'Ветка успешно объединена',
      lastMergeReadyToPush: true,
      loadRepoStatus: vi.fn(),
      loadBranches: vi.fn().mockResolvedValue([]),
      loadRemotes: vi.fn().mockResolvedValue([]),
      mergeBranch: mergeBranchSpy,
      prepareRemoteSync: prepareSyncSpy,
    });

    render(<GitStagingPanel />);

    // 1. Post-merge banner shows "Отправить в GitHub"
    const bannerPushBtn = screen.getByRole('button', {
      name: 'Отправить результат слияния на удалённый сервер',
    });
    expect(bannerPushBtn).toHaveTextContent('Отправить в GitHub');
    fireEvent.click(bannerPushBtn);
    expect(prepareSyncSpy).toHaveBeenCalledWith('push', '/projects/demo-app');

    // 2. Merge popover shows "Слить и отправить в GitHub"
    fireEvent.click(screen.getByRole('button', { name: 'Слияние веток (Merge)' }));
    const mergeAndPushBtn = screen.getByRole('button', { name: 'Слить и отправить в GitHub' });
    await act(async () => {
      fireEvent.click(mergeAndPushBtn);
    });
    expect(mergeBranchSpy).toHaveBeenCalledWith('feature/push-me', '/projects/demo-app');
    expect(prepareSyncSpy).toHaveBeenCalledTimes(2);
    expect(prepareSyncSpy).toHaveBeenLastCalledWith('push', '/projects/demo-app');
  });

  it('creates and checks out a branch from branch switcher menu via button and Enter', async () => {
    const createAndCheckoutSpy = vi.fn().mockResolvedValue(true);

    useGitStore.setState({
      isRepo: true,
      currentBranch: 'my-two',
      branches: ['my-two'],
      loadRepoStatus: vi.fn(),
      loadBranches: vi.fn().mockResolvedValue([]),
      createAndCheckoutBranch: createAndCheckoutSpy,
    });

    render(<GitStagingPanel />);

    fireEvent.click(screen.getByRole('button', { name: /Текущая ветка: my-two/i }));
    const input = screen.getByLabelText('Имя новой ветки');
    fireEvent.change(input, { target: { value: 'feature new ui' } });

    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });

    expect(createAndCheckoutSpy).toHaveBeenCalledWith('feature new ui', '/projects/demo-app');

    // Also test clicking '+' button with A11y label
    fireEvent.click(screen.getByRole('button', { name: /Текущая ветка: my-two/i }));
    const input2 = screen.getByLabelText('Имя новой ветки');
    fireEvent.change(input2, { target: { value: 'second-branch' } });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Создать ветку' }));
    });
    expect(createAndCheckoutSpy).toHaveBeenCalledWith('second-branch', '/projects/demo-app');
  });

  describe('Split Diff Inspection (handleViewDiff & gitDiffLoader)', () => {
    it('loads untracked/added file content using { filePath } and opens Split Diff with empty originalContent', async () => {
      const openFileSpy = vi.fn();
      useWorkspaceStore.setState({ projectPath: '/projects/demo-app', openFile: openFileSpy });

      vi.mocked(invoke).mockImplementation(async (cmd) => {
        if (cmd === 'cmd_fs_read_file') {
          return { path: '/projects/demo-app/src/newFile.ts', content: 'export const x = 42;\n' };
        }
        if (cmd === 'cmd_git_get_file_head_content') {
          throw new Error('Файл отсутствует в HEAD');
        }
        if (cmd === 'cmd_diff_compute_hunks') {
          return {
            filePath: '/projects/demo-app/src/newFile.ts',
            totalAdditions: 1,
            totalDeletions: 0,
            hunks: [
              { id: 'h1', oldStart: 1, oldLinesCount: 0, newStart: 1, newLinesCount: 1, lines: [] },
            ],
          };
        }
        return null;
      });

      useGitStore.setState({
        isRepo: true,
        currentBranch: 'main',
        loadRepoStatus: vi.fn(),
        loadBranches: vi.fn().mockResolvedValue([]),
        untrackedFiles: [
          {
            path: 'src/newFile.ts',
            status: 'untracked',
            isStaged: false,
            linesAdded: 1,
            linesDeleted: 0,
          },
        ],
      });

      render(<GitStagingPanel />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Просмотреть дифф src/newFile.ts' }));
      });

      expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_fs_read_file', {
        filePath: '/projects/demo-app/src/newFile.ts',
      });
      expect(vi.mocked(invoke)).not.toHaveBeenCalledWith('cmd_fs_read_file', {
        path: expect.anything(),
      });

      const diffState = useDiffViewerStore.getState();
      expect(diffState.isOpen).toBe(true);
      expect(diffState.files[0].originalContent).toBe('');
      expect(diffState.files[0].modifiedContent).toBe('export const x = 42;\n');
      expect(diffState.files[0].calculation?.totalAdditions).toBe(1);
    });

    it('loads modified file with HEAD originalContent and disk modifiedContent', async () => {
      const openFileSpy = vi.fn();
      useWorkspaceStore.setState({ projectPath: '/projects/demo-app', openFile: openFileSpy });

      vi.mocked(invoke).mockImplementation(async (cmd) => {
        if (cmd === 'cmd_fs_read_file') {
          return { path: '/projects/demo-app/src/app.ts', content: 'const v = 2;\n' };
        }
        if (cmd === 'cmd_git_get_file_head_content') {
          return 'const v = 1;\n';
        }
        if (cmd === 'cmd_diff_compute_hunks') {
          return {
            filePath: '/projects/demo-app/src/app.ts',
            totalAdditions: 1,
            totalDeletions: 1,
            hunks: [
              { id: 'h1', oldStart: 1, oldLinesCount: 1, newStart: 1, newLinesCount: 1, lines: [] },
            ],
          };
        }
        return null;
      });

      useGitStore.setState({
        isRepo: true,
        currentBranch: 'main',
        loadRepoStatus: vi.fn(),
        loadBranches: vi.fn().mockResolvedValue([]),
        unstagedFiles: [
          {
            path: 'src/app.ts',
            status: 'modified',
            isStaged: false,
            linesAdded: 1,
            linesDeleted: 1,
          },
        ],
      });

      render(<GitStagingPanel />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Открыть дифф src/app.ts' }));
      });

      const diffState = useDiffViewerStore.getState();
      expect(diffState.isOpen).toBe(true);
      expect(diffState.files[0].originalContent).toBe('const v = 1;\n');
      expect(diffState.files[0].modifiedContent).toBe('const v = 2;\n');
    });

    it('opens Split Diff with HEAD originalContent and empty modifiedContent for deleted files', async () => {
      useWorkspaceStore.setState({ projectPath: '/projects/demo-app', openFile: vi.fn() });

      vi.mocked(invoke).mockImplementation(async (cmd) => {
        if (cmd === 'cmd_fs_read_file') {
          throw new Error('ENOENT: no such file');
        }
        if (cmd === 'cmd_git_get_file_head_content') {
          return 'legacy line\n';
        }
        if (cmd === 'cmd_diff_compute_hunks') {
          return {
            filePath: '/projects/demo-app/old.ts',
            totalAdditions: 0,
            totalDeletions: 1,
            hunks: [],
          };
        }
        return null;
      });

      useGitStore.setState({
        isRepo: true,
        currentBranch: 'main',
        loadRepoStatus: vi.fn(),
        loadBranches: vi.fn().mockResolvedValue([]),
        unstagedFiles: [
          {
            path: 'old.ts',
            status: 'deleted',
            isStaged: false,
            linesAdded: 0,
            linesDeleted: 1,
          },
        ],
      });

      render(<GitStagingPanel />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Просмотреть дифф old.ts' }));
      });

      const diffState = useDiffViewerStore.getState();
      expect(diffState.isOpen).toBe(true);
      expect(diffState.files[0].originalContent).toBe('legacy line\n');
      expect(diffState.files[0].modifiedContent).toBe('');
      expect(useGitStore.getState().error).toBeNull();
    });

    it('sets gitStore error and does not open empty diff when cmd_fs_read_file fails on non-deleted file', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      useWorkspaceStore.setState({ projectPath: '/projects/demo-app', openFile: vi.fn() });

      vi.mocked(invoke).mockImplementation(async (cmd) => {
        if (cmd === 'cmd_fs_read_file') {
          throw new Error('Permission denied');
        }
        return null;
      });

      useGitStore.setState({
        isRepo: true,
        currentBranch: 'main',
        loadRepoStatus: vi.fn(),
        loadBranches: vi.fn().mockResolvedValue([]),
        unstagedFiles: [
          {
            path: 'locked.ts',
            status: 'modified',
            isStaged: false,
            linesAdded: 2,
            linesDeleted: 0,
          },
        ],
      });

      render(<GitStagingPanel />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Просмотреть дифф locked.ts' }));
      });

      expect(useDiffViewerStore.getState().isOpen).toBe(false);
      expect(useGitStore.getState().error).toContain('Permission denied');
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('compares Index vs Disk for unstaged changes on top of a staged file (isStaged: false)', async () => {
      useWorkspaceStore.setState({ projectPath: '/projects/demo-app', openFile: vi.fn() });

      vi.mocked(invoke).mockImplementation(async (cmd, args) => {
        const params = args as Record<string, unknown> | undefined;
        if (cmd === 'cmd_fs_read_file') {
          return { path: '/projects/demo-app/config.py', content: 'line1\nline2\nline3\n' };
        }
        if (cmd === 'cmd_git_get_file_head_content') {
          if (params?.source === 'index') return 'line1\nline2\n';
          throw new Error('Файл отсутствует в HEAD');
        }
        if (cmd === 'cmd_diff_compute_hunks') {
          return {
            filePath: '/projects/demo-app/config.py',
            totalAdditions: 1,
            totalDeletions: 0,
            hunks: [],
          };
        }
        return null;
      });

      useGitStore.setState({
        isRepo: true,
        currentBranch: 'main',
        loadRepoStatus: vi.fn(),
        loadBranches: vi.fn().mockResolvedValue([]),
        unstagedFiles: [
          {
            path: 'config.py',
            status: 'modified',
            isStaged: false,
            linesAdded: 1,
            linesDeleted: 0,
          },
        ],
      });

      render(<GitStagingPanel />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Просмотреть дифф config.py' }));
      });

      expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_get_file_head_content', {
        projectId: '/projects/demo-app',
        filePath: 'config.py',
        source: 'index',
      });
      const diffState = useDiffViewerStore.getState();
      expect(diffState.isOpen).toBe(true);
      expect(diffState.files[0].originalContent).toBe('line1\nline2\n');
      expect(diffState.files[0].modifiedContent).toBe('line1\nline2\nline3\n');
    });

    it('compares HEAD vs Index for staged files (isStaged: true)', async () => {
      useWorkspaceStore.setState({ projectPath: '/projects/demo-app', openFile: vi.fn() });

      vi.mocked(invoke).mockImplementation(async (cmd, args) => {
        const params = args as Record<string, unknown> | undefined;
        if (cmd === 'cmd_git_get_file_head_content') {
          if (params?.source === 'head') return 'line1\n';
          if (params?.source === 'index') return 'line1\nline2\n';
        }
        if (cmd === 'cmd_diff_compute_hunks') {
          return {
            filePath: '/projects/demo-app/config.py',
            totalAdditions: 1,
            totalDeletions: 0,
            hunks: [],
          };
        }
        return null;
      });

      useGitStore.setState({
        isRepo: true,
        currentBranch: 'main',
        loadRepoStatus: vi.fn(),
        loadBranches: vi.fn().mockResolvedValue([]),
        stagedFiles: [
          {
            path: 'config.py',
            status: 'modified',
            isStaged: true,
            linesAdded: 1,
            linesDeleted: 0,
          },
        ],
      });

      render(<GitStagingPanel />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Просмотреть дифф config.py' }));
      });

      expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_get_file_head_content', {
        projectId: '/projects/demo-app',
        filePath: 'config.py',
        source: 'head',
      });
      expect(vi.mocked(invoke)).toHaveBeenCalledWith('cmd_git_get_file_head_content', {
        projectId: '/projects/demo-app',
        filePath: 'config.py',
        source: 'index',
      });
      const diffState = useDiffViewerStore.getState();
      expect(diffState.isOpen).toBe(true);
      expect(diffState.files[0].originalContent).toBe('line1\n');
      expect(diffState.files[0].modifiedContent).toBe('line1\nline2\n');
    });
  });
});
