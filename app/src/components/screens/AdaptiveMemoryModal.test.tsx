import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRagInspectorStore } from '../../stores/ragInspectorStore';
import { useRulesStore } from '../../stores/rulesStore';
import { AdaptiveMemoryModal } from './AdaptiveMemoryModal';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('AdaptiveMemoryModal Component (SCR-06 / FEAT-SCR06-011..016)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useRulesStore.setState({
      rules: [],
      selectedRuleId: null,
      searchFilter: '',
      categoryFilter: 'all',
      priorityFilter: 'all',
      isLoading: false,
      isSaving: false,
      error: null,
    });
    useRagInspectorStore.setState({
      inspectedChunks: [],
      contextBudget: null,
      ruleConflicts: [],
      selectedChunkIds: [],
      isLoading: false,
      error: null,
    });
  });

  it('does not render when isOpen is false', () => {
    const { container } = render(
      <AdaptiveMemoryModal isOpen={false} onClose={vi.fn()} projectId="test-proj" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders modal with title and 4 tabs when isOpen is true', () => {
    render(<AdaptiveMemoryModal isOpen={true} onClose={vi.fn()} projectId="test-proj" />);

    expect(
      screen.getByText('БАЗА ЗНАНИЙ И АДАПТИВНАЯ ПАМЯТЬ', { exact: false }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Вкладка: Правила и привычки' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Вкладка: Векторный AST-индекс' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Вкладка: RAG-инспектор и токены' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Вкладка: Журнал автообучения' }),
    ).toBeInTheDocument();
  });

  it('switches between tabs on click', () => {
    render(<AdaptiveMemoryModal isOpen={true} onClose={vi.fn()} projectId="test-proj" />);

    // Click Vector AST tab
    const vectorTabBtn = screen.getByRole('button', {
      name: 'Вкладка: Векторный AST-индекс',
    });
    fireEvent.click(vectorTabBtn);

    expect(
      screen.getByText('Семантический AST-векторизатор и база знаний', {
        exact: false,
      }),
    ).toBeInTheDocument();

    // Click Chronicle tab
    const chronicleBtn = screen.getByRole('button', {
      name: 'Вкладка: Журнал автообучения',
    });
    fireEvent.click(chronicleBtn);

    expect(
      screen.getByText('Журнал автообучения и эпизодическая хроника', {
        exact: false,
      }),
    ).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    const closeSpy = vi.fn();
    render(<AdaptiveMemoryModal isOpen={true} onClose={closeSpy} projectId="test-proj" />);

    const closeBtn = screen.getByRole('button', {
      name: 'Закрыть экран базы знаний',
    });
    fireEvent.click(closeBtn);

    expect(closeSpy).toHaveBeenCalled();
  });
});
