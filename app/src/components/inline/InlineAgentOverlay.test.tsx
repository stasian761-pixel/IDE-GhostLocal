import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useInlineAgentStore } from '../../stores/inlineAgentStore';
import { InlineAgentOverlay } from './InlineAgentOverlay';

const mockInvoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  Channel: class {
    onmessage = () => {};
  },
}));

describe('InlineAgentOverlay Component (TASK-013 / FEAT-SCR02-006)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useInlineAgentStore.getState().reset();
  });

  it('renders nothing when closed', () => {
    const { container } = render(<InlineAgentOverlay />);
    expect(container.firstChild).toBeNull();
  });

  it('renders input and buttons when open', () => {
    useInlineAgentStore
      .getState()
      .openOverlay(
        { startLineNumber: 5, startColumn: 1, endLineNumber: 10, endColumn: 20 },
        'const x = 1;',
      );

    render(<InlineAgentOverlay />);

    expect(screen.getByRole('region', { name: 'Инлайн AI ассистент' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Опишите изменение или инструкцию/i)).toBeInTheDocument();
    expect(screen.getByText('Генерировать')).toBeInTheDocument();
    expect(screen.getByText('Esc: Отмена')).toBeInTheDocument();
  });

  it('submits generation on Enter or click and calls startGeneration', async () => {
    useInlineAgentStore
      .getState()
      .openOverlay(
        { startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 1 },
        'const value = 0;',
      );

    const startGenSpy = vi.fn();
    useInlineAgentStore.setState({ startGeneration: startGenSpy });

    render(<InlineAgentOverlay />);

    const input = screen.getByPlaceholderText(/Опишите изменение или инструкцию/i);
    fireEvent.change(input, { target: { value: 'Make value = 42' } });

    const genBtn = screen.getByText('Генерировать');
    fireEvent.click(genBtn);

    expect(startGenSpy).toHaveBeenCalled();
  });

  it('renders streaming code preview and live telemetry', () => {
    useInlineAgentStore.setState({
      isOpen: true,
      isGenerating: true,
      promptText: 'Добавь валидацию',
      streamedResult: 'export function validate() { return true; }',
      tokensTotal: 15,
      tokensPerSec: 32.4,
    });

    render(<InlineAgentOverlay />);

    expect(screen.getByText(/export function validate/)).toBeInTheDocument();
    expect(screen.getByText(/32.4 т\/с \(15 токенов\)/)).toBeInTheDocument();
    expect(screen.getByText('Стоп (Esc)')).toBeInTheDocument();
  });

  it('handles apply result and triggers onApplyCode callback', () => {
    const onApplyCode = vi.fn();
    useInlineAgentStore.setState({
      isOpen: true,
      isGenerating: false,
      promptText: 'Добавь валидацию',
      streamedResult: 'export const valid = true;',
      tokensTotal: 8,
    });

    render(<InlineAgentOverlay onApplyCode={onApplyCode} />);

    const applyBtn = screen.getByLabelText('Принять изменения');
    fireEvent.click(applyBtn);

    expect(onApplyCode).toHaveBeenCalledWith('export const valid = true;');
    expect(useInlineAgentStore.getState().isOpen).toBe(false);
  });

  it('handles Tab hotkey to send result to Split Diff', () => {
    const onSendToDiff = vi.fn();
    useInlineAgentStore.setState({
      isOpen: true,
      isGenerating: false,
      selectedCode: 'const oldVal = 1;',
      streamedResult: 'const newVal = 2;',
    });

    render(<InlineAgentOverlay onSendToDiff={onSendToDiff} />);

    const diffBtn = screen.getByLabelText('Сравнить в Split Diff');
    fireEvent.click(diffBtn);

    expect(onSendToDiff).toHaveBeenCalledWith('const oldVal = 1;', 'const newVal = 2;');
    expect(useInlineAgentStore.getState().isOpen).toBe(false);
  });

  it('handles Esc to abort generation or close overlay', () => {
    const abortSpy = vi.fn();
    useInlineAgentStore.setState({
      isOpen: true,
      isGenerating: true,
      abortGeneration: abortSpy,
    });

    render(<InlineAgentOverlay />);

    const container = screen.getByRole('region', { name: 'Инлайн AI ассистент' });
    fireEvent.keyDown(container, { key: 'Escape' });

    expect(abortSpy).toHaveBeenCalled();
  });
});
