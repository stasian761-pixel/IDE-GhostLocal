import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { MarkdownViewer } from './MarkdownViewer';

describe('MarkdownViewer Component (GFM tables, web links, streaming code, lists)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders standard GFM tables with inline markdown inside header and body cells', () => {
    const md = [
      '| Модуль | Статус | Документация |',
      '| :--- | :---: | ---: |',
      '| **Core** | `OK` | [Спека](https://example.com/spec) |',
      '| *UI* | `READY` | [Гайд](https://example.com/guide) |',
    ].join('\n');

    const { container } = render(<MarkdownViewer content={md} />);
    const table = container.querySelector('table');
    expect(table).toBeInTheDocument();
    expect(container.querySelectorAll('thead th')).toHaveLength(3);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.querySelector('tbody strong')).toHaveTextContent('Core');
    expect(container.querySelector('tbody em')).toHaveTextContent('UI');
    expect(container.querySelectorAll('tbody code')).toHaveLength(2);

    const specLink = screen.getByRole('link', { name: 'Спека' });
    expect(specLink).toHaveAttribute('href', 'https://example.com/spec');
    expect(specLink).toHaveAttribute('target', '_blank');
  });

  it('renders GFM tables cleanly even when blank lines appear between table rows', () => {
    const md = [
      '| Модель | Контекст | VRAM |',
      '',
      '| --- | --- | --- |',
      '',
      '| Qwen2.5-Coder-7B | 16K | 5.2 ГБ |',
      '',
      '| Qwen2.5-Coder-14B | 8K | 7.1 ГБ |',
    ].join('\n');

    const { container } = render(<MarkdownViewer content={md} />);
    const table = container.querySelector('table');
    expect(table).toBeInTheDocument();
    expect(container.querySelectorAll('thead th')).toHaveLength(3);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByText('Qwen2.5-Coder-7B')).toBeInTheDocument();
    expect(screen.getByText('Qwen2.5-Coder-14B')).toBeInTheDocument();
  });

  it('renders external https:// and http:// links as <a> without calling openFile', () => {
    const onOpenFile = vi.fn();
    const storeOpenSpy = vi.fn();
    useWorkspaceStore.setState({ openFile: storeOpenSpy });

    const md =
      'Смотри [документацию Rust](https://doc.rust-lang.org/book/ch01.md) и [локальный HTTP](http://127.0.0.1:8080/health).';

    render(<MarkdownViewer content={md} onOpenFile={onOpenFile} />);

    const rustLink = screen.getByRole('link', { name: 'документацию Rust' });
    expect(rustLink).toHaveAttribute('href', 'https://doc.rust-lang.org/book/ch01.md');
    expect(rustLink).toHaveAttribute('target', '_blank');
    expect(rustLink).toHaveAttribute('rel', 'noopener noreferrer');

    const httpLink = screen.getByRole('link', { name: 'локальный HTTP' });
    expect(httpLink).toHaveAttribute('href', 'http://127.0.0.1:8080/health');

    fireEvent.click(rustLink);
    fireEvent.click(httpLink);
    expect(onOpenFile).not.toHaveBeenCalled();
    expect(storeOpenSpy).not.toHaveBeenCalled();
  });

  it('opens local file:/// links in Monaco Editor via onOpenFile or workspaceStore.openFile', () => {
    const onOpenFile = vi.fn();
    const md = 'Открыть [README.md](file:///C:/Projects/LocalGhost/README.md)';

    render(<MarkdownViewer content={md} onOpenFile={onOpenFile} />);

    const fileBtn = screen.getByRole('button', { name: 'README.md' });
    fireEvent.click(fileBtn);

    expect(onOpenFile).toHaveBeenCalledWith('C:/Projects/LocalGhost/README.md');
  });

  it('renders unclosed streaming code block visibly without losing code buffer', () => {
    const streamingMd = [
      'Генерирую функцию:',
      '```typescript',
      'export function sum(a: number, b: number): number {',
      '  return a + b;',
    ].join('\n');

    const { container } = render(<MarkdownViewer content={streamingMd} />);
    const pre = container.querySelector('pre');
    expect(pre).toBeInTheDocument();
    expect(pre).toHaveTextContent('export function sum(a: number, b: number): number {');
    expect(pre).toHaveTextContent('return a + b;');
    expect(screen.getByText('typescript')).toBeInTheDocument();
  });

  it('renders ordered lists (<ol>), unordered lists (<ul>), #### headings, inline formatting in headings/blockquotes, and --- below line 15', () => {
    const fillerLines = Array.from({ length: 18 }, (_, i) => `Строка текста ${i + 1}`);
    const md = [
      ...fillerLines,
      '---',
      '#### Подраздел с **жирным** и `кодом`',
      '> Цитата с *курсивом* и [ссылкой](https://example.com)',
      '1. Первый шаг',
      '2. Второй шаг с **акцентом**',
      '- Пункт А',
      '- Пункт Б',
    ].join('\n');

    const { container } = render(<MarkdownViewer content={md} />);

    expect(container.querySelector('hr')).toBeInTheDocument();

    const h4 = container.querySelector('h4');
    expect(h4).toBeInTheDocument();
    expect(h4?.querySelector('strong')).toHaveTextContent('жирным');
    expect(h4?.querySelector('code')).toHaveTextContent('кодом');

    const blockquote = container.querySelector('blockquote');
    expect(blockquote).toBeInTheDocument();
    expect(blockquote?.querySelector('em')).toHaveTextContent('курсивом');
    expect(blockquote?.querySelector('a')).toHaveAttribute('href', 'https://example.com');

    const olItems = container.querySelectorAll('ol li');
    expect(olItems).toHaveLength(2);
    expect(olItems[0]).toHaveTextContent('Первый шаг');
    expect(olItems[1].querySelector('strong')).toHaveTextContent('акцентом');

    const ulItems = container.querySelectorAll('ul li');
    expect(ulItems).toHaveLength(2);
    expect(ulItems[0]).toHaveTextContent('Пункт А');
    expect(ulItems[1]).toHaveTextContent('Пункт Б');
  });

  it('handles code copy safely even when navigator.clipboard throws', () => {
    const writeText = vi.fn().mockImplementation(() => {
      throw new Error('Clipboard blocked');
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<MarkdownViewer content={'```ts\nconst x = 1;\n```'} />);

    const copyBtn = screen.getByRole('button', { name: 'Копировать код' });
    expect(() => fireEvent.click(copyBtn)).not.toThrow();
    expect(writeText).toHaveBeenCalledWith('const x = 1;');
  });

  it('keeps two consecutive GFM tables separated by a blank line as two distinct <table> elements', () => {
    const md = [
      '| Язык | Рантайм |',
      '| --- | --- |',
      '| Rust | Tauri v2 |',
      '',
      '| Бюджет | Лимит |',
      '| --- | --- |',
      '| VRAM | 7500 МБ |',
    ].join('\n');

    const { container } = render(<MarkdownViewer content={md} />);
    const tables = container.querySelectorAll('table');
    expect(tables).toHaveLength(2);
    expect(tables[0]).toHaveTextContent('Rust');
    expect(tables[0]).not.toHaveTextContent('VRAM');
    expect(tables[1]).toHaveTextContent('VRAM');
    expect(tables[1]).not.toHaveTextContent('Rust');
  });

  it('safely handles local file:/// links containing unencoded percent signs without throwing URIError', () => {
    const onOpenFile = vi.fn();
    const md = 'Отчёт [report_100%_done.md](file:///C:/Projects/report_100%_done.md)';

    render(<MarkdownViewer content={md} onOpenFile={onOpenFile} />);

    const fileBtn = screen.getByRole('button', { name: 'report_100%_done.md' });
    expect(() => fireEvent.click(fileBtn)).not.toThrow();
    expect(onOpenFile).toHaveBeenCalledWith('C:/Projects/report_100%_done.md');
  });
});
