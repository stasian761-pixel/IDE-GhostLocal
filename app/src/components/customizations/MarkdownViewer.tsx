import { Check, Copy, ExternalLink, FileCode, FileText } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { type MarkdownBlock, type TableAlign, parseMarkdownBlocks } from './markdownParser';

interface MarkdownViewerProps {
  content: string;
  onOpenFile?: (path: string) => void;
}

const INLINE_TOKEN_RE = /(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\*[^*\s]\*)/g;
const HTTP_URL_RE = /^https?:\/\//i;

function safeDecodeUri(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function normalizeLocalFilePath(rawHref: string): string {
  let targetPath = rawHref;
  if (targetPath.startsWith('file:///')) {
    targetPath = safeDecodeUri(targetPath.slice(8));
  } else if (targetPath.startsWith('file://')) {
    targetPath = safeDecodeUri(targetPath.slice(7));
  }
  if (/^\/[a-zA-Z]:/.test(targetPath)) {
    targetPath = targetPath.slice(1);
  }
  return targetPath;
}

function getAlignClass(align: TableAlign | undefined): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

function renderFileLinkButton(
  label: string,
  href: string,
  key: string,
  onOpenLocalFile: (rawHref: string, e?: React.MouseEvent) => void,
): React.ReactNode {
  const isActionButton =
    label.toLowerCase().includes('monaco') || label.toLowerCase().includes('открыть в');
  if (isActionButton) {
    return (
      <button
        key={key}
        type="button"
        onClick={(e) => onOpenLocalFile(href, e)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 my-1 rounded-lg bg-[var(--primary)]/15 border border-[var(--primary)]/40 text-[var(--primary)] hover:bg-[var(--primary)]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] transition-all font-medium text-xs cursor-pointer shadow-xs"
        title={`Открыть ${href} в Monaco Editor`}
      >
        <FileCode className="h-4 w-4 shrink-0 text-[var(--primary)]" />
        <span>{label}</span>
      </button>
    );
  }
  return (
    <button
      key={key}
      type="button"
      onClick={(e) => onOpenLocalFile(href, e)}
      className="inline-flex items-center gap-1 text-[var(--primary)] hover:opacity-80 underline decoration-[var(--primary)]/40 hover:decoration-[var(--primary)] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] rounded-xs transition-colors cursor-pointer text-left break-all"
      title={`Открыть в Monaco Editor: ${href}`}
    >
      <FileText className="h-3.5 w-3.5 inline shrink-0" />
      <span>{label}</span>
    </button>
  );
}

function renderLinkNode(
  label: string,
  href: string,
  key: string,
  onOpenLocalFile: (rawHref: string, e?: React.MouseEvent) => void,
): React.ReactNode {
  // Always check external http(s) URLs FIRST so web links NEVER open in Monaco Editor
  if (HTTP_URL_RE.test(href)) {
    return (
      <a
        key={key}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] rounded-xs"
      >
        <span>{label}</span>
        <ExternalLink className="h-3 w-3 inline shrink-0" />
      </a>
    );
  }

  const isFileLink =
    href.startsWith('file://') ||
    href.includes('.md') ||
    href.includes('/') ||
    href.includes('\\');

  if (isFileLink) {
    return renderFileLinkButton(label, href, key, onOpenLocalFile);
  }

  return (
    <a
      key={key}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] rounded-xs"
    >
      <span>{label}</span>
      <ExternalLink className="h-3 w-3 inline shrink-0" />
    </a>
  );
}

