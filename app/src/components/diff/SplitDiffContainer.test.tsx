import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileDiffCalculationResult } from '../../core/ipc/types';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { SplitDiffContainer } from './SplitDiffContainer';

let capturedDiffOptions: Record<string, unknown> | undefined;

vi.mock('@monaco-editor/react', () => ({
  DiffEditor: ({
    original,
    modified,
    options,
  }: {
    original?: string;
    modified?: string;
    options?: Record<string, unknown>;
  }) => {
    capturedDiffOptions = options;
    return (
      <div data-testid="monaco-diff-editor">
        <div data-testid="diff-original">{original}</div>
        <div data-testid="diff-modified">{modified}</div>
      </div>
    );
  },
  loader: {
    config: vi.fn(),
  },
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('SplitDiffContainer Component (TASK-014 / FEAT-SCR02-007)', () => {
  const mockCalculation: FileDiffCalculationResult = {
    filePath: 'src/components/Button.tsx',
    totalAdditions: 12,
    totalDeletions: 4,
    hunks: [
      {
        id: 'hunk-1',
        oldStart: 5,
        oldLinesCount: 4,
        newStart: 5,
        newLinesCount: 8,
        lines: [],
      },
      {
        id: 'hunk-2',
        oldStart: 20,
        oldLinesCount: 2,
        newStart: 24,
        newLinesCount: 4,
        lines: [],
      },
    ],
  };

  beforeEach(() => {
    capturedDiffOptions = undefined;
    vi.clearAllMocks();
    useDiffViewerStore.getState().reset();
  });

  it('renders nothing when closed', () => {
    const { container } = render(<SplitDiffContainer />);
    expect(container.firstChild).toBeNull();
  });

  it('renders diff toolbar, Monaco diff editor, and stats badges when open', () => {
    useDiffViewerStore.setState({
      isOpen: true,
      files: [
        {
          filePath: 'src/components/Button.tsx',
          fileName: 'Button.tsx',
          originalContent: 'export const Button = () => null;',
          modifiedContent: 'export const Button = () => <button>Click</button>;',
          calculation: mockCalculation,
          acceptedHunkIds: ['hunk-1', 'hunk-2'],
        },
      ],
      activeFileIndex: 0,
      renderSideBySide: true,
      promptSummary: 'Рефакторинг кнопки',
    });

    render(<SplitDiffContainer />);

    expect(screen.getByLabelText('Панель управления инспектором различий')).toBeInTheDocument();
    expect(screen.getByText('Button.tsx')).toBeInTheDocument();
    expect(screen.getByText('+12')).toBeInTheDocument();
    expect(screen.getByText('-4')).toBeInTheDocument();
    expect(screen.getByText('2/2 чанков')).toBeInTheDocument();
    expect(screen.getByText('Рефакторинг кнопки')).toBeInTheDocument();
    expect(screen.getByTestId('monaco-diff-editor')).toBeInTheDocument();
    expect(screen.getByTestId('diff-original')).toHaveTextContent(
      'export const Button = () => null;',
    );
    expect(screen.getByTestId('diff-modified')).toHaveTextContent(
      'export const Button = () => <button>Click</button>;',
    );
    expect(capturedDiffOptions?.unicodeHighlight).toEqual({
      ambiguousCharacters: false,
      invisibleCharacters: false,
      nonBasicASCII: false,
    });
  });

  it('toggles side-by-side mode on button click', () => {
    useDiffViewerStore.setState({
      isOpen: true,
      files: [
        {
          filePath: 'src/Button.tsx',
          fileName: 'Button.tsx',
          originalContent: 'old',
          modifiedContent: 'new',
          calculation: mockCalculation,
          acceptedHunkIds: ['hunk-1', 'hunk-2'],
        },
      ],
      activeFileIndex: 0,
      renderSideBySide: true,
    });

    render(<SplitDiffContainer />);

    const modeBtn = screen.getByLabelText(/Переключить в режим Inline/i);
    fireEvent.click(modeBtn);

    expect(useDiffViewerStore.getState().renderSideBySide).toBe(false);
  });

  it('renders hunk bar and allows toggling hunks for selective cherry-picking', () => {
    useDiffViewerStore.setState({
      isOpen: true,
      files: [
        {
          filePath: 'src/Button.tsx',
          fileName: 'Button.tsx',
          originalContent: 'old',
          modifiedContent: 'new',
          calculation: mockCalculation,
          acceptedHunkIds: ['hunk-1', 'hunk-2'],
        },
      ],
      activeFileIndex: 0,
      renderSideBySide: true,
    });

    render(<SplitDiffContainer />);

    // Toggle hunk 1
    const hunk1Btn = screen.getByText(/Чанк 1/i);
    fireEvent.click(hunk1Btn);
    expect(useDiffViewerStore.getState().files[0].acceptedHunkIds).toEqual(['hunk-2']);

    // Now selective apply button should appear
    expect(screen.getByText(/Принять выбранное \(1\)/i)).toBeInTheDocument();

    // Click "Снять все"
    const clearAllBtn = screen.getByText('Снять все');
    fireEvent.click(clearAllBtn);
    expect(useDiffViewerStore.getState().files[0].acceptedHunkIds).toEqual([]);

    // Click "Выбрать все"
    const selectAllBtn = screen.getByText('Выбрать все');
    fireEvent.click(selectAllBtn);
    expect(useDiffViewerStore.getState().files[0].acceptedHunkIds).toEqual(['hunk-1', 'hunk-2']);
  });

  it('triggers applyCurrentFile when clicking primary Accept button', () => {
    const applySpy = vi.fn().mockResolvedValue(true);
    useDiffViewerStore.setState({
      isOpen: true,
      files: [
        {
          filePath: 'src/Button.tsx',
          fileName: 'Button.tsx',
          originalContent: 'old',
          modifiedContent: 'new',
          calculation: mockCalculation,
          acceptedHunkIds: ['hunk-1', 'hunk-2'],
        },
      ],
      activeFileIndex: 0,
      applyCurrentFile: applySpy,
    });

    render(<SplitDiffContainer />);

    const acceptBtn = screen.getByRole('button', { name: /Принять диффы файла/i });
    fireEvent.click(acceptBtn);

    expect(applySpy).toHaveBeenCalled();
  });

  it('triggers closeDiff when clicking Reject/Close button', () => {
    const closeSpy = vi.fn();
    useDiffViewerStore.setState({
      isOpen: true,
      files: [
        {
          filePath: 'src/Button.tsx',
          fileName: 'Button.tsx',
          originalContent: 'old',
          modifiedContent: 'new',
          calculation: mockCalculation,
          acceptedHunkIds: ['hunk-1', 'hunk-2'],
        },
      ],
      activeFileIndex: 0,
      closeDiff: closeSpy,
    });

    render(<SplitDiffContainer />);

    const rejectBtn = screen.getByRole('button', { name: /Отклонить изменения/i });
    fireEvent.click(rejectBtn);

    expect(closeSpy).toHaveBeenCalled();
  });

  it('responds to global hotkeys Ctrl+Enter and Escape', () => {
    const applySpy = vi.fn().mockResolvedValue(true);
    const closeSpy = vi.fn();
    useDiffViewerStore.setState({
      isOpen: true,
      files: [
        {
          filePath: 'src/Button.tsx',
          fileName: 'Button.tsx',
          originalContent: 'old',
          modifiedContent: 'new',
          calculation: mockCalculation,
          acceptedHunkIds: ['hunk-1', 'hunk-2'],
        },
      ],
      activeFileIndex: 0,
      applyCurrentFile: applySpy,
      closeDiff: closeSpy,
    });

    render(<SplitDiffContainer />);

    // Press Ctrl+Enter
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    expect(applySpy).toHaveBeenCalled();

    // Press Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closeSpy).toHaveBeenCalled();
  });
});
