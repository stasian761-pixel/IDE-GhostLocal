import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { LearnedRulesModal } from './LearnedRulesModal';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('LearnedRulesModal Component', () => {
  beforeEach(() => {
    useTelemetryStore.setState({
      isRulesViewerOpen: true,
      learnedRules: [
        {
          id: 'rule-1',
          ruleCategory: 'typing-strictness',
          ruleText: 'Запрещено использовать тип any в TypeScript.',
          triggerPattern: 'any',
          confidenceScore: 0.95,
          isActive: true,
          upvotes: 3,
          downvotes: 0,
          createdAt: '22.11, 14:00',
          updatedAt: '22.11, 14:00',
        },
        {
          id: 'rule-2',
          ruleCategory: 'air-gapped-violation',
          ruleText: 'Запрещены сетевые вызовы кроме 127.0.0.1.',
          triggerPattern: 'fetch',
          confidenceScore: 0.99,
          isActive: true,
          upvotes: 5,
          downvotes: 0,
          createdAt: '22.11, 14:30',
          updatedAt: '22.11, 14:30',
        },
      ],
    });
  });

  it('renders modal with rules and category badges', () => {
    render(<LearnedRulesModal />);

    expect(screen.getByText('База знаний: Заученные правила и антипаттерны')).toBeInTheDocument();
    expect(screen.getByText('@rules')).toBeInTheDocument();
    expect(screen.getByText('Запрещено использовать тип any в TypeScript.')).toBeInTheDocument();
    expect(screen.getAllByText('Строгая типизация').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Offline-First Shield').length).toBeGreaterThan(0);
  });

  it('filters rules by search query', () => {
    render(<LearnedRulesModal />);

    const searchInput = screen.getByPlaceholderText('Поиск по правилам, категориям, паттернам...');
    fireEvent.change(searchInput, { target: { value: 'TypeScript' } });

    expect(screen.getByText('Запрещено использовать тип any в TypeScript.')).toBeInTheDocument();
    expect(screen.queryByText('Запрещены сетевые вызовы кроме 127.0.0.1.')).not.toBeInTheDocument();
  });

  it('filters rules by category dropdown', () => {
    render(<LearnedRulesModal />);

    const categorySelect = screen.getByRole('combobox');
    fireEvent.change(categorySelect, { target: { value: 'air-gapped-violation' } });

    expect(screen.getByText('Запрещены сетевые вызовы кроме 127.0.0.1.')).toBeInTheDocument();
    expect(
      screen.queryByText('Запрещено использовать тип any в TypeScript.'),
    ).not.toBeInTheDocument();
  });

  it('closes modal on close button click', () => {
    render(<LearnedRulesModal />);

    const closeBtn = screen.getByLabelText('Закрыть модальное окно');
    fireEvent.click(closeBtn);

    expect(useTelemetryStore.getState().isRulesViewerOpen).toBe(false);
  });

  it('deletes a rule when clicking delete button', async () => {
    render(<LearnedRulesModal />);

    const deleteBtn = screen.getByLabelText('Удалить правило any');
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(useTelemetryStore.getState().learnedRules.some((r) => r.id === 'rule-1')).toBe(false);
    });
  });
});
