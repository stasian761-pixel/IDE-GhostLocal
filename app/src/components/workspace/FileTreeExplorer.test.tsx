import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileTreeNode } from '../../core/ipc/types';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { FileTreeExplorer } from './FileTreeExplorer';

const mockTree: FileTreeNode = {
  id: 'd:C:/repo',
  name: 'my-project',
  path: 'C:/repo',
  isDir: true,
  children: [
    {
      id: 'd:C:/repo/src',
      name: 'src',
      path: 'C:/repo/src',
      isDir: true,
      children: [
        {
          id: 'f:C:/repo/src/index.ts',
          name: 'index.ts',
          path: 'C:/repo/src/index.ts',
          isDir: false,
        },
      ],
    },
    {
      id: 'f:C:/repo/README.md',
      name: 'README.md',
      path: 'C:/repo/README.md',
      isDir: false,
    },
  ],
};

describe('FileTreeExplorer component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWorkspaceStore.setState({
      projectPath: 'C:/repo',
      fileTree: mockTree,
      isLoadingTree: false,
      activeTabId: null,
      openTabs: [],
    });
  });

  it('renders project name and top-level files/folders', () => {
    render(<FileTreeExplorer />);

    expect(screen.getByText('repo')).toBeInTheDocument();
    expect(screen.getByText('src')).toBeInTheDocument();
    expect(screen.getByText('README.md')).toBeInTheDocument();
  });

  it('toggles folder expansion on click', () => {
    render(<FileTreeExplorer />);

    // Initially child index.ts is not visible
    expect(screen.queryByText('index.ts')).not.toBeInTheDocument();

    // Click src folder to expand
    fireEvent.click(screen.getByText('src'));
    expect(screen.getByText('index.ts')).toBeInTheDocument();

    // Click again to collapse
    fireEvent.click(screen.getByText('src'));
    expect(screen.queryByText('index.ts')).not.toBeInTheDocument();
  });

  it('calls openFile when file is clicked', () => {
    const openFileSpy = vi.fn();
    useWorkspaceStore.setState({ openFile: openFileSpy });

    render(<FileTreeExplorer />);
    fireEvent.click(screen.getByText('README.md'));

    expect(openFileSpy).toHaveBeenCalledWith('C:/repo/README.md', 'README.md');
  });

  it('opens inline input for new file and submits creation', async () => {
    const createFileSpy = vi.fn().mockResolvedValue(true);
    useWorkspaceStore.setState({ createFile: createFileSpy });

    render(<FileTreeExplorer />);

    const newFileBtn = screen.getByLabelText('Создать новый файл');
    fireEvent.click(newFileBtn);

    const input = screen.getByPlaceholderText('Имя файла...');
    expect(input).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'app.ts' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(createFileSpy).toHaveBeenCalledWith('C:/repo', 'app.ts', false);
  });

  it('calls loadDirectoryTree when refresh button is clicked', () => {
    const refreshSpy = vi.fn();
    useWorkspaceStore.setState({ loadDirectoryTree: refreshSpy });

    render(<FileTreeExplorer />);
    fireEvent.click(screen.getByLabelText('Обновить структуру файлов'));

    expect(refreshSpy).toHaveBeenCalled();
  });

  it('confirms file creation via checkmark button and supports empty state folder creation', async () => {
    const createFileSpy = vi.fn().mockResolvedValue(true);
    useWorkspaceStore.setState({
      projectPath: 'C:/empty-proj',
      fileTree: {
        id: 'd:C:/empty-proj',
        name: 'empty-proj',
        path: 'C:/empty-proj',
        isDir: true,
        children: [],
      },
      createFile: createFileSpy,
      loadDirectoryTree: vi.fn(),
    });

    render(<FileTreeExplorer />);

    expect(screen.getByText('Директория пуста')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Создать папку' }));

    const folderInput = screen.getByPlaceholderText('Имя папки...');
    fireEvent.change(folderInput, { target: { value: 'utils' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить создание' }));

    expect(createFileSpy).toHaveBeenCalledWith('C:/empty-proj', 'utils', true);
  });

  it('creates file inside a specific folder via folder row action button', () => {
    const createFileSpy = vi.fn().mockResolvedValue(true);
    useWorkspaceStore.setState({ createFile: createFileSpy, loadDirectoryTree: vi.fn() });

    render(<FileTreeExplorer />);

    fireEvent.click(screen.getByRole('button', { name: 'Создать файл в src' }));
    const input = screen.getByPlaceholderText('Имя файла...');
    fireEvent.change(input, { target: { value: 'helper.ts' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить создание' }));

    expect(createFileSpy).toHaveBeenCalledWith('C:/repo/src', 'helper.ts', false);
  });

  it('renders explorer error banner and allows dismissing it', () => {
    const resetErrorSpy = vi.fn();
    useWorkspaceStore.setState({
      error: 'Ошибка создания: Файл уже существует',
      resetError: resetErrorSpy,
      loadDirectoryTree: vi.fn(),
    });

    render(<FileTreeExplorer />);

    expect(screen.getByRole('alert')).toHaveTextContent('Ошибка создания: Файл уже существует');
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть ошибку проводника' }));
    expect(resetErrorSpy).toHaveBeenCalledTimes(1);
  });

  it('shows Перезаписать and С диска buttons on stale file conflict and triggers force save', () => {
    const saveSpy = vi.fn().mockResolvedValue(true);
    const reloadSpy = vi.fn().mockResolvedValue(undefined);
    useWorkspaceStore.setState({
      error:
        'Файл был изменён на диске. Нажмите «Перезаписать» для принудительного сохранения или «С диска» для обновления.',
      staleConflictTabId: 'C:/repo/gitit.md',
      saveActiveFile: saveSpy,
      reloadOpenTabs: reloadSpy,
      loadDirectoryTree: vi.fn(),
    });

    render(<FileTreeExplorer />);

    const overwriteBtn = screen.getByRole('button', { name: 'Принудительно сохранить файл' });
    const reloadBtn = screen.getByRole('button', { name: 'Перезагрузить файл с диска' });
    expect(overwriteBtn).toBeInTheDocument();
    expect(reloadBtn).toBeInTheDocument();

    fireEvent.click(overwriteBtn);
    expect(saveSpy).toHaveBeenCalledWith(true);
  });
});
