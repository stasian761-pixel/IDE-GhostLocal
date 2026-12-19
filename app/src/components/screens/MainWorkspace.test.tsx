import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../stores/appStore';
import { useChatStore } from '../../stores/chatStore';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { useGitStore } from '../../stores/gitStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { useQuickOpenStore } from '../../stores/quickOpenStore';
import { useTerminalStore } from '../../stores/terminalStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { MainWorkspace } from './MainWorkspace';

const mockInvoke = vi.fn();
const mockListen = vi.fn().mockResolvedValue(vi.fn());

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

vi.mock('@monaco-editor/react', () => ({
  default: ({
    value,
    onChange,
  }: {
    value?: string;
    onChange?: (v: string) => void;
  }) => (
    <div data-testid="monaco-editor">
      <textarea
        data-testid="monaco-textarea"
        value={value ?? ''}
        onChange={(e) => onChange?.(e.target.value)}
      />
    </div>
  ),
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

describe('MainWorkspace screen (TASK-012 / SCR-02)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd.startsWith('cmd_dap_')) {
        return Promise.resolve([]);
      }
      return Promise.resolve(undefined);
    });

    useAppStore.setState({
      activeProjectId: 'C:/TestWorkspace',
      activeProjectPath: 'C:/TestWorkspace',
      activeProjectName: 'TestWorkspace',
      currentScreen: 'workspace',
    });

    useDebuggerStore.setState({
      launchConfigs: [],
      breakpoints: [],
      watchExpressions: [],
    });

    useGitStore.setState({
      currentBranch: 'main',
    });

    useDiffViewerStore.setState({
      isOpen: false,
    });

    useTerminalStore.setState({
      isOpen: false,
      sessions: [],
      activeSessionId: null,
    });

    useChatStore.setState({
      messages: [],
      pipelineStatus: 'idle',
      sessions: [
        {
          id: 'sess-1',
          title: 'Тестовый диалог',
          projectPath: 'C:/TestWorkspace',
          projectName: 'TestWorkspace',
          messages: [],
          isPinned: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ],
      currentSessionId: 'sess-1',
    });

    useWorkspaceStore.setState({
      projectPath: 'C:/TestWorkspace',
      fileTree: {
        id: 'd:C:/TestWorkspace',
        name: 'TestWorkspace',
        path: 'C:/TestWorkspace',
        isDir: true,
        children: [
          {
            id: 'f:C:/TestWorkspace/index.ts',
            name: 'index.ts',
            path: 'C:/TestWorkspace/index.ts',
            isDir: false,
          },
        ],
      },
      openTabs: [],
      activeTabId: null,
      isLoadingTree: false,
      sidebarCollapsed: false,
      error: null,
    });
  });

  it('renders Antigravity top breadcrumb bar, left sidebar, chat canvas, and overview auxiliary pane', () => {
    render(<MainWorkspace />);

    expect(screen.getAllByText('TestWorkspace')[0]).toBeInTheDocument();
    expect(screen.getAllByText('Тестовый диалог')[0]).toBeInTheDocument();
    expect(screen.getAllByText('main')[0]).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Навигация и чаты Antigravity' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Файлы / Код' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Запустить проект или отладчик' })).toBeInTheDocument();
    expect(screen.getByTestId('agentic-aux-pane-slot')).toBeInTheDocument();
    expect(
      screen.getByRole('complementary', { name: 'Обзор рабочего пространства (Auxiliary Pane)' }),
    ).toBeInTheDocument();
  });

  it('toggles left conversations sidebar via header button and Ctrl+B', () => {
    render(<MainWorkspace />);

    expect(
      screen.getByRole('complementary', { name: 'Навигация и чаты Antigravity' }),
    ).toBeInTheDocument();

    const hideBtn = screen.getByRole('button', { name: 'Скрыть боковую панель (Ctrl+B)' });
    fireEvent.click(hideBtn);

    expect(useWorkspaceStore.getState().sidebarCollapsed).toBe(true);
    expect(
      screen.queryByRole('complementary', { name: 'Навигация и чаты Antigravity' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Показать боковую панель (Ctrl+B)' }),
    ).toBeInTheDocument();

    // Toggle back via Ctrl+B
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(useWorkspaceStore.getState().sidebarCollapsed).toBe(false);
    expect(
      screen.getByRole('complementary', { name: 'Навигация и чаты Antigravity' }),
    ).toBeInTheDocument();
  });

  it('toggles terminal panel via Overview button and Ctrl+` hotkey', () => {
    useTerminalStore.setState({
      isOpen: true,
      sessions: [{ id: 't1', title: 'Терминал 1', type: 'terminal', isRunning: true }],
      activeSessionId: 't1',
    });
    render(<MainWorkspace />);

    // Press Ctrl+` to close terminal
    fireEvent.keyDown(window, { key: '`', code: 'Backquote', ctrlKey: true });
    expect(useTerminalStore.getState().isOpen).toBe(false);

    // Click Overview "Терминал" button to re-open
    const auxPane = screen.getByTestId('agentic-aux-pane-slot');
    fireEvent.click(within(auxPane).getByRole('button', { name: 'Терминал' }));
    expect(useTerminalStore.getState().isOpen).toBe(true);
  });

  it('opens Files & Code drawer, opens a file, marks tab dirty, and shows DirtyFileCloseDialog on close', async () => {
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_fs_read_file') {
        return Promise.resolve({
          content: 'export const hello = "world";',
          lineEnding: 'LF',
          encoding: 'utf-8',
          isReadonly: false,
          mtimeMs: 1234567,
        });
      }
      return Promise.resolve(undefined);
    });

    render(<MainWorkspace />);

    // Open Files / Code aux drawer
    fireEvent.click(screen.getByRole('button', { name: 'Файлы / Код' }));
    expect(screen.getByTestId('aux-drawer-panel')).toBeInTheDocument();
    expect(screen.getByTestId('file-tree-panel')).toBeInTheDocument();

    // Click file to open in Monaco
    fireEvent.click(screen.getByText('index.ts'));

    await waitFor(() => {
      expect(screen.getByTestId('monaco-editor')).toBeInTheDocument();
    });

    const textarea = screen.getByTestId('monaco-textarea');
    expect(textarea).toHaveValue('export const hello = "world";');

    // Modify content in Monaco
    fireEvent.change(textarea, { target: { value: 'export const hello = "updated";' } });

    // Tab dirty marker should be active
    expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(true);

    // Attempt to close dirty tab
    const closeBtn = screen.getByLabelText('Закрыть вкладку index.ts');
    fireEvent.click(closeBtn);

    // Modal dialog should appear
    expect(screen.getByText('Несохраненные изменения')).toBeInTheDocument();

    // Cancel closing
    fireEvent.click(screen.getByText('Отмена'));
    expect(screen.queryByText('Несохраненные изменения')).not.toBeInTheDocument();
    expect(useWorkspaceStore.getState().openTabs).toHaveLength(1);
  });

  it('switches aux drawer tabs (Files, Review/Git, Debugger), toggles file tree, and closes drawer', () => {
    render(<MainWorkspace />);

    // Open Files / Code drawer
    fireEvent.click(screen.getByRole('button', { name: 'Файлы / Код' }));
    const drawer = screen.getByTestId('aux-drawer-panel');
    expect(drawer).toBeInTheDocument();
    expect(screen.queryByTestId('agentic-aux-pane-slot')).not.toBeInTheDocument();
    expect(screen.getByTestId('file-tree-panel')).toBeInTheDocument();

    // Collapse & restore file tree inside Files drawer
    const toggleTreeBtn = screen.getByTestId('toggle-file-tree-btn');
    fireEvent.click(toggleTreeBtn);
    expect(screen.queryByTestId('file-tree-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('toggle-file-tree-btn'));
    expect(screen.getByTestId('file-tree-panel')).toBeInTheDocument();

    // Switch to Review / Git and Debugger tabs
    fireEvent.click(within(drawer).getByRole('button', { name: 'Ревью / Git' }));
    expect(screen.queryByTestId('file-tree-panel')).not.toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole('button', { name: 'Отладчик' }));
    expect(within(drawer).getByRole('button', { name: 'Отладчик' })).toHaveClass('font-semibold');

    // Close drawer via close button -> Overview aux pane returns
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть дополнительную панель' }));
    expect(screen.queryByTestId('aux-drawer-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('agentic-aux-pane-slot')).toBeInTheDocument();

    // Open Debugger drawer via Ctrl+Shift+D hotkey
    fireEvent.keyDown(window, { key: 'D', code: 'KeyD', ctrlKey: true, shiftKey: true });
    expect(screen.getByTestId('aux-drawer-panel')).toBeInTheDocument();
  });

  it('triggers instant rollback via Overview Safe Undo button and Ctrl+Alt+Z', () => {
    const rollbackSpy = vi.fn();
    useCheckpointStore.setState({ triggerInstantRollback: rollbackSpy });

    render(<MainWorkspace />);

    const auxPane = screen.getByTestId('agentic-aux-pane-slot');
    const rollbackBtn = within(auxPane).getByRole('button', { name: 'Safe Undo' });
    fireEvent.click(rollbackBtn);
    expect(rollbackSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, altKey: true });
    expect(rollbackSpy).toHaveBeenCalledTimes(2);
  });

  it('renders file tree and aux drawer resize handles and handles dragging', () => {
    render(<MainWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'Файлы / Код' }));

    const auxResizer = screen.getByTestId('aux-drawer-resize-handle');
    expect(auxResizer).toHaveAttribute('aria-label', 'Изменить ширину панели Файлы и Код');
    expect(auxResizer).toHaveAttribute('aria-valuenow', '560');

    const fileTreeResizer = screen.getByTestId('file-tree-resize-handle');
    expect(fileTreeResizer).toHaveAttribute('aria-label', 'Изменить ширину дерева файлов');
    expect(fileTreeResizer).toHaveAttribute('aria-valuenow', '156');

    fireEvent.mouseDown(fileTreeResizer, { clientX: 156 });
    fireEvent.mouseMove(window, { clientX: 200 });
    fireEvent.mouseUp(window);

    expect(fileTreeResizer).toHaveAttribute('aria-valuenow', '200');
  });

  it('opens Adaptive Memory modal from left sidebar navigation', () => {
    render(<MainWorkspace />);

    const memoryBtn = screen.getByRole('button', { name: 'База знаний и RAG' });
    expect(memoryBtn).toBeInTheDocument();
    fireEvent.click(memoryBtn);

    expect(screen.getByText(/Адаптивная память/i)).toBeInTheDocument();
  });

  it('renders SideQuestionPane inside Files drawer when activeTab is side-question', () => {
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'sq-tab-1',
          filePath: 'side-question',
          fileName: 'New Side Question',
          isDirty: false,
          mtimeMs: Date.now(),
          content: '',
          savedContent: '',
          tabType: 'side-question',
          initialQuote: 'sample quote snippet',
        },
      ],
      activeTabId: 'sq-tab-1',
    });

    render(<MainWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'Файлы / Код' }));

    const sqPane = screen.getByTestId('side-question-pane');
    expect(sqPane).toBeInTheDocument();
    expect(within(sqPane).getAllByText(/sample quote snippet/i).length).toBeGreaterThanOrEqual(1);
  });

  it('saves active file on Ctrl+S in both Latin and Russian keyboard layouts', () => {
    const saveSpy = vi.fn().mockResolvedValue(true);
    useWorkspaceStore.setState({ saveActiveFile: saveSpy });

    render(<MainWorkspace />);

    fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true });
    expect(saveSpy).toHaveBeenCalledTimes(1);

    // Russian layout (Ctrl+Ы)
    fireEvent.keyDown(window, { key: 'ы', code: 'KeyS', ctrlKey: true });
    expect(saveSpy).toHaveBeenCalledTimes(2);

    // Uppercase Russian layout without code
    fireEvent.keyDown(window, { key: 'Ы', ctrlKey: true });
    expect(saveSpy).toHaveBeenCalledTimes(3);
  });

  it('opens QuickOpen, Command Palette, Shield/Model Hub, and starts Debugger (F5)', () => {
    const openQuickOpenSpy = vi.fn();
    const openModelHubSpy = vi.fn().mockResolvedValue(undefined);
    const startDebugSpy = vi.fn();
    useQuickOpenStore.setState({ open: openQuickOpenSpy });
    useModelHubStore.setState({ openModelHub: openModelHubSpy });
    useDebuggerStore.setState({
      sessionStatus: { ...useDebuggerStore.getState().sessionStatus, isActive: false },
      startSession: startDebugSpy,
    });

    render(<MainWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'Поиск по проекту (Ctrl+P)' }));
    expect(openQuickOpenSpy).toHaveBeenCalledWith('');

    fireEvent.click(screen.getByRole('button', { name: 'Палитра команд (Ctrl+Shift+P)' }));
    expect(openQuickOpenSpy).toHaveBeenCalledWith('>');

    const auxPane = screen.getByTestId('agentic-aux-pane-slot');
    fireEvent.click(within(auxPane).getByRole('button', { name: /Shield \/ Задачи/i }));
    expect(openModelHubSpy).toHaveBeenCalledWith('audit');

    fireEvent.click(screen.getByRole('button', { name: 'Запустить проект или отладчик' }));
    expect(startDebugSpy).toHaveBeenCalledWith('C:/TestWorkspace');
  });
});
