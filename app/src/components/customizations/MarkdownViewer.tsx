import { Check, Copy, ExternalLink, FileCode, FileText } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useWorkspaceStore } from '../../stores/workspaceStore';

interface MarkdownViewerProps {
  content: string;
  onOpenFile?: (path: string) => void;
}

export const MarkdownViewer: React.FC<MarkdownViewerProps> = ({ content, onOpenFile }) => {
  const [copiedCodeIdx, setCopiedCodeIdx] = useState<number | null>(null);

  const handleCopyCode = (code: string, idx: number) => {
    navigator.clipboard.writeText(code);
    setCopiedCodeIdx(idx);
    setTimeout(() => setCopiedCodeIdx(null), 2000);
  };

  const handleOpenFile = (rawHref: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    let targetPath = rawHref;
    if (targetPath.startsWith('file:///')) {
      targetPath = decodeURIComponent(targetPath.slice(8));
    } else if (targetPath.startsWith('file://')) {
      targetPath = decodeURIComponent(targetPath.slice(7));
    }
    // Remove Windows leading slash if present, e.g. /F:/... -> F:/...
    if (/^\/[a-zA-Z]:/.test(targetPath)) {
      targetPath = targetPath.slice(1);
    }
    if (onOpenFile) {
      onOpenFile(targetPath);
    } else {
      useWorkspaceStore.getState().openFile(targetPath);
    }
  };

  // Basic markdown parser for headings, code blocks, lists, blockquotes, tables, and paragraphs
  const renderFormattedMarkdown = (text: string) => {
    const lines = text.split('\n');
    const elements: React.ReactNode[] = [];
    let inCodeBlock = false;
    let codeBuffer: string[] = [];
    let codeLanguage = '';
    let codeBlockIndex = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Handle Code Blocks ```
      if (line.trim().startsWith('```')) {
        if (inCodeBlock) {
          // Closing code block
          const fullCode = codeBuffer.join('\n');
          const currentIdx = codeBlockIndex++;
          elements.push(
            <div
              key={`code-${i}`}
              className="my-3 rounded-lg border border-[#1E293B] bg-[#0E141C] overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-3 py-1.5 text-[11px] text-[#94A3B8]">
                <span className="font-mono">{codeLanguage || 'text'}</span>
                <button
                  type="button"
                  onClick={() => handleCopyCode(fullCode, currentIdx)}
                  aria-label="Копировать код"
                  className="flex items-center gap-1 hover:text-[#5BF0B8] transition-colors cursor-pointer"
                >
                  {copiedCodeIdx === currentIdx ? (
                    <>
                      <Check className="h-3 w-3 text-[#5BF0B8]" />
                      <span className="text-[10px] text-[#5BF0B8]">Скопировано</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span className="text-[10px]">Копировать</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 text-xs font-mono text-[#E2E8F0] overflow-x-auto leading-relaxed">
                {fullCode}
              </pre>
            </div>,
          );
          inCodeBlock = false;
          codeBuffer = [];
          codeLanguage = '';
        } else {
          // Opening code block
          inCodeBlock = true;
          codeLanguage = line.trim().slice(3).trim();
          codeBuffer = [];
        }
        continue;
      }

      if (inCodeBlock) {
        codeBuffer.push(line);
        continue;
      }

      // Handle Frontmatter delimiters ---
      if (line.trim() === '---' && i < 15) {
        elements.push(<hr key={`hr-${i}`} className="my-3 border-[#1E293B]" />);
        continue;
      }

      // Handle Headings
      if (line.startsWith('# ')) {
        elements.push(
          <h1
            key={`h1-${i}`}
            className="text-xl font-bold text-[#E2E8F0] mt-5 mb-2 pb-1 border-b border-[#1E293B]"
          >
            {line.slice(2)}
          </h1>,
        );
        continue;
      }
      if (line.startsWith('## ')) {
        elements.push(
          <h2 key={`h2-${i}`} className="text-base font-semibold text-[#5BF0B8] mt-4 mb-2">
            {line.slice(3)}
          </h2>,
        );
        continue;
      }
      if (line.startsWith('### ')) {
        elements.push(
          <h3 key={`h3-${i}`} className="text-sm font-semibold text-[#9B77F5] mt-3 mb-1.5">
            {line.slice(4)}
          </h3>,
        );
        continue;
      }

      // Handle Blockquotes
      if (line.startsWith('> ')) {
        elements.push(
          <blockquote
            key={`quote-${i}`}
            className="my-2 border-l-2 border-[#5BF0B8] bg-[#141B24]/40 px-3 py-1.5 text-xs text-[#94A3B8] italic rounded-r"
          >
            {line.slice(2)}
          </blockquote>,
        );
        continue;
      }

      // Handle Unordered Lists
      if (
        line.trim().startsWith('- ') ||
        line.trim().startsWith('• ') ||
        line.trim().startsWith('* ')
      ) {
        const itemContent = line.trim().slice(2);
        elements.push(
          <li
            key={`li-${i}`}
            className="ml-4 list-disc text-xs text-[#CBD5E1] my-0.5 leading-relaxed"
          >
            {renderInlineMarkdown(itemContent)}
          </li>,
        );
        continue;
      }

      // Handle Empty lines
      if (!line.trim()) {
        elements.push(<div key={`empty-${i}`} className="h-2" />);
        continue;
      }

      // Regular Paragraphs
      elements.push(
        <p key={`p-${i}`} className="text-xs text-[#CBD5E1] leading-relaxed my-1">
          {renderInlineMarkdown(line)}
        </p>,
      );
    }

    return elements;
  };

  // Helper for inline `code`, **bold**, and [link](url)
  const renderInlineMarkdown = (text: string): React.ReactNode => {
    const parts = text.split(/(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*)/g);
    let offset = 0;
    return parts.map((part) => {
      const partOffset = offset;
      offset += part.length;

      // 1. Markdown link: [text](href)
      const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const label = linkMatch[1];
        const href = linkMatch[2];

        const isFileLink =
          href.startsWith('file://') ||
          href.includes('.md') ||
          href.includes('/') ||
          href.includes('\\');

        if (isFileLink) {
          const isActionButton =
            label.toLowerCase().includes('monaco') || label.toLowerCase().includes('открыть в');

          if (isActionButton) {
            return (
              <button
                key={`btn-file-${partOffset}-${href}`}
                type="button"
                onClick={(e) => handleOpenFile(href, e)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 my-1 rounded-lg bg-[#123B2E] border border-[#5BF0B8]/40 text-[#5BF0B8] hover:bg-[#154637] transition-all font-medium text-xs cursor-pointer shadow-xs"
                title={`Открыть ${href} в Monaco Editor`}
              >
                <FileCode className="h-4 w-4 shrink-0 text-[#5BF0B8]" />
                <span>{label}</span>
              </button>
            );
          }

          return (
            <button
              key={`link-file-${partOffset}-${href}`}
              type="button"
              onClick={(e) => handleOpenFile(href, e)}
              className="inline-flex items-center gap-1 text-[#5BF0B8] hover:text-[#5BF0B8]/80 underline decoration-[#5BF0B8]/40 hover:decoration-[#5BF0B8] font-medium transition-colors cursor-pointer text-left break-all"
              title={`Открыть в Monaco Editor: ${href}`}
            >
              <FileText className="h-3.5 w-3.5 inline shrink-0" />
              <span>{label}</span>
            </button>
          );
        }

        // External or web link
        return (
          <a
            key={`link-${partOffset}-${href}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline"
          >
            <span>{label}</span>
            <ExternalLink className="h-3 w-3 inline" />
          </a>
        );
      }

      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code
            key={`inline-code-${partOffset}-${part}`}
            className="rounded bg-[#141B24] border border-[#1E293B] px-1 py-0.5 font-mono text-[11px] text-[#5BF0B8]"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong
            key={`inline-bold-${partOffset}-${part}`}
            className="font-semibold text-[#E2E8F0]"
          >
            {part.slice(2, -2)}
          </strong>
        );
      }
      return part;
    });
  };

  return <div className="space-y-0.5 select-text">{renderFormattedMarkdown(content)}</div>;
};
