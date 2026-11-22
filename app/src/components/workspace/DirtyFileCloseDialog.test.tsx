import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EditorTab } from '../../core/ipc/types';
import { DirtyFileCloseDialog } from './DirtyFileCloseDialog';

const mockTab: EditorTab = {
  id: 'tab-1',
  filePath: 'C:/repo/src/App.tsx',
  fileName: 'App.tsx',
  isDirty: true,
  mtimeMs: 12345,
  content: 'modified',
  savedContent: 'original',
};

describe('DirtyFileCloseDialog component', () => {
  it('renders file name and dialog warning', () => {
    render(
      <DirtyFileCloseDialog
        tab={mockTab}
        onSaveAndClose={vi.fn()}
        onDiscardAndClose={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText('Несохраненные изменения')).toBeInTheDocument();
    expect(screen.getByText('App.tsx')).toBeInTheDocument();
  });

  it('triggers onSaveAndClose when Save button clicked', () => {
    const onSave = vi.fn();
    render(
      <DirtyFileCloseDialog
        tab={mockTab}
        onSaveAndClose={onSave}
        onDiscardAndClose={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText('Сохранить'));
    expect(onSave).toHaveBeenCalled();
  });

  it('triggers onDiscardAndClose when Discard button clicked', () => {
    const onDiscard = vi.fn();
    render(
      <DirtyFileCloseDialog
        tab={mockTab}
        onSaveAndClose={vi.fn()}
        onDiscardAndClose={onDiscard}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText('Не сохранять'));
    expect(onDiscard).toHaveBeenCalled();
  });

  it('triggers onCancel when Cancel button clicked or Escape pressed', () => {
    const onCancel = vi.fn();
    render(
      <DirtyFileCloseDialog
        tab={mockTab}
        onSaveAndClose={vi.fn()}
        onDiscardAndClose={vi.fn()}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByText('Отмена'));
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
