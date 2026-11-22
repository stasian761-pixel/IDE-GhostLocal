import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { PostRollbackLearnModal } from './PostRollbackLearnModal';

describe('PostRollbackLearnModal (TASK-019 / FEAT-SCR04-009)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTelemetryStore.setState({
      isLearnModalOpen: false,
      activeLearnCheckpointId: null,
    });
  });

  it('does not render when modal is closed', () => {
    render(<PostRollbackLearnModal />);
    expect(screen.queryByText(/Обучить интеллект на ошибке/i)).not.toBeInTheDocument();
  });

  it('renders modal dialog when open with initial preset selected', () => {
    useTelemetryStore.setState({
      isLearnModalOpen: true,
      activeLearnCheckpointId: 'chk-test-123',
    });

    render(<PostRollbackLearnModal />);

    expect(screen.getByText('Обучить интеллект на ошибке')).toBeInTheDocument();
    expect(screen.getByText('Нарушена строгая типизация (any запрещен)')).toBeInTheDocument();
    expect(screen.getByText('Не закрыт ресурс / утечка памяти')).toBeInTheDocument();
    expect(screen.getByText('Синтаксическая или логическая ошибка')).toBeInTheDocument();
    expect(screen.getByText('Нарушен регламент Offline-First')).toBeInTheDocument();

    const textarea = screen.getByPlaceholderText(
      /Опишите, как избежать ошибки/i,
    ) as HTMLTextAreaElement;
    expect(textarea.value).toContain('категорически запрещено использовать тип any');
  });

  it('switches preset when clicking another category', () => {
    useTelemetryStore.setState({
      isLearnModalOpen: true,
      activeLearnCheckpointId: 'chk-test-123',
    });

    render(<PostRollbackLearnModal />);

    const leakPresetBtn = screen.getByText('Не закрыт ресурс / утечка памяти');
    fireEvent.click(leakPresetBtn);

    const titleInput = screen.getByLabelText(/Название правила:/i) as HTMLInputElement;
    expect(titleInput.value).toBe('Не закрыт ресурс / утечка памяти');

    const textarea = screen.getByPlaceholderText(
      /Опишите, как избежать ошибки/i,
    ) as HTMLTextAreaElement;
    expect(textarea.value).toContain('unlisten()');
  });

  it('shows validation error when instruction is empty', async () => {
    useTelemetryStore.setState({
      isLearnModalOpen: true,
      activeLearnCheckpointId: 'chk-test-123',
    });

    render(<PostRollbackLearnModal />);

    const textarea = screen.getByPlaceholderText(/Опишите, как избежать ошибки/i);
    fireEvent.change(textarea, { target: { value: '   ' } });

    const saveButton = screen.getByRole('button', {
      name: /Запомнить правило в @rules/i,
    });
    fireEvent.click(saveButton);

    expect(screen.getByText('Пожалуйста, укажите инструкцию для правила')).toBeInTheDocument();
  });

  it('calls saveErrorRule with correct payload on submit', async () => {
    const saveRuleMock = vi.fn().mockResolvedValue('rule-id-123');
    useTelemetryStore.setState({
      isLearnModalOpen: true,
      activeLearnCheckpointId: 'chk-target-88',
      saveErrorRule: saveRuleMock,
    });

    render(<PostRollbackLearnModal />);

    const saveButton = screen.getByRole('button', {
      name: /Запомнить правило в @rules/i,
    });
    fireEvent.click(saveButton);

    expect(saveRuleMock).toHaveBeenCalledWith({
      checkpointId: 'chk-target-88',
      ruleTitle: 'Нарушена строгая типизация (any запрещен)',
      ruleCategory: 'typing-strictness',
      instruction: expect.stringContaining('any'),
    });

    expect(await screen.findByText('Сохранено в @rules!')).toBeInTheDocument();
  });

  it('closes modal on cancel button click', () => {
    useTelemetryStore.setState({
      isLearnModalOpen: true,
      activeLearnCheckpointId: 'chk-test-123',
    });

    render(<PostRollbackLearnModal />);

    const cancelButton = screen.getByRole('button', { name: /Пропустить/i });
    fireEvent.click(cancelButton);

    expect(useTelemetryStore.getState().isLearnModalOpen).toBe(false);
  });

  it('closes modal on Escape key press', () => {
    useTelemetryStore.setState({
      isLearnModalOpen: true,
      activeLearnCheckpointId: 'chk-test-123',
    });

    render(<PostRollbackLearnModal />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useTelemetryStore.getState().isLearnModalOpen).toBe(false);
  });

  it('displays string error message directly from Tauri IPC failure', async () => {
    const saveRuleMock = vi.fn().mockRejectedValue('DatabaseManager не инициализирован');
    useTelemetryStore.setState({
      isLearnModalOpen: true,
      activeLearnCheckpointId: 'chk-test-123',
      saveErrorRule: saveRuleMock,
    });

    render(<PostRollbackLearnModal />);

    const saveButton = screen.getByRole('button', {
      name: /Запомнить правило в @rules/i,
    });
    fireEvent.click(saveButton);

    expect(await screen.findByText('DatabaseManager не инициализирован')).toBeInTheDocument();
  });
});
