import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../stores/appStore';
import { useChatStore } from '../../stores/chatStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { MainWorkspace } from '../screens/MainWorkspace';
import { AgenticAuxPane } from './AgenticAuxPane';
import { AgenticLeftSidebar } from './AgenticLeftSidebar';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue([]),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(vi.fn()),
}));

vi.mock('@monaco-editor/react', () => ({
  default: () => <div data-testid="monaco-editor" />,
  loader: {
    config: vi.fn(),
  },
}));

vi.mock('@xterm/xterm', () => ({
  Terminal: vi.fn().mockImplementation(() => ({
    open: vi.fn(),
    loadAddon: vi.fn(),
    dispose: vi.fn(),
    clear: vi.fn(),
    write: vi.fn(),
    focus: vi.fn(),
    onData: vi.fn().mockReturnValue({ dispose: vi.fn() }),
    cols: 80,
    rows: 24,
  })),
}));

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: vi.fn().mockImplementation(() => ({
    fit: vi.fn(),
  })),
}));

vi.mock('@xterm/addon-canvas', () => ({
  CanvasAddon: vi.fn().mockImplementation(() => ({})),
}));

describe('Antigravity 2.0 Agentic Window Components', () => {
  it('renders AgenticLeftSidebar with New Conversation, navigation links, pinned/recent sessions, and Settings', () => {
    const now = Date.now();
    useChatStore.setState({
      currentSessionId: 'sess-1',
      sessions: [
        {
          id: 'sess-1',
          title: 'Фаза 5 разработки GhostIDE',
          projectPath: 'K:\\test-git',
          projectName: 'test-git',
          messages: [],
          isPinned: true,
          createdAt: now - 60_000,
          updatedAt: now - 60_000,
        },
        {
          id: 'sess-2',
          title: 'Тестовый диалог',
          projectPath: 'K:\\test-git',
          projectName: 'test-git',
          messages: [],
          isPinned: false,
          createdAt: now - 120_000,
          updatedAt: now - 120_000,
        },
      ],
    });

    const onOpenCustomizations = vi.fn();
    const onOpenAdaptiveMemory = vi.fn();
    const onOpenAutoTuner = vi.fn();
    const onOpenSshServers = vi.fn();

    render(
      <AgenticLeftSidebar
        onOpenCustomizations={onOpenCustomizations}
        onOpenAdaptiveMemory={onOpenAdaptiveMemory}
        onOpenAutoTuner={onOpenAutoTuner}
        onOpenSshServers={onOpenSshServers}
      />,
    );

    expect(screen.getByText('Новый чат')).toBeInTheDocument();
    expect(screen.getByText('Закреплённые')).toBeInTheDocument();
    expect(screen.getByText('Фаза 5 разработки GhostIDE')).toBeInTheDocument();
    expect(screen.getByText('Тестовый диалог')).toBeInTheDocument();
    expect(screen.getByText('Настройки')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Скиллы и правила'));
    expect(onOpenCustomizations).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('База знаний и RAG'));
    expect(onOpenAdaptiveMemory).toHaveBeenCalledTimes(1);
  });

  it('renders AgenticAuxPane Overview card and toggles Files / Review / Debugger drawers', () => {
    const onSelectDrawer = vi.fn();
    const onTriggerSafeUndo = vi.fn();

    render(
      <AgenticAuxPane
        activeDrawer={null}
        onSelectDrawer={onSelectDrawer}
        onTriggerSafeUndo={onTriggerSafeUndo}
      />,
    );

    expect(screen.getByText('Обзор')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Файлы'));
    expect(onSelectDrawer).toHaveBeenCalledWith('files');

    fireEvent.click(screen.getByText('Ревью / Git'));
    expect(onSelectDrawer).toHaveBeenCalledWith('review');

    fireEvent.click(screen.getByText('Safe Undo'));
    expect(onTriggerSafeUndo).toHaveBeenCalledTimes(1);
  });

  it('displays green +N and red -M diff counters in AgenticAuxPane when reviewDiffStats is non-zero', () => {
    useGitStore.setState({
      dirtyCount: 3,
      reviewDiffStats: { additions: 14, deletions: 5 },
    });

    const { rerender } = render(
      <AgenticAuxPane activeDrawer={null} onSelectDrawer={vi.fn()} onTriggerSafeUndo={vi.fn()} />,
    );

    const stats = screen.getByTestId('aux-review-diff-stats');
    expect(within(stats).getByText('+14')).toBeInTheDocument();
    expect(within(stats).getByText('-5')).toBeInTheDocument();

    // Fallback to dirtyCount pill when line diff stats are 0
    useGitStore.setState({
      dirtyCount: 3,
      reviewDiffStats: { additions: 0, deletions: 0 },
    });
    rerender(
      <AgenticAuxPane activeDrawer={null} onSelectDrawer={vi.fn()} onTriggerSafeUndo={vi.fn()} />,
    );

    expect(screen.queryByTestId('aux-review-diff-stats')).not.toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders AgenticAuxPane in a non-absolute flex sibling slot inside MainWorkspace', () => {
    useAppStore.setState({
      activeProjectId: 'proj-1',
      activeProjectPath: 'C:/TestWorkspace',
      activeProjectName: 'TestWorkspace',
      currentScreen: 'workspace',
    });
    useWorkspaceStore.setState({
      projectPath: 'C:/TestWorkspace',
      openTabs: [],
      activeTabId: null,
      sidebarCollapsed: false,
    });

    render(<MainWorkspace />);

    const auxSlot = screen.getByTestId('agentic-aux-pane-slot');
    expect(auxSlot).toBeInTheDocument();
    expect(auxSlot).toHaveClass('shrink-0');
    expect(auxSlot).not.toHaveClass('absolute');
    expect(auxSlot.parentElement).toHaveClass('flex-row');
    expect(
      within(auxSlot).getByLabelText('Обзор рабочего пространства (Auxiliary Pane)'),
    ).toBeInTheDocument();
  });

  it('renders resizable Aux Drawer and collapsible/resizable File Tree when files drawer is open', () => {
    useAppStore.setState({
      activeProjectId: 'proj-1',
      activeProjectPath: 'C:/TestWorkspace',
      activeProjectName: 'TestWorkspace',
      currentScreen: 'workspace',
    });
    useWorkspaceStore.setState({
      projectPath: 'C:/TestWorkspace',
      openTabs: [],
      activeTabId: null,
      sidebarCollapsed: false,
    });

    render(<MainWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'Файлы / Код' }));

    const auxHandle = screen.getByTestId('aux-drawer-resize-handle');
    const auxPanel = screen.getByTestId('aux-drawer-panel');
    const fileTreeHandle = screen.getByTestId('file-tree-resize-handle');
    const fileTreePanel = screen.getByTestId('file-tree-panel');
    const toggleBtn = screen.getByTestId('toggle-file-tree-btn');

    expect(auxHandle).toHaveAttribute('role', 'separator');
    expect(auxPanel).toHaveStyle({ width: '560px' });
    expect(auxPanel).not.toHaveClass('max-w-[780px]');
    expect(fileTreePanel).toHaveStyle({ width: '156px' });
    expect(toggleBtn).toHaveAttribute('aria-label', 'Свернуть дерево файлов');

    // Keyboard resize Aux Drawer: ArrowLeft widens right drawer (+24), ArrowRight narrows (-24)
    fireEvent.keyDown(auxHandle, { key: 'ArrowLeft' });
    expect(auxPanel).toHaveStyle({ width: '584px' });
    fireEvent.keyDown(auxHandle, { key: 'ArrowRight' });
    expect(auxPanel).toHaveStyle({ width: '560px' });

    // Mouse drag Aux Drawer: drag left by 100px widens drawer by 100px
    fireEvent.mouseDown(auxHandle, { clientX: 600 });
    fireEvent.mouseMove(window, { clientX: 500 });
    fireEvent.mouseUp(window);
    expect(auxPanel).toHaveStyle({ width: '660px' });

    // Keyboard resize File Tree: ArrowRight widens (+16), ArrowLeft narrows (-16)
    fireEvent.keyDown(fileTreeHandle, { key: 'ArrowRight' });
    expect(fileTreePanel).toHaveStyle({ width: '172px' });
    fireEvent.keyDown(fileTreeHandle, { key: 'ArrowLeft' });
    expect(fileTreePanel).toHaveStyle({ width: '156px' });

    // Mouse drag File Tree: drag right by 40px widens file tree to 196px
    fireEvent.mouseDown(fileTreeHandle, { clientX: 200 });
    fireEvent.mouseMove(window, { clientX: 240 });
    fireEvent.mouseUp(window);
    expect(fileTreePanel).toHaveStyle({ width: '196px' });

    // Collapse & expand File Tree with one click
    fireEvent.click(toggleBtn);
    expect(screen.queryByTestId('file-tree-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('file-tree-resize-handle')).not.toBeInTheDocument();
    expect(toggleBtn).toHaveAttribute('aria-label', 'Показать дерево файлов');

    fireEvent.click(toggleBtn);
    expect(screen.getByTestId('file-tree-panel')).toBeInTheDocument();
    expect(screen.getByTestId('file-tree-resize-handle')).toBeInTheDocument();
    expect(toggleBtn).toHaveAttribute('aria-label', 'Свернуть дерево файлов');
  });
});
