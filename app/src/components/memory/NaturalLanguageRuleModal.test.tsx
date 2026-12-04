import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRulesStore } from '../../stores/rulesStore';
import { NaturalLanguageRuleModal } from './NaturalLanguageRuleModal';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('NaturalLanguageRuleModal Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders modal when isOpen is true', () => {
    render(<NaturalLanguageRuleModal isOpen={true} onClose={vi.fn()} projectId="proj-1" />);

    expect(screen.getByText('Научить ассистента своими словами')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Всегда пиши понятным русским языком/i)).toBeInTheDocument();
    expect(screen.getByText('Понятный язык для людей')).toBeInTheDocument();
  });

  it('inserts preset into textarea on clicking preset button', () => {
    render(<NaturalLanguageRuleModal isOpen={true} onClose={vi.fn()} projectId="proj-1" />);

    const presetBtn = screen.getByText('Понятный язык для людей');
    fireEvent.click(presetBtn);

    const textarea = screen.getByPlaceholderText(
      /Всегда пиши понятным русским языком/i,
    ) as HTMLTextAreaElement;
    expect(textarea.value).toContain('Всегда пиши и отвечай простым человеческим языком');
  });

  it('calls createRule and closes on submitting valid text', async () => {
    const createRuleSpy = vi.fn().mockResolvedValue({
      id: 'rule-new',
      ruleCode: 'RUL-099',
      title: 'Всегда пиши понятно',
    });
    useRulesStore.setState({ createRule: createRuleSpy });

    const onCloseMock = vi.fn();
    render(<NaturalLanguageRuleModal isOpen={true} onClose={onCloseMock} projectId="proj-1" />);

    const textarea = screen.getByPlaceholderText(/Всегда пиши понятным русским языком/i);
    fireEvent.change(textarea, { target: { value: 'Всегда пиши понятно' } });

    const submitBtn = screen.getByText('Запомнить правило');
    fireEvent.click(submitBtn);

    expect(createRuleSpy).toHaveBeenCalledWith(
      'proj-1',
      expect.objectContaining({
        instruction: 'Всегда пиши понятно',
      }),
    );
  });
});
