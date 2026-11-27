import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CustomizationItem } from '../../stores/customizationsStore';
import { SlashCommandAutocomplete } from './SlashCommandAutocomplete';

describe('SlashCommandAutocomplete Component (Antigravity Autocomplete Reference)', () => {
  const dummyItems: CustomizationItem[] = [
    {
      id: 'skill-orchestrator',
      name: 'orchestrator',
      command: '/orchestrator',
      scope: 'Built In',
      kind: 'skill',
      description: 'Оркестрация итеративной разработки',
      path: '/skills/orchestrator/SKILL.md',
    },
    {
      id: 'skill-order',
      name: 'order-check',
      command: '/order-check',
      scope: 'Workspace',
      kind: 'skill',
      description: 'Проверка порядка операций',
      path: '/skills/order-check/SKILL.md',
    },
  ];

  it('renders matching items with highlighted query and descriptions', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <SlashCommandAutocomplete
        query="or"
        items={dummyItems}
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByText('Оркестрация итеративной разработки')).toBeInTheDocument();
    expect(screen.getByText('Проверка порядка операций')).toBeInTheDocument();
  });

  it('calls onSelect when an item is clicked', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <SlashCommandAutocomplete
        query="or"
        items={dummyItems}
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    const options = screen.getAllByRole('option');
    fireEvent.click(options[0]);

    expect(onSelect).toHaveBeenCalledWith(dummyItems[0]);
  });

  it('renders helpful message when items list is empty (auto-creation hint)', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <SlashCommandAutocomplete
        query="nonexistent"
        items={[]}
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText(/\/nonexistent/i)).toBeInTheDocument();
    expect(screen.getByText(/меню Customizations/i)).toBeInTheDocument();
  });
});
