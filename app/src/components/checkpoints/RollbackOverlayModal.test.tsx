import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { RollbackOverlayModal } from './RollbackOverlayModal';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockImplementation(async (cmd) => {
    if (cmd === 'cmd_checkpoint_list') return [];
    return null;
  }),
}));

describe('RollbackOverlayModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCheckpointStore.getState().reset();
  });

  it('does not render when isOpen is false', () => {
    render(<RollbackOverlayModal isOpen={false} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders checkpoint list when isOpen is true', () => {
    useCheckpointStore.setState({
      checkpoints: [
        {
          id: 'cp-10',
          message: 'Стабильная версия',
          triggerType: 'manual',
          totalFiles: 3,
          compressedSizeBytes: 1024,
          createdAt: new Date().toISOString(),
        },
      ],
    });

    render(<RollbackOverlayModal isOpen={true} onClose={vi.fn()} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('История снимков и мгновенный откат')).toBeInTheDocument();
    expect(screen.getByText('Стабильная версия')).toBeInTheDocument();
  });

  it('calls triggerInstantRollback when Откатить is clicked', async () => {
    const rollbackSpy = vi
      .spyOn(useCheckpointStore.getState(), 'triggerInstantRollback')
      .mockResolvedValueOnce({
        success: true,
        restoredFilesCount: 3,
        elapsedMs: 25,
        safetyCheckpointId: 'cp-safe',
        rolledBackToCheckpointId: 'cp-10',
      });

    const onClose = vi.fn();
    useCheckpointStore.setState({
      checkpoints: [
        {
          id: 'cp-10',
          message: 'Стабильная версия',
          triggerType: 'manual',
          totalFiles: 3,
          compressedSizeBytes: 1024,
          createdAt: new Date().toISOString(),
        },
      ],
    });

    render(<RollbackOverlayModal isOpen={true} onClose={onClose} />);

    fireEvent.click(screen.getByText('Откатить'));

    expect(rollbackSpy).toHaveBeenCalledWith('cp-10');
  });
});
