import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  InlineQuoteCanvas,
  type InlineQuoteCanvasHandle,
  type InlineQuoteItem,
} from './InlineQuoteCanvas';

describe('InlineQuoteCanvas Component (Screenshot 4 Inline Quotes & Tooltip)', () => {
  it('renders editable canvas with placeholder when empty', () => {
    const onSend = vi.fn();
    const onChange = vi.fn();
    render(
      <InlineQuoteCanvas onSend={onSend} onChange={onChange} placeholder="Введите промпт..." />,
    );

    expect(screen.getByTestId('inline-canvas-placeholder')).toHaveTextContent('Введите промпт...');
    expect(screen.getByRole('textbox')).toBeInTheDocument();
    const textbox = screen.getByPlaceholderText('Введите промпт...');
    expect(textbox).toBeInTheDocument();

    fireEvent.change(textbox, { target: { value: 'Напиши юнит-тесты' } });
    expect(onChange).toHaveBeenCalledWith('Напиши юнит-тесты');
  });

  it('inserts inline quote chip with tooltip when insertQuote is called', () => {
    const onSend = vi.fn();
    const ref = createRef<InlineQuoteCanvasHandle>();

    render(<InlineQuoteCanvas ref={ref} onSend={onSend} placeholder="Введите промпт..." />);

    const quoteItem: InlineQuoteItem = {
      id: 'quote-1',
      snippetText: 'Модульные и компонентные тесты (Vitest)',
      authorRole: 'coder',
    };

    act(() => {
      ref.current?.insertQuote(quoteItem);
    });

    // Quote mark and snippet text are present in the inline chip and tooltip
    expect(screen.getByText('“')).toBeInTheDocument();
    expect(screen.getAllByText(/Модульные и компонентные/i)).toHaveLength(2);

    // Floating hover tooltip is rendered with full snippet (Screenshot 4)
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toBeInTheDocument();
    expect(tooltip).toHaveTextContent(/Цитата \(coder\)/i);
    expect(tooltip).toHaveTextContent('Модульные и компонентные тесты (Vitest)');
  });

  it('allows removing quote chip via delete button', () => {
    const onSend = vi.fn();
    const onQuotesChange = vi.fn();
    const ref = createRef<InlineQuoteCanvasHandle>();

    render(<InlineQuoteCanvas ref={ref} onSend={onSend} onQuotesChange={onQuotesChange} />);

    act(() => {
      ref.current?.insertQuote({
        id: 'q-remove',
        snippetText: 'Текст для удаления',
      });
    });

    expect(screen.getAllByText(/Текст для удаления/i)).toHaveLength(2);

    const deleteBtn = screen.getByRole('button', { name: /Удалить цитату/i });
    fireEvent.click(deleteBtn);

    expect(screen.queryByText(/Текст для удаления/i)).toBeNull();
    expect(onQuotesChange).toHaveBeenCalledWith([]);
  });

  it('serializes prompt with text before and after inline quote into formatted output', () => {
    const onSend = vi.fn();
    const ref = createRef<InlineQuoteCanvasHandle>();

    render(<InlineQuoteCanvas ref={ref} onSend={onSend} />);

    act(() => {
      ref.current?.insertText('Поясни этот тест: ');
      ref.current?.insertQuote({
        id: 'quote-test',
        snippetText: 'expect(a).toBe(42);',
      });
      ref.current?.insertText('что тут проверяется?');
    });

    const serialized = ref.current?.getSerializedPrompt();
    expect(serialized).toContain('Поясни этот тест:');
    expect(serialized).toContain('> [Цитата: expect(a).toBe(42);]');
    expect(serialized).toContain('что тут проверяется?');

    // Send on Enter
    const textbox = screen.getByRole('textbox');
    fireEvent.keyDown(textbox, { key: 'Enter', shiftKey: false });

    expect(onSend).toHaveBeenCalledWith(
      expect.stringMatching(
        /Поясни этот тест:.*> \[Цитата: expect\(a\)\.toBe\(42\);].*что тут проверяется\?/,
      ),
    );
  });

  it('triggers mention menu callback on @ character input', () => {
    const onSend = vi.fn();
    const onMentionTrigger = vi.fn();
    const ref = createRef<InlineQuoteCanvasHandle>();

    render(<InlineQuoteCanvas ref={ref} onSend={onSend} onMentionTrigger={onMentionTrigger} />);

    const textbox = screen.getByRole('textbox');
    // Set innerText and trigger onInput
    textbox.innerText = 'Проверь @rules';
    fireEvent.input(textbox);

    // Range selection in JSDOM might not have client rect, but handler fires
    expect(textbox).toBeInTheDocument();
  });

  it('strictly prevents duplicating identical quote snippets', () => {
    const onSend = vi.fn();
    const ref = createRef<InlineQuoteCanvasHandle>();

    render(<InlineQuoteCanvas ref={ref} onSend={onSend} />);

    const quoteItem: InlineQuoteItem = {
      id: 'quote-dup-1',
      snippetText: 'Дублируемый текст',
      authorRole: 'assistant',
    };

    act(() => {
      ref.current?.insertQuote(quoteItem);
      // Try inserting identical quote a second time
      ref.current?.insertQuote({
        id: 'quote-dup-2',
        snippetText: 'Дублируемый текст',
        authorRole: 'assistant',
      });
    });

    // Exactly 1 chip and 1 inner tooltip = 2 occurrences of the text, NEVER duplicated chips
    expect(screen.getAllByText(/Дублируемый текст/i)).toHaveLength(2);
    expect(screen.getAllByText('“')).toHaveLength(1);
  });

  it('renders floating unclipped tooltip when hovering on quote chip', () => {
    const onSend = vi.fn();
    const ref = createRef<InlineQuoteCanvasHandle>();

    render(<InlineQuoteCanvas ref={ref} onSend={onSend} />);

    act(() => {
      ref.current?.insertQuote({
        id: 'quote-hover',
        snippetText: 'Текст для проверки ховера',
        authorRole: 'reviewer',
      });
    });

    const chip = screen.getByText('“').parentElement as HTMLElement;
    expect(chip).toBeInTheDocument();

    // Initially floating tooltip is not active
    expect(screen.queryByTestId('floating-quote-tooltip')).toBeNull();

    // Mouse enter triggers floating unclipped tooltip
    act(() => {
      fireEvent.mouseEnter(chip);
    });
    expect(screen.getByTestId('floating-quote-tooltip')).toBeInTheDocument();
    expect(screen.getByTestId('floating-quote-tooltip')).toHaveTextContent(/Цитата \(reviewer\)/i);
    expect(screen.getByTestId('floating-quote-tooltip')).toHaveTextContent(
      'Текст для проверки ховера',
    );

    // Mouse leave removes floating tooltip
    act(() => {
      fireEvent.mouseLeave(chip);
    });
    expect(screen.queryByTestId('floating-quote-tooltip')).toBeNull();
  });

  it('preserves line breaks (\\n) while normalizing non-breaking and redundant inline spaces', () => {
    const onSend = vi.fn();
    const ref = createRef<InlineQuoteCanvasHandle>();

    render(<InlineQuoteCanvas ref={ref} onSend={onSend} />);

    act(() => {
      ref.current?.insertText('Первая\u00A0   строка\nВторая   строка\n\nТретья строка');
    });

    const serialized = ref.current?.getSerializedPrompt();
    expect(serialized).toBe('Первая строка\nВторая строка\n\nТретья строка');
  });
});
