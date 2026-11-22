import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { UnsavedChangesConflictDialog } from './UnsavedChangesConflictDialog';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('UnsavedChangesConflictDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCheckpointStore.getState().reset();
    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'tab-1',
          filePath: 'src/main.rs',
          fileName: 'main.rs',
          isDirty: true,
          content: 'modified',
          savedContent: 'original',
          mtimeMs: 1000,
        },
      ],
    });
  });

  it('does not render when conflictDialogOpen is false', () => {
    useCheckpointStore.setState({ conflictDialogOpen: false });
    render(<UnsavedChangesConflictDialog />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders dialog with dirty files when open', () => {
    useCheckpointStore.setState({ conflictDialogOpen: true, hasUnsavedChanges: true });
    render(<UnsavedChangesConflictDialog />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Обнаружены несохраненные изменения')).toBeInTheDocument();
    expect(screen.getByText('src/main.rs')).toBeInTheDocument();
  });

  it('calls cancel when Escape is pressed or Cancel button clicked', () => {
    const onCancelMock = vi.fn();
    useCheckpointStore.setState({ conflictDialogOpen: true });
    render(<UnsavedChangesConflictDialog onCancel={onCancelMock} />);

    fireEvent.click(screen.getByText('Отмена (Esc)'));

    expect(useCheckpointStore.getState().conflictDialogOpen).toBe(false);
    expect(onCancelMock).toHaveBeenCalled();
  });

  it('calls discardAndRollback when discard button is clicked', () => {
    const discardSpy = vi.spyOn(useCheckpointStore.getState(), 'discardAndRollback');
    useCheckpointStore.setState({ conflictDialogOpen: true });
    render(<UnsavedChangesConflictDialog />);

    fireEvent.click(screen.getByText('Сбросить и откатить'));

    expect(discardSpy).toHaveBeenCalled();
  });

  it('calls saveAndRollback when save button is clicked', () => {
    const saveSpy = vi.spyOn(useCheckpointStore.getState(), 'saveAndRollback');
    useCheckpointStore.setState({ conflictDialogOpen: true });
    render(<UnsavedChangesConflictDialog />);

    fireEvent.click(screen.getByText('Сохранить и откатить'));

    expect(saveSpy).toHaveBeenCalled();
  });
});
