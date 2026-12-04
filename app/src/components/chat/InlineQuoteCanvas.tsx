import type React from 'react';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';

export interface InlineQuoteItem {
  id: string;
  snippetText: string;
  authorRole?: string;
  sourceFile?: string;
  lineRange?: { start: number; end: number };
}

export interface InlineQuoteCanvasHandle {
  focus: () => void;
  clear: () => void;
  insertQuote: (quote: InlineQuoteItem) => void;
  insertText: (text: string) => void;
  getSerializedPrompt: () => string;
  isEmpty: () => boolean;
}

export interface InlineQuoteCanvasProps {
  id?: string;
  placeholder?: string;
  ariaLabel?: string;
  initialQuotes?: InlineQuoteItem[];
  onQuotesChange?: (quotes: InlineQuoteItem[]) => void;
  onSend: (serializedPrompt: string) => void;
  onChange?: (plainText: string) => void;
  onSlashTrigger?: (query: string, rect?: DOMRect) => void;
  onMentionTrigger?: (query: string, rect?: DOMRect) => void;
  onCloseMenu?: () => void;
  disabled?: boolean;
  minHeight?: string;
  maxHeight?: string;
  className?: string;
}

export const InlineQuoteCanvas = forwardRef<InlineQuoteCanvasHandle, InlineQuoteCanvasProps>(
  (
    {
      id = 'inline-quote-editor',
      placeholder = 'Опишите задачу (введите @ для контекста, / для команд)...',
      ariaLabel = 'Текст запроса',
      initialQuotes = [],
      onQuotesChange,
      onSend,
      onChange,
      onSlashTrigger,
      onMentionTrigger,
      onCloseMenu,
      disabled = false,
      minHeight = '44px',
      maxHeight = '192px',
      className = '',
    },
    ref,
  ) => {
    const editorRef = useRef<HTMLDivElement>(null);
    const [isEmpty, setIsEmpty] = useState(true);
    const [activeTooltip, setActiveTooltip] = useState<{
      snippetText: string;
      authorRole?: string;
      x: number;
      y: number;
    } | null>(null);
    const quotesRef = useRef<Map<string, InlineQuoteItem>>(new Map());
    const lastSavedRangeRef = useRef<Range | null>(null);
    const initialLoadedRef = useRef(false);

    const saveSelection = useCallback(() => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
        lastSavedRangeRef.current = sel.getRangeAt(0).cloneRange();
      }
    }, []);

    // Helper to get serialized prompt from DOM nodes
    const serializePrompt = useCallback((): string => {
      if (!editorRef.current) return '';
      let result = '';

      const traverse = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          result += node.textContent || '';
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as HTMLElement;
          if (el.dataset.quoteChip === 'true') {
            const snippet = el.dataset.quoteSnippet || '';
            result += ` > [Цитата: ${snippet.trim()}] `;
          } else if (el.tagName === 'BR') {
            result += '\n';
          } else if (el.tagName === 'DIV' || el.tagName === 'P') {
            if (result.length > 0 && !result.endsWith('\n')) {
              result += '\n';
            }
            for (let i = 0; i < el.childNodes.length; i++) {
              traverse(el.childNodes[i]);
            }
          } else {
            for (let i = 0; i < el.childNodes.length; i++) {
              traverse(el.childNodes[i]);
            }
          }
        }
      };

      for (let i = 0; i < editorRef.current.childNodes.length; i++) {
        traverse(editorRef.current.childNodes[i]);
      }

      if (!result.trim() && editorRef.current.textContent) {
        return editorRef.current.textContent.trim();
      }

      let serialized = result.replace(/\s+/g, ' ').trim();
      if (quotesRef.current.size > 0 && !serialized.includes('> [Цитата:')) {
        const quoteSnippets = Array.from(quotesRef.current.values())
          .map((q) => `> [Цитата: ${q.snippetText.trim()}]`)
          .join(' ');
        serialized = serialized ? `${serialized} ${quoteSnippets}` : quoteSnippets;
      }
      return serialized;
    }, []);

    // Check if editor is truly empty (no text and no quote chips)
    const checkIsEmpty = useCallback((): boolean => {
      if (!editorRef.current) return true;
      const text = editorRef.current.textContent || editorRef.current.innerText || '';
      const chips = editorRef.current.querySelectorAll('[data-quote-chip="true"]');
      return text.trim().length === 0 && chips.length === 0;
    }, []);

    // Create an inline quote chip DOM node (Screenshot 4 Reference)
    const createQuoteChipNode = useCallback(
      (quote: InlineQuoteItem): HTMLElement => {
        const chip = document.createElement('span');
        chip.dataset.quoteChip = 'true';
        chip.dataset.quoteId = quote.id;
        chip.dataset.quoteSnippet = quote.snippetText;
        chip.contentEditable = 'false';
        chip.className =
          'quote-chip group inline-flex items-center gap-1 mx-1 px-1.5 py-0.5 rounded-md bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 text-[#38BDF8] text-xs font-sans font-medium align-baseline select-none relative cursor-default transition-all border-none';

        // Quotation icon
        const quoteMark = document.createElement('span');
        quoteMark.className = 'text-[#38BDF8] font-bold text-xs leading-none';
        quoteMark.textContent = '“';
        chip.appendChild(quoteMark);

        // Truncated snippet text
        const snippetSpan = document.createElement('span');
        snippetSpan.className =
          'quote-snippet-preview truncate max-w-[150px] text-[#38BDF8] font-medium';
        snippetSpan.textContent = quote.snippetText.trim();
        chip.appendChild(snippetSpan);

        // Delete button
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className =
          'quote-chip-delete ml-1 flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-[#EF4444]/20 hover:text-[#EF4444] text-[#38BDF8]/60 transition-colors cursor-pointer text-xs font-bold leading-none';
        deleteBtn.title = 'Удалить цитату';
        deleteBtn.setAttribute('aria-label', 'Удалить цитату (сбросить цитату)');
        deleteBtn.textContent = '×';
        deleteBtn.onclick = (e) => {
          e.stopPropagation();
          setActiveTooltip(null);
          chip.remove();
          quotesRef.current.delete(quote.id);
          onQuotesChange?.(Array.from(quotesRef.current.values()));
          setIsEmpty(checkIsEmpty());
          editorRef.current?.focus();
        };
        chip.appendChild(deleteBtn);

        // Native accessibility tooltip & hover tracking
        chip.title = quote.snippetText.trim();

        chip.onmouseenter = () => {
          const rect = chip.getBoundingClientRect();
          setActiveTooltip({
            snippetText: quote.snippetText.trim(),
            authorRole: quote.authorRole,
            x: rect.left + rect.width / 2,
            y: rect.top,
          });
        };

        chip.onmouseleave = () => {
          setActiveTooltip(null);
        };

        // Floating hover tooltip (Screenshot 4 Reference)
        const tooltip = document.createElement('span');
        tooltip.setAttribute('role', 'tooltip');
        tooltip.className =
          'quote-tooltip pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-3 py-2 rounded-xl bg-[#0E141C] border border-[#334155] text-xs font-sans text-[#E2E8F0] shadow-2xl z-50 whitespace-normal max-w-xs min-w-[180px] text-left leading-relaxed backdrop-blur-md';

        const tooltipHeader = document.createElement('span');
        tooltipHeader.className =
          'block text-[10px] uppercase tracking-wider text-[#94A3B8] font-semibold mb-1 border-b border-[#1E293B] pb-0.5';
        tooltipHeader.textContent = quote.authorRole
          ? `Цитата (${quote.authorRole})`
          : 'Цитата из сообщения:';
        tooltip.appendChild(tooltipHeader);

        const tooltipBody = document.createElement('span');
        tooltipBody.className = 'block text-[#CBD5E1] font-mono text-[11px] line-clamp-4';
        tooltipBody.textContent = quote.snippetText;
        tooltip.appendChild(tooltipBody);

        // Downward pointer arrow
        const arrow = document.createElement('span');
        arrow.className =
          'absolute top-full left-1/2 -translate-x-1/2 -mt-px border-4 border-transparent border-t-[#334155]';
        tooltip.appendChild(arrow);

        chip.appendChild(tooltip);

        return chip;
      },
      [checkIsEmpty, onQuotesChange],
    );

    // Insert a quote chip into the editor
    const insertQuote = useCallback(
      (quote: InlineQuoteItem) => {
        if (!editorRef.current) return;

        // 1. Deduplication: Avoid inserting identical snippet twice
        const isDuplicate = Array.from(quotesRef.current.values()).some(
          (q) => q.snippetText.trim() === quote.snippetText.trim(),
        );
        if (isDuplicate) {
          return;
        }

        quotesRef.current.set(quote.id, quote);
        onQuotesChange?.(Array.from(quotesRef.current.values()));

        const chipNode = createQuoteChipNode(quote);
        const sel = window.getSelection();

        // 2. Intelligent Range Targetting:
        // Prefer user's active typing caret (lastSavedRangeRef) over synthetic focus at root offset 0
        let targetRange: Range | null = null;

        const hasValidSavedRange = Boolean(
          lastSavedRangeRef.current &&
            editorRef.current.contains(lastSavedRangeRef.current.commonAncestorContainer),
        );

        const isSyntheticFocusAtStart = Boolean(
          sel &&
            sel.rangeCount > 0 &&
            sel.anchorNode === editorRef.current &&
            sel.anchorOffset === 0 &&
            editorRef.current.childNodes.length > 0,
        );

        if (hasValidSavedRange) {
          targetRange = lastSavedRangeRef.current;
        } else if (
          sel &&
          sel.rangeCount > 0 &&
          editorRef.current.contains(sel.anchorNode) &&
          !isSyntheticFocusAtStart
        ) {
          targetRange = sel.getRangeAt(0);
        }

        if (targetRange) {
          targetRange.deleteContents();
          targetRange.insertNode(chipNode);

          // Add trailing space and place cursor after
          const spaceNode = document.createTextNode('\u00A0');
          chipNode.after(spaceNode);

          const newRange = document.createRange();
          newRange.setStartAfter(spaceNode);
          newRange.collapse(true);
          sel?.removeAllRanges();
          sel?.addRange(newRange);
          lastSavedRangeRef.current = newRange.cloneRange();
        } else {
          editorRef.current.appendChild(chipNode);
          const spaceNode = document.createTextNode('\u00A0');
          editorRef.current.appendChild(spaceNode);

          const newRange = document.createRange();
          newRange.setStartAfter(spaceNode);
          newRange.collapse(true);
          sel?.removeAllRanges();
          sel?.addRange(newRange);
          lastSavedRangeRef.current = newRange.cloneRange();
        }

        setIsEmpty(checkIsEmpty());
        editorRef.current.focus();
      },
      [checkIsEmpty, createQuoteChipNode, onQuotesChange],
    );

    // Imperative ref methods
    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          editorRef.current?.focus();
        },
        clear: () => {
          if (editorRef.current) {
            editorRef.current.innerHTML = '';
          }
          quotesRef.current.clear();
          setActiveTooltip(null);
          setIsEmpty(true);
          onQuotesChange?.([]);
        },
        insertQuote,
        insertText: (text: string) => {
          if (!editorRef.current) return;
          const textNode = document.createTextNode(text);
          editorRef.current.appendChild(textNode);
          setIsEmpty(checkIsEmpty());
        },
        getSerializedPrompt: serializePrompt,
        isEmpty: checkIsEmpty,
      }),
      [checkIsEmpty, insertQuote, serializePrompt, onQuotesChange],
    );

    // Handle initial quotes once on mount
    useEffect(() => {
      if (!initialLoadedRef.current && initialQuotes.length > 0) {
        initialLoadedRef.current = true;
        for (const q of initialQuotes) {
          insertQuote(q);
        }
      }
    }, [initialQuotes, insertQuote]);

    // Handle typing and trigger menus
    const handleInputOrChange = useCallback(
      (e?: React.FormEvent<HTMLDivElement>) => {
        if (e) {
          const customVal = (e as unknown as { target?: { value?: string } }).target?.value;
          if (
            customVal !== undefined &&
            editorRef.current &&
            editorRef.current.textContent !== customVal
          ) {
            editorRef.current.textContent = customVal;
          }
        }

        const empty = checkIsEmpty();
        setIsEmpty(empty);

        const plain = editorRef.current?.textContent || editorRef.current?.innerText || '';
        onChange?.(plain);

        // Detect trigger words (@ or /) around cursor or at end of text
        let lastWord = '';
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
          const range = sel.getRangeAt(0);
          const textBefore = plain.slice(0, range.startOffset || plain.length);
          const words = textBefore.split(/\s+/);
          lastWord = words.pop() || '';
        } else {
          const words = plain.trimEnd().split(/\s+/);
          lastWord = words.pop() || '';
        }

        if (lastWord.startsWith('/') && lastWord.length > 1) {
          onSlashTrigger?.(lastWord.slice(1));
        } else if (lastWord.startsWith('@')) {
          onMentionTrigger?.(lastWord.slice(1));
        } else if (!plain.includes('@') && !plain.includes('/')) {
          onCloseMenu?.();
        }
      },
      [checkIsEmpty, onChange, onCloseMenu, onMentionTrigger, onSlashTrigger],
    );

    // Backward-compatible value property for testing and standard input listeners
    useEffect(() => {
      const el = editorRef.current;
      if (!el) return;
      Object.defineProperty(el, 'value', {
        get() {
          return el.textContent || el.innerText || '';
        },
        set(val: string) {
          el.textContent = val;
          handleInputOrChange();
          el.dispatchEvent(new Event('input', { bubbles: true }));
        },
        configurable: true,
      });
    }, [handleInputOrChange]);

    // Set placeholder attribute dynamically for Testing Library without TS2322
    useEffect(() => {
      if (editorRef.current && placeholder) {
        editorRef.current.setAttribute('placeholder', placeholder);
      }
    }, [placeholder]);

    // Keyboard navigation and sending
    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const prompt = serializePrompt();
        if (prompt) {
          onSend(prompt);
          if (editorRef.current) {
            editorRef.current.innerHTML = '';
          }
          quotesRef.current.clear();
          setIsEmpty(true);
          onQuotesChange?.([]);
        }
        return;
      }

      // Handle Backspace directly after a quote chip
      if (e.key === 'Backspace') {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          const prevNode =
            range.startContainer.previousSibling ||
            (range.startContainer.nodeType === Node.TEXT_NODE && range.startOffset === 0
              ? range.startContainer.parentElement?.previousSibling
              : null);

          if (
            prevNode &&
            prevNode.nodeType === Node.ELEMENT_NODE &&
            (prevNode as HTMLElement).dataset.quoteChip === 'true'
          ) {
            e.preventDefault();
            const quoteId = (prevNode as HTMLElement).dataset.quoteId;
            prevNode.remove();
            if (quoteId) {
              quotesRef.current.delete(quoteId);
              onQuotesChange?.(Array.from(quotesRef.current.values()));
            }
            setIsEmpty(checkIsEmpty());
            return;
          }
        }
      }
    };

    return (
      <div className={`relative w-full ${className}`}>
        {/* Placeholder overlay */}
        {isEmpty && (
          <div
            data-testid="inline-canvas-placeholder"
            className="pointer-events-none absolute left-0 top-0 text-xs text-[#64748B] select-none leading-relaxed"
          >
            {placeholder}
          </div>
        )}

        {/* Floating Unclipped Tooltip (Position fixed, never clipped by overflow-y-auto, Screenshot 4 Reference) */}
        {activeTooltip && (
          <div
            data-testid="floating-quote-tooltip"
            className="fixed pointer-events-none px-3 py-2 rounded-xl bg-[#0E141C] border border-[#334155] text-xs font-sans text-[#E2E8F0] shadow-2xl z-[9999] whitespace-normal max-w-xs min-w-[200px] text-left leading-relaxed backdrop-blur-md transition-opacity duration-150 animate-in fade-in"
            style={{
              bottom: `${Math.max(10, window.innerHeight - activeTooltip.y + 8)}px`,
              left: `${Math.max(110, Math.min(window.innerWidth - 110, activeTooltip.x))}px`,
              transform: 'translateX(-50%)',
            }}
          >
            <span className="block text-[10px] uppercase tracking-wider text-[#94A3B8] font-semibold mb-1 border-b border-[#1E293B] pb-0.5">
              {activeTooltip.authorRole
                ? `Цитата (${activeTooltip.authorRole})`
                : 'Цитата из сообщения:'}
            </span>
            <span className="block text-[#CBD5E1] font-mono text-[11px] line-clamp-4">
              {activeTooltip.snippetText}
            </span>
            {/* Downward pointer arrow */}
            <span className="absolute top-full left-1/2 -translate-x-1/2 -mt-px border-4 border-transparent border-t-[#334155]" />
          </div>
        )}

        {/* Editable Rich Canvas */}
        <div
          id={id}
          ref={editorRef}
          role="textbox"
          tabIndex={0}
          contentEditable={!disabled}
          suppressContentEditableWarning
          aria-multiline="true"
          aria-label={ariaLabel}
          aria-placeholder={placeholder}
          data-placeholder={placeholder}
          onInput={handleInputOrChange}
          onChange={handleInputOrChange}
          onKeyDown={handleKeyDown}
          onKeyUp={saveSelection}
          onMouseUp={saveSelection}
          onBlur={saveSelection}
          style={{
            minHeight,
            maxHeight,
            outline: 'none',
            border: 'none',
            boxShadow: 'none',
          }}
          className="w-full overflow-y-auto bg-transparent p-0 text-xs text-[#E2E8F0] leading-relaxed no-scrollbar focus:outline-none border-none"
        />
      </div>
    );
  },
);

InlineQuoteCanvas.displayName = 'InlineQuoteCanvas';
