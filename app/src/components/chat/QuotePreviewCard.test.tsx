import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuoteReference } from '../../stores/chatStore';
import { QuotePreviewCard } from './QuotePreviewCard';

describe('QuotePreviewCard Component (REQ-SUB-006)', () => {
  it('does not render when quote is null', () => {
    const onClear = vi.fn();
    render(<QuotePreviewCard quote={null} onClear={onClear} />);

    expect(screen.queryByLabelText(/Выбранная цитата/i)).toBeNull();
  });

  it('renders author role badge for coder and snippet text', () => {
    const quote: QuoteReference = {
      messageId: 'msg-123',
      authorRole: 'coder',
      snippetText: 'function calculateSum(a: number, b: number) { return a + b; }',
    };
    const onClear = vi.fn();

    render(<QuotePreviewCard quote={quote} onClear={onClear} />);

    expect(screen.getByText('💻 Кодер')).toBeInTheDocument();
    expect(
      screen.getByText(/"function calculateSum\(a: number, b: number\) { return a \+ b; }"/i),
    ).toBeInTheDocument();
  });

  it('renders author role badge for user and reviewer', () => {
    const userQuote: QuoteReference = {
      messageId: 'msg-user',
      authorRole: 'user',
      snippetText: 'Сделай рефакторинг стора',
    };
    const onClear = vi.fn();

    const { rerender } = render(<QuotePreviewCard quote={userQuote} onClear={onClear} />);
    expect(screen.getByText('Вы')).toBeInTheDocument();

    const reviewerQuote: QuoteReference = {
      messageId: 'msg-rev',
      authorRole: 'reviewer',
      snippetText: 'Тест провален: ожидался статус 200',
    };
    rerender(<QuotePreviewCard quote={reviewerQuote} onClear={onClear} />);
    expect(screen.getByText('🔍 Ревьюер')).toBeInTheDocument();
  });

  it('calls onClear when clicking close button', () => {
    const quote: QuoteReference = {
      messageId: 'msg-456',
      authorRole: 'coder',
      snippetText: 'Текст сниппета',
    };
    const onClear = vi.fn();

    render(<QuotePreviewCard quote={quote} onClear={onClear} />);

    const closeBtn = screen.getByRole('button', { name: /Сбросить цитату/i });
    fireEvent.click(closeBtn);

    expect(onClear).toHaveBeenCalled();
  });
});
