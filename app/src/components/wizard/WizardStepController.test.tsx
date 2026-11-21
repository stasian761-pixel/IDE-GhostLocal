import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useWizardStore } from '../../stores/wizardStore';
import { WizardStepController } from './WizardStepController';

describe('WizardStepController Component (TASK-009 / FEAT-SCR03-005)', () => {
  beforeEach(() => {
    useWizardStore.getState().resetWizard();
  });

  it('renders all 5 steps with titles', () => {
    render(<WizardStepController />);

    expect(screen.getByText('Приватность')).toBeDefined();
    expect(screen.getByText('Аудит железа')).toBeDefined();
    expect(screen.getByText('Модель & VRAM')).toBeDefined();
    expect(screen.getByText('Бенчмарк')).toBeDefined();
    expect(screen.getByText('Готовность')).toBeDefined();
  });

  it('highlights current active step with aria-current="step"', () => {
    render(<WizardStepController />);

    const step1Btn = screen.getByRole('button', { name: /Шаг 1: Приватность/i });
    expect(step1Btn.getAttribute('aria-current')).toBe('step');

    const step2Btn = screen.getByRole('button', { name: /Шаг 2: Аудит железа/i });
    expect(step2Btn.getAttribute('aria-current')).toBeNull();
  });

  it('allows clicking on completed or unlocked steps', () => {
    render(<WizardStepController />);

    const step2Btn = screen.getByRole('button', { name: /Шаг 2: Аудит железа/i });
    expect((step2Btn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(step2Btn);
    expect(useWizardStore.getState().currentStep).toBe(2);

    // Step 4 is still locked
    const step4Btn = screen.getByRole('button', { name: /Шаг 4: Бенчмарк/i });
    expect((step4Btn as HTMLButtonElement).disabled).toBe(true);
  });
});
