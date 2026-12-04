import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQuickOpenStore } from '../../stores/quickOpenStore';
import { QuickOpenOverlay } from './QuickOpenOverlay';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('QuickOpenOverlay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useQuickOpenStore.setState({
      isOpen: true,
      query: '',
      mode: 'files',
      selectedIndex: 0,
      fileResults: [
        {
          relative_path: 'src/main.tsx',
          file_name: 'main.tsx',
          score: 100,
          match_indices: [0, 1, 2],
          is_mru: false,
        },
      ],
      commandResults: [],
      symbolResults: [],
      checkpointResults: [],
      ragResults: [],
      isLoading: false,
      error: null,
    });
  });

  it('renders quick open overlay when isOpen is true', () => {
    render(<QuickOpenOverlay projectId="test_proj" />);

    expect(
      screen.getByRole('dialog', { name: 'Быстрый поиск файлов и командная палитра' }),
    ).toBeInTheDocument();
    expect(screen.getByText('main.tsx')).toBeInTheDocument();
  });

  it('calls onOpenFile when pressing Enter on selected file', () => {
    const onOpenFile = vi.fn();
    render(<QuickOpenOverlay projectId="test_proj" onOpenFile={onOpenFile} />);

    const dialog = screen.getByRole('dialog', { name: 'Быстрый поиск файлов и командная палитра' });
    fireEvent.keyDown(dialog, { key: 'Enter' });

    expect(onOpenFile).toHaveBeenCalledWith('src/main.tsx');
    expect(useQuickOpenStore.getState().isOpen).toBe(false);
  });

  it('calls onOpenFile with resolved path when projectId is absolute path', () => {
    const onOpenFile = vi.fn();
    render(<QuickOpenOverlay projectId="C:/repo" onOpenFile={onOpenFile} />);

    const dialog = screen.getByRole('dialog', { name: 'Быстрый поиск файлов и командная палитра' });
    fireEvent.keyDown(dialog, { key: 'Enter' });

    expect(onOpenFile).toHaveBeenCalledWith('C:/repo/src/main.tsx');
    expect(useQuickOpenStore.getState().isOpen).toBe(false);
  });

  it('calls onOpenFile on double click', () => {
    const onOpenFile = vi.fn();
    render(<QuickOpenOverlay projectId="test_proj" onOpenFile={onOpenFile} />);

    const fileButton = screen.getByText('main.tsx').closest('button');
    expect(fileButton).toBeInTheDocument();
    if (!fileButton) {
      throw new Error('Expected file button to be rendered');
    }
    fireEvent.doubleClick(fileButton);

    expect(onOpenFile).toHaveBeenCalledWith('src/main.tsx');
    expect(useQuickOpenStore.getState().isOpen).toBe(false);
  });

  it('closes overlay on Escape key', () => {
    render(<QuickOpenOverlay projectId="test_proj" />);

    const dialog = screen.getByRole('dialog', { name: 'Быстрый поиск файлов и командная палитра' });
    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(useQuickOpenStore.getState().isOpen).toBe(false);
  });
});
