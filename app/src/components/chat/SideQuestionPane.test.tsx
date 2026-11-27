import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { SideQuestionPane } from './SideQuestionPane';

const mockInvoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

describe('SideQuestionPane Component (Antigravity reference)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWorkspaceStore.setState({
      projectPath: '/projects/demo-project',
      openTabs: [
        {
          id: 'tab-editor-1',
          filePath: '/projects/demo-project/src/main.rs',
          fileName: 'main.rs',
          isDirty: false,
          mtimeMs: 12345,
          content: 'fn main() {}',
          savedContent: 'fn main() {}',
        },
      ],
      activeTabId: 'tab-editor-1',
    });
    useTelemetryStore.setState({
      gitBranch: 'feat/debug-sidecar',
    });
  });

  it('renders initial empty state with title and subtitle when no messages', () => {
    const onClose = vi.fn();
    render(<SideQuestionPane tabId="tab-1" onClose={onClose} />);

    expect(screen.getAllByText('New Side Question')).toHaveLength(2);
    expect(
      screen.getByText('Ask a side question without interrupting the main conversation'),
    ).toBeInTheDocument();
  });

  it('renders Project Name and Git Branch contour above input area (Screenshot 3 Reference)', () => {
    const onClose = vi.fn();
    render(<SideQuestionPane tabId="tab-1" onClose={onClose} />);

    expect(screen.getByText('demo-project')).toBeInTheDocument();
    expect(screen.getByText('feat/debug-sidecar')).toBeInTheDocument();
  });

  it('renders initial quote pill if provided', () => {
    const onClose = vi.fn();
    render(
      <SideQuestionPane
        tabId="tab-1"
        initialQuote="cargo test --test customizations_test"
        onClose={onClose}
      />,
    );

    expect(
      screen.getAllByText(/cargo test --test customizations_test/i).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
  });

  it('allows dismissing the quote pill', () => {
    const onClose = vi.fn();
    render(
      <SideQuestionPane tabId="tab-1" initialQuote="sample quote to remove" onClose={onClose} />,
    );

    const removeBtn = screen.getByRole('button', { name: /Удалить цитату/i });
    fireEvent.click(removeBtn);

    expect(screen.queryByText(/sample quote to remove/i)).toBeNull();
  });

  it('handles sending a message and displays user prompt with assistant answer', async () => {
    const onClose = vi.fn();
    render(
      <SideQuestionPane tabId="tab-1" initialQuote="test failure snippet" onClose={onClose} />,
    );

    const textarea = screen.getByPlaceholderText(/Ask a side question/i);
    fireEvent.change(textarea, { target: { value: 'Что означает эта ошибка?' } });

    const sendBtn = screen.getByRole('button', { name: /Отправить вопрос/i });
    fireEvent.click(sendBtn);

    expect(screen.getByText(/Что означает эта ошибка\?/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/Side Question Assistant/i)).toBeInTheDocument();
    });
  });

  it('calls onClose when close header button is clicked', () => {
    const onClose = vi.fn();
    render(<SideQuestionPane tabId="tab-1" onClose={onClose} />);

    const closeBtn = screen.getByRole('button', { name: /Закрыть Side Question/i });
    fireEvent.click(closeBtn);

    expect(onClose).toHaveBeenCalled();
  });

  it('toggles Add Context menu on plus button click and attaches files', async () => {
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_dialog_pick_files') {
        return Promise.resolve(['/projects/demo-project/src/config.py']);
      }
      return Promise.resolve(null);
    });

    const onClose = vi.fn();
    render(<SideQuestionPane tabId="tab-1" onClose={onClose} />);

    const plusBtn = screen.getByRole('button', { name: /Добавить контекст/i });
    fireEvent.click(plusBtn);

    // Context menu should appear
    expect(screen.getByRole('menu', { name: /Add Context Menu/i })).toBeInTheDocument();
    expect(screen.getByText(/Files \(с диска\.\.\.\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Folder \(папка с диска\.\.\.\)/i)).toBeInTheDocument();
    expect(screen.getByText(/@main\.rs/i)).toBeInTheDocument();

    // Click pick files
    const pickFilesBtn = screen.getByText(/Files \(с диска\.\.\.\)/i);
    fireEvent.click(pickFilesBtn);

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('cmd_dialog_pick_files');
      expect(screen.getByText('@file/config.py')).toBeInTheDocument();
    });

    // Menu should close
    expect(screen.queryByRole('menu', { name: /Add Context Menu/i })).toBeNull();
  });

  it('attaches folder via Add Context menu', async () => {
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_dialog_pick_folder') {
        return Promise.resolve('/projects/demo-project/docs');
      }
      return Promise.resolve(null);
    });

    const onClose = vi.fn();
    render(<SideQuestionPane tabId="tab-1" onClose={onClose} />);

    const plusBtn = screen.getByRole('button', { name: /Добавить контекст/i });
    fireEvent.click(plusBtn);

    const pickFolderBtn = screen.getByText(/Folder \(папка с диска\.\.\.\)/i);
    fireEvent.click(pickFolderBtn);

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('cmd_dialog_pick_folder');
      expect(screen.getByText('@folder/docs')).toBeInTheDocument();
    });
  });

  it('attaches active editor tab via Add Context menu and removes it via badge button', async () => {
    const onClose = vi.fn();
    render(<SideQuestionPane tabId="tab-1" onClose={onClose} />);

    const plusBtn = screen.getByRole('button', { name: /Добавить контекст/i });
    fireEvent.click(plusBtn);

    const attachActiveBtn = screen.getByText(/@main\.rs/i);
    fireEvent.click(attachActiveBtn);

    expect(screen.getByText('@file/main.rs')).toBeInTheDocument();

    // Remove badge
    const removeBadgeBtn = screen.getByRole('button', { name: /Удалить main\.rs/i });
    fireEvent.click(removeBadgeBtn);

    expect(screen.queryByText('@file/main.rs')).toBeNull();
  });

  it('supports unified prompt input with quote and sends formatted prompt', async () => {
    const onClose = vi.fn();
    render(<SideQuestionPane tabId="tab-1" initialQuote="let a = 42;" onClose={onClose} />);

    const textarea = screen.getByLabelText('Ввод Side Question');
    fireEvent.change(textarea, {
      target: { value: 'Поясни этот код: что возвращает переменная?' },
    });

    const sendBtn = screen.getByRole('button', { name: /Отправить вопрос/i });
    fireEvent.click(sendBtn);

    expect(
      screen.getByText(
        /Поясни этот код: что возвращает переменная\?\s+> \[Цитата\]: "let a = 42;"/i,
      ),
    ).toBeInTheDocument();
  });
});