function renderInlineMarkdown(
  text: string,
  onOpenLocalFile: (rawHref: string, e?: React.MouseEvent) => void,
): React.ReactNode {
  const parts = text.split(INLINE_TOKEN_RE);
  let offset = 0;

  return parts.map((part) => {
    const partOffset = offset;
    offset += part.length;

    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (linkMatch) {
      return renderLinkNode(
        linkMatch[1],
        linkMatch[2],
        `link-${partOffset}-${linkMatch[2]}`,
        onOpenLocalFile,
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={`code-${partOffset}`}
          className="rounded bg-[var(--card)] border border-[var(--border)] px-1 py-0.5 font-mono text-[11px] text-[var(--primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={`bold-${partOffset}`} className="font-semibold text-[var(--foreground)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length >= 3) {
      return (
        <em key={`italic-${partOffset}`} className="italic text-[var(--foreground)]/90">
          {part.slice(1, -1)}
        </em>
      );
    }
    return part;
  });
}

function renderHeadingBlock(
  block: Extract<MarkdownBlock, { kind: 'heading' }>,
  onOpenLocalFile: (rawHref: string, e?: React.MouseEvent) => void,
): React.ReactNode {
  const inline = renderInlineMarkdown(block.text, onOpenLocalFile);
  if (block.level === 1) {
    return (
      <h1
        key={`h1-${block.lineIndex}`}
        className="text-xl font-bold text-[var(--foreground)] mt-5 mb-2 pb-1 border-b border-[var(--border)]"
      >
        {inline}
      </h1>
    );
  }
  if (block.level === 2) {
    return (
      <h2
        key={`h2-${block.lineIndex}`}
        className="text-base font-semibold text-[var(--primary)] mt-4 mb-2"
      >
        {inline}
      </h2>
    );
  }
  if (block.level === 3) {
    return (
      <h3
        key={`h3-${block.lineIndex}`}
        className="text-sm font-semibold text-[var(--accent)] mt-3 mb-1.5"
      >
        {inline}
      </h3>
    );
  }
  return (
    <h4
      key={`h4-${block.lineIndex}`}
      className="text-xs font-semibold text-[var(--foreground)] mt-2.5 mb-1"
    >
      {inline}
    </h4>
  );
}

function renderTableBlock(
  block: Extract<MarkdownBlock, { kind: 'table' }>,
  onOpenLocalFile: (rawHref: string, e?: React.MouseEvent) => void,
): React.ReactNode {
  return (
    <div
      key={`table-${block.lineIndex}`}
      className="my-3 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--card)]/40"
    >
      <table className="w-full border-collapse text-xs">
        <thead className="bg-[var(--card)] border-b border-[var(--border)]">
          <tr>
            {block.headers.map((header, colIdx) => (
              <th
                key={`th-${block.lineIndex}-${colIdx}-${header}`}
                className={`px-3 py-2 font-semibold text-[var(--foreground)] border-r border-[var(--border)]/60 last:border-r-0 ${getAlignClass(block.alignments[colIdx])}`}
              >
                {renderInlineMarkdown(header, onOpenLocalFile)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]/60">
          {block.rows.map((row, rowIdx) => (
            <tr
              key={`tr-${block.lineIndex}-${rowIdx}`}
              className="hover:bg-[var(--muted)]/40 transition-colors"
            >
              {block.headers.map((_header, colIdx) => (
                <td
                  key={`td-${block.lineIndex}-${rowIdx}-${colIdx}`}
                  className={`px-3 py-1.5 text-[var(--foreground)]/85 border-r border-[var(--border)]/40 last:border-r-0 align-top ${getAlignClass(block.alignments[colIdx])}`}
                >
                  {renderInlineMarkdown(row[colIdx] ?? '', onOpenLocalFile)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderCodeBlockNode(
  block: Extract<MarkdownBlock, { kind: 'code' }>,
  codeIdx: number,
  copiedCodeIdx: number | null,
  onCopyCode: (code: string, idx: number) => void,
): React.ReactNode {
  return (
    <div
      key={`code-${block.lineIndex}`}
      className="my-3 rounded-lg border border-[var(--border)] bg-[var(--background)] overflow-hidden"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[11px] text-[var(--muted-foreground)]">
        <span className="font-mono">{block.language || 'text'}</span>
        <button
          type="button"
          onClick={() => onCopyCode(block.code, codeIdx)}
          aria-label="Копировать код"
          className="flex items-center gap-1 hover:text-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] rounded-xs transition-colors cursor-pointer"
        >
          {copiedCodeIdx === codeIdx ? (
            <>
              <Check className="h-3 w-3 text-[var(--primary)]" />
              <span className="text-[10px] text-[var(--primary)]">Скопировано</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span className="text-[10px]">Копировать</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 text-xs font-mono text-[var(--foreground)] overflow-x-auto leading-relaxed">
        {block.code}
      </pre>
    </div>
  );
}

function renderListOrQuoteBlock(
  block: Extract<MarkdownBlock, { kind: 'blockquote' | 'ul' | 'ol' }>,
  onOpenFile: (rawHref: string, e?: React.MouseEvent) => void,
): React.ReactNode {
  if (block.kind === 'blockquote') {
    return (
      <blockquote
        key={`quote-${block.lineIndex}`}
        className="my-2 border-l-2 border-[var(--primary)] bg-[var(--card)]/40 px-3 py-1.5 text-xs text-[var(--muted-foreground)] italic rounded-r space-y-1"
      >
        {block.lines.map((qLine, idx) => (
          <p key={`ql-${block.lineIndex}-${idx}-${qLine.slice(0, 16)}`}>
            {renderInlineMarkdown(qLine, onOpenFile)}
          </p>
        ))}
      </blockquote>
    );
  }
  if (block.kind === 'ul') {
    return (
      <ul
        key={`ul-${block.lineIndex}`}
        className="my-1.5 ml-5 list-disc space-y-0.5 text-xs text-[var(--foreground)]/90 leading-relaxed"
      >
        {block.items.map((item, idx) => (
          <li key={`uli-${block.lineIndex}-${idx}-${item.slice(0, 16)}`}>
            {renderInlineMarkdown(item, onOpenFile)}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ol
      key={`ol-${block.lineIndex}`}
      className="my-1.5 ml-5 list-decimal space-y-0.5 text-xs text-[var(--foreground)]/90 leading-relaxed"
    >
      {block.items.map((item, idx) => (
        <li key={`oli-${block.lineIndex}-${idx}-${item.slice(0, 16)}`}>
          {renderInlineMarkdown(item, onOpenFile)}
        </li>
      ))}
    </ol>
  );
}

function renderBlockItem(
  block: MarkdownBlock,
  codeIdx: number,
  copiedCodeIdx: number | null,
  onCopyCode: (code: string, idx: number) => void,
  onOpenFile: (rawHref: string, e?: React.MouseEvent) => void,
): React.ReactNode {
  switch (block.kind) {
    case 'code':
      return renderCodeBlockNode(block, codeIdx, copiedCodeIdx, onCopyCode);
    case 'hr':
      return <hr key={`hr-${block.lineIndex}`} className="my-3 border-[var(--border)]" />;
    case 'heading':
      return renderHeadingBlock(block, onOpenFile);
    case 'table':
      return renderTableBlock(block, onOpenFile);
    case 'blockquote':
    case 'ul':
    case 'ol':
      return renderListOrQuoteBlock(block, onOpenFile);
    case 'paragraph':
      return (
        <p
          key={`p-${block.lineIndex}`}
          className="text-xs text-[var(--foreground)]/90 leading-relaxed my-1"
        >
          {renderInlineMarkdown(block.text, onOpenFile)}
        </p>
      );
  }
}

export const MarkdownViewer: React.FC<MarkdownViewerProps> = ({ content, onOpenFile }) => {
  const [copiedCodeIdx, setCopiedCodeIdx] = useState<number | null>(null);
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  const handleCopyCode = (code: string, idx: number) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void Promise.resolve(navigator.clipboard.writeText(code)).catch(() => {});
      }
      setCopiedCodeIdx(idx);
      setTimeout(() => setCopiedCodeIdx((prev) => (prev === idx ? null : prev)), 2000);
    } catch {
      // Ignore clipboard permission errors in restricted environments
    }
  };

  const handleOpenFile = (rawHref: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const targetPath = normalizeLocalFilePath(rawHref);
    if (onOpenFile) {
      onOpenFile(targetPath);
    } else {
      useWorkspaceStore.getState().openFile(targetPath);
    }
  };

  let codeCounter = 0;

  return (
    <div className="space-y-1 select-text">
      {blocks.map((block) => {
        const currentIdx = block.kind === 'code' ? codeCounter++ : -1;
        return renderBlockItem(block, currentIdx, copiedCodeIdx, handleCopyCode, handleOpenFile);
      })}
    </div>
  );
};
