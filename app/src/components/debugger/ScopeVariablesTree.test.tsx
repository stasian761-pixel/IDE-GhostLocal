import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DapScope, DapVariable } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { ScopeVariablesTree } from './ScopeVariablesTree';

describe('ScopeVariablesTree Component (TASK-032 / FEAT-SCR10-019)', () => {
  const loadVariablesMock = vi.fn();

  const mockScopes: DapScope[] = [
    { name: 'Local', variablesReference: 1001, expensive: false },
    { name: 'Global', variablesReference: 1002, expensive: true },
  ];

  const mockLocalVars: DapVariable[] = [
    {
      name: 'item',
      value: 'Object',
      varType: 'object',
      variablesReference: 2001,
    },
    {
      name: 'price',
      value: '1200.50',
      varType: 'number',
      variablesReference: 0,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useDebuggerStore.getState().reset();
    useDebuggerStore.setState({
      loadVariables: loadVariablesMock,
      scopes: mockScopes,
      variablesByRef: {
        1001: mockLocalVars,
      },
    });

    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn(),
      },
    });
  });

  it('renders message when scopes are empty', () => {
    useDebuggerStore.setState({ scopes: [] });
    render(<ScopeVariablesTree projectId="p-1" />);
    expect(screen.getByText(/Переменные недоступны/i)).toBeInTheDocument();
  });

  it('renders scope switcher and variables for active scope', () => {
    render(<ScopeVariablesTree projectId="p-1" />);

    expect(screen.getByRole('button', { name: 'Local' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Global' })).toBeInTheDocument();
    expect(screen.getByText('item:')).toBeInTheDocument();
    expect(screen.getByText('price:')).toBeInTheDocument();
    expect(screen.getByText('1200.50')).toBeInTheDocument();
  });

  it('expands object node and triggers loadVariables for child properties', async () => {
    render(<ScopeVariablesTree projectId="p-1" />);

    const itemNode = screen.getByText('item:').closest('div[role="treeitem"]');
    expect(itemNode).toBeInTheDocument();

    if (itemNode) {
      await act(async () => {
        fireEvent.click(itemNode);
      });
      expect(loadVariablesMock).toHaveBeenCalledWith('p-1', 2001);
    }
  });

  it('copies variable value to clipboard', () => {
    render(<ScopeVariablesTree projectId="p-1" />);

    const copyBtn = screen.getByLabelText('Скопировать значение price');
    fireEvent.click(copyBtn);

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('1200.50');
  });
});
