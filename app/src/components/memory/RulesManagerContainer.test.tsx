import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type LearnedRule, useRulesStore } from '../../stores/rulesStore';
import { RulesManagerContainer } from './RulesManagerContainer';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('RulesManagerContainer Component (TASK-020 / FEAT-SCR06-011)', () => {
  const mockRule: LearnedRule = {
    id: 'rule-1',
    projectId: 'proj-1',
    userId: 'user-1',
    ruleCode: 'RUL-014',
    title: 'Полный запрет any',
    category: 'code_style',
    priority: 'STRICT',
    instruction: 'Категорически запрещено использовать any',
    scopeGlob: '**/*.ts',
    scopeKeywordsJson: ['any', 'ts'],
    examplesBad: 'const x: any = 1;',
    examplesGood: 'const x: unknown = 1;',
    isEnabled: true,
    isPrivate: false,
    sourceType: 'manual',
    revision: 1,
    appliedCount: 12,
    rollbackCount: 1,
    utilityScore: 0.95,
    isStale: false,
    createdAt: '2026-11-22T00:00:00Z',
    updatedAt: '2026-11-22T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useRulesStore.setState({
      rules: [mockRule],
      selectedRuleId: 'rule-1',
      searchFilter: '',
      categoryFilter: 'all',
      priorityFilter: 'all',
      isLoading: false,
      isSaving: false,
      error: null,
    });
  });

  it('renders rules list and active rule editor with details', () => {
    render(<RulesManagerContainer projectId="proj-1" />);

    expect(screen.getByText('ПРАВИЛА ПРОЕКТА (1)')).toBeInTheDocument();
    expect(screen.getAllByText('#RUL-014')).toHaveLength(2);
    expect(screen.getByDisplayValue('Полный запрет any')).toBeInTheDocument();
    expect(screen.getByText('🔴 STRICT')).toBeInTheDocument();

    // Editor fields
    expect(screen.getByDisplayValue('Полный запрет any')).toBeInTheDocument();
    expect(
      screen.getByDisplayValue('Категорически запрещено использовать any'),
    ).toBeInTheDocument();

    // Advanced technical settings
    const advancedToggle = screen.getByText(/Дополнительные технические параметры/i);
    fireEvent.click(advancedToggle);
    expect(screen.getByDisplayValue('**/*.ts')).toBeInTheDocument();
  });

  it('filters rules via search input', () => {
    render(<RulesManagerContainer projectId="proj-1" />);

    const searchInput = screen.getByPlaceholderText('Поиск по правилам (Ctrl+F)...');
    fireEvent.change(searchInput, { target: { value: 'несуществующее' } });

    expect(screen.getByText('Правила не найдены')).toBeInTheDocument();
  });

  it('toggles rule enabled switch on button click', () => {
    const toggleSpy = vi.spyOn(useRulesStore.getState(), 'toggleRule');
    render(<RulesManagerContainer projectId="proj-1" />);

    const switchBtn = screen.getByRole('switch', {
      name: 'Переключить активность правила RUL-014',
    });
    fireEvent.click(switchBtn);

    expect(toggleSpy).toHaveBeenCalledWith('proj-1', 'rule-1', false);
  });

  it('opens import modal when Import button is clicked', () => {
    render(<RulesManagerContainer projectId="proj-1" />);

    const importBtn = screen.getByRole('button', {
      name: 'Импортировать правила из .cursorrules',
    });
    fireEvent.click(importBtn);

    expect(
      screen.getByText('Импорт правил из .cursorrules', { selector: 'h2' }),
    ).toBeInTheDocument();
  });
});
