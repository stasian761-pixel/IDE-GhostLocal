import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuoteReference } from '../../stores/chatStore';
import { QuotePreviewCard } from './QuotePreviewCard';

describe('QuotePreviewCard Component (Antigravity Reference)', () => {
  it('does not render when quote is null', () => {
    const onClear = vi.fn();
    render(<QuotePreviewCard quote={null} onClear={onClear} />);

    expect(screen.queryByLabelText(/Выбранная цитата/i)).toBeNull();
  });

  it('renders snippet text and quote mark', () => {
    const quote: QuoteReference = {
      messageId: 'msg-123',
      authorRole: 'coder',
      snippetText: 'function calculateSum(a: number, b: number) { return a + b; }',
    };
    const onClear = vi.fn();

    render(<QuotePreviewCard quote={quote} onClear={onClear} />);

    expect(screen.getByText('“')).toBeInTheDocument();
    expect(
      screen.getByText('function calculateSum(a: number, b: number) { return a + b; }'),
    ).toBeInTheDocument();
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

  it('displays full context popover tooltip on mouse hover (Screenshot 4 Reference)', () => {
    const quote: QuoteReference = {
      messageId: 'msg-789',
      authorRole: 'reviewer',
      snippetText: 'Многострочный текст цитаты с подробным контекстом для проверки тултипа',
    };
    const onClear = vi.fn();

    render(<QuotePreviewCard quote={quote} onClear={onClear} />);

    const chip = screen.getByTestId('quote-preview-card');
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Hover mouse
    fireEvent.mouseEnter(chip);
    const tooltip = screen.getByRole('tooltip', { name: /Полный контекст цитаты/i });
    expect(tooltip).toBeInTheDocument();
    expect(tooltip).toHaveTextContent('Многострочный текст цитаты с подробным контекстом');
    expect(tooltip).toHaveTextContent('@reviewer');

    // Leave mouse
    fireEvent.mouseLeave(chip);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('renders string quote correctly and shows tooltip on hover', () => {
    const onClear = vi.fn();
    render(
      <QuotePreviewCard quote="Простая строковая цитата для SideQuestion" onClear={onClear} />,
    );

    expect(screen.getByText('Простая строковая цитата для SideQuestion')).toBeInTheDocument();

    const chip = screen.getByTestId('quote-preview-card');
    fireEvent.mouseEnter(chip);
    expect(screen.getByRole('tooltip')).toHaveTextContent(
      'Простая строковая цитата для SideQuestion',
    );
  });
});
