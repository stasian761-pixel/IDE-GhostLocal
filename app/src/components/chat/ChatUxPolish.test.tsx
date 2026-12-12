import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { AgentMessage } from '../../core/ipc/types';
import { AgentMessagesFeed } from './AgentMessagesFeed';
import { InlineQuoteCanvas, type InlineQuoteCanvasHandle } from './InlineQuoteCanvas';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue([]),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

describe('Chat UX Polish: InlineQuoteCanvas & AgentMessagesFeed', () => {
  it('serializes an inline quote cleanly ONCE without duplicating or leaking chip UI text', () => {
    const onSend = vi.fn();
    const onChange = vi.fn();
    const canvasRef = createRef<InlineQuoteCanvasHandle>();

    render(<InlineQuoteCanvas ref={canvasRef} onSend={onSend} onChange={onChange} />);

    canvasRef.current?.insertQuote({
      id: 'q-1',
      snippetText: 'Моя обученная модель фокусируется на данных',
      authorRole: 'assistant',
    });
    canvasRef.current?.insertText('Каким годом ты обучен?');

    const prompt = canvasRef.current?.getSerializedPrompt() ?? '';
    expect(prompt).toContain('> [Цитата: Моя обученная модель фокусируется на данных]');
    expect(prompt).toContain('Каким годом ты обучен?');
    expect(prompt).not.toContain('Цитата (assistant)');
    expect(prompt).not.toContain('×');
    expect(prompt.match(/> \[Цитата:/g)?.length).toBe(1);
  });

  it('does NOT delete the quote chip when pressing Backspace inside text typed after the chip', () => {
    const onSend = vi.fn();
    const onQuotesChange = vi.fn();
    const canvasRef = createRef<InlineQuoteCanvasHandle>();

    const { container } = render(
      <InlineQuoteCanvas ref={canvasRef} onSend={onSend} onQuotesChange={onQuotesChange} />,
    );

    canvasRef.current?.insertQuote({
      id: 'q-keep',
      snippetText: 'Важный фрагмент текста',
      authorRole: 'assistant',
    });

    const editor = container.querySelector('#inline-quote-editor') as HTMLDivElement;
    const textNode = document.createTextNode('Мой вопрос после цитаты');
    editor.appendChild(textNode);

    // Place caret in the middle of the user's text (offset 10 > 0)
    const range = document.createRange();
    range.setStart(textNode, 10);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    fireEvent.keyDown(editor, { key: 'Backspace' });

    // Quote chip must still be present in the DOM!
    expect(editor.querySelectorAll('[data-quote-chip="true"]').length).toBe(1);
  });

  it('does NOT overwrite DOM or reset caret to 0 when typing Space (NBSP) inside contentEditable', () => {
    const onSend = vi.fn();
    const onChange = vi.fn();
    const canvasRef = createRef<InlineQuoteCanvasHandle>();

    const { container } = render(
      <InlineQuoteCanvas ref={canvasRef} onSend={onSend} onChange={onChange} />,
    );

    const editor = container.querySelector('#inline-quote-editor') as HTMLDivElement;
    // Simulate Chromium inserting a trailing non-breaking space (\u00A0) on Spacebar press
    const textNode = document.createTextNode('привет\u00A0');
    editor.appendChild(textNode);

    const range = document.createRange();
    range.setStart(textNode, textNode.length);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    fireEvent.input(editor);

    // The exact same textNode must remain intact (not replaced via textContent=) and caret stays at end
    expect(editor.firstChild).toBe(textNode);
    expect(window.getSelection()?.anchorOffset).toBe(textNode.length);
  });

  it('renders a collapsible «Размышления агента» spoiler for assistant <think> blocks', () => {
    const messages: AgentMessage[] = [
      {
        id: 'm-think-1',
        sessionId: 'sess-1',
        role: 'assistant',
        content:
          '<think>Пользователь спрашивает о дате обучения. Нужно ответить честно и кратко.</think>\nПривет! Я работаю локально на Qwen2.5-Coder.',
        timestamp: Date.now(),
      },
    ];

    render(<AgentMessagesFeed messages={messages} />);

    const spoilerBtn = screen.getByRole('button', { name: /Размышления агента/i });
    expect(spoilerBtn).toBeInTheDocument();
    expect(spoilerBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('agent-thinking-content')).not.toBeInTheDocument();

    fireEvent.click(spoilerBtn);
    expect(spoilerBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('agent-thinking-content')).toHaveTextContent(
      'Пользователь спрашивает о дате обучения',
    );
  });

  it('auto-scrolls to bottom while streaming tokens into the last message', () => {
    const baseMsg: AgentMessage = {
      id: 'm-stream-1',
      sessionId: 'sess-1',
      role: 'assistant',
      content: 'Начало ответа...',
      timestamp: Date.now(),
    };

    const { rerender } = render(<AgentMessagesFeed messages={[baseMsg]} />);
    const feed = screen.getByRole('feed');

    Object.defineProperty(feed, 'scrollHeight', { value: 1200, configurable: true });
    Object.defineProperty(feed, 'clientHeight', { value: 400, configurable: true });
    feed.scrollTop = 0;

    rerender(
      <AgentMessagesFeed
        messages={[{ ...baseMsg, content: 'Начало ответа... продолжение потока токенов!' }]}
      />,
    );

    expect(feed.scrollTop).toBe(1200);

    // User manually scrolls upward via mouse wheel -> auto-follow pauses!
    fireEvent.wheel(feed, { deltaY: -120 });
    feed.scrollTop = 300;
    Object.defineProperty(feed, 'scrollHeight', { value: 1800, configurable: true });

    rerender(
      <AgentMessagesFeed
        messages={[
          {
            ...baseMsg,
            content: 'Начало ответа... продолжение потока токенов! Ещё больше текста.',
          },
        ]}
      />,
    );

    // Because user scrolled up manually, scrollTop must NOT jump back to 1800!
    expect(feed.scrollTop).toBe(300);
  });

  it('replaces partial /ski trigger in-place with a highlighted inline skill chip (no /ski/skill-creator duplication)', () => {
    const onSend = vi.fn();
    const onChange = vi.fn();
    const canvasRef = createRef<InlineQuoteCanvasHandle>();

    const { container } = render(
      <InlineQuoteCanvas ref={canvasRef} onSend={onSend} onChange={onChange} />,
    );

    const editor = container.querySelector('#inline-quote-editor') as HTMLDivElement;
    const textNode = document.createTextNode('Давай /ski');
    editor.appendChild(textNode);

    const range = document.createRange();
    range.setStart(textNode, textNode.length);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    canvasRef.current?.replaceTriggerWithChip('/', {
      command: '/skill-creator',
      label: 'skill-creator',
      kind: 'skill',
    });

    const chip = editor.querySelector('[data-command-chip="true"]');
    expect(chip).toBeInTheDocument();
    expect(chip).toHaveTextContent('skill-creator');

    const serialized = canvasRef.current?.getSerializedPrompt() ?? '';
    expect(serialized).toBe('Давай /skill-creator');
    expect(serialized).not.toContain('/ski/');
  });

  it('replaces partial @ru trigger in-place with @rules: cleanly', () => {
    const onSend = vi.fn();
    const canvasRef = createRef<InlineQuoteCanvasHandle>();

    const { container } = render(<InlineQuoteCanvas ref={canvasRef} onSend={onSend} />);

    const editor = container.querySelector('#inline-quote-editor') as HTMLDivElement;
    const textNode = document.createTextNode('Проверь @ru');
    editor.appendChild(textNode);

    const range = document.createRange();
    range.setStart(textNode, textNode.length);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    canvasRef.current?.replaceTriggerWithText('@', '@rules:');

    expect(canvasRef.current?.getSerializedPrompt()).toBe('Проверь @rules:');
  });
});
