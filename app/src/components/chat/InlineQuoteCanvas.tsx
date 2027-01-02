import type React from 'react';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';

export interface InlineQuoteItem {
  id: string;
  snippetText: string;
  authorRole?: string;
  sourceFile?: string;
  lineRange?: { start: number; end: number };
}

export interface InlineCommandChip {
  command: string; // e.g. "/skill-creator" or "/orchestrator"
  label: string; // e.g. "skill-creator" or "orchestrator"
  kind: 'skill' | 'agent' | 'rule';
}

export interface InlineQuoteCanvasHandle {
  focus: () => void;
  clear: () => void;
  insertQuote: (quote: InlineQuoteItem) => void;
  insertText: (text: string) => void;
  replaceTriggerWithChip: (triggerChar: '/' | '@', chip: InlineCommandChip) => void;
  replaceTriggerWithText: (triggerChar: '/' | '@', replacement: string) => void;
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
  onPasteImages?: (files: File[]) => void;
  onSlashTrigger?: (query: string, rect?: DOMRect) => void;
  onMentionTrigger?: (query: string, rect?: DOMRect) => void;
  onCloseMenu?: () => void;
  onKeyDownIntercept?: (e: React.KeyboardEvent<HTMLDivElement>) => boolean;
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
      onPasteImages,
      onSlashTrigger,
      onMentionTrigger,
      onCloseMenu,
      onKeyDownIntercept,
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

    // Helper to extract user text + inline command chips (ignoring quote chip DOM text & tooltips)
    const extractUserPlainText = useCallback((): string => {
      if (!editorRef.current) return '';
      let plain = '';

      const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          plain += node.textContent || '';
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as HTMLElement;
          if (el.dataset.quoteChip === 'true') {
            return;
          }
          if (el.dataset.commandChip === 'true') {
            plain += ` ${el.dataset.command || ''} `;
            return;
          }
          if (el.tagName === 'BR') {
            plain += '\n';
          } else {
            for (let i = 0; i < el.childNodes.length; i++) {
              walk(el.childNodes[i]);
            }
          }
        }
      };

      for (let i = 0; i < editorRef.current.childNodes.length; i++) {
        walk(editorRef.current.childNodes[i]);
      }
      return plain.replace(/\u00A0/g, ' ');
    }, []);

    // Helper to get serialized prompt from DOM nodes (deduplicated, zero raw chip UI leakage)
    const serializePrompt = useCallback((): string => {
      if (!editorRef.current) return '';
      let result = '';
      const seenSnippets = new Set<string>();

      const traverse = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          result += (node.textContent || '').replace(/\u00A0/g, ' ');
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as HTMLElement;
          if (el.dataset.quoteChip === 'true') {
            const snippet = (el.dataset.quoteSnippet || '').trim();
            if (snippet && !seenSnippets.has(snippet)) {
              seenSnippets.add(snippet);
              result += ` > [Цитата: ${snippet}] `;
            }
          } else if (el.dataset.commandChip === 'true') {
            const cmd = (el.dataset.command || '').trim();
            if (cmd) {
              result += ` ${cmd} `;
            }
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

      let serialized = result
        .replace(/\r\n/g, '\n')
        .replace(/\u00A0/g, ' ')
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (
        quotesRef.current.size > 0 &&
        seenSnippets.size === 0 &&
        !serialized.includes('> [Цитата:')
      ) {
        const quoteSnippets = Array.from(quotesRef.current.values())
          .map((q) => q.snippetText.trim())
          .filter((s) => {
            if (!s || seenSnippets.has(s)) return false;
            seenSnippets.add(s);
            return true;
          })
          .map((s) => `> [Цитата: ${s}]`)
          .join(' ');
        serialized = serialized ? `${serialized} ${quoteSnippets}` : quoteSnippets;
      }
      return serialized;
    }, []);

    // Check if editor is truly empty (no user text, no quote chips, and no command chips)
    const checkIsEmpty = useCallback((): boolean => {
      if (!editorRef.current) return true;
      const text = extractUserPlainText();
      const chips = editorRef.current.querySelectorAll(
        '[data-quote-chip="true"], [data-command-chip="true"]',
      );
      return text.trim().length === 0 && chips.length === 0;
    }, [extractUserPlainText]);

    // Create an inline highlighted skill / subagent chip (Antigravity reference: [<>] orchestrator)
    const createCommandChipNode = useCallback((chip: InlineCommandChip): HTMLElement => {
      const span = document.createElement('span');
      span.dataset.commandChip = 'true';
      span.dataset.command = chip.command;
      span.dataset.commandKind = chip.kind;
      span.contentEditable = 'false';
      span.className =
        'command-chip inline-flex items-center gap-1 mx-0.5 px-1.5 py-0.5 rounded-md bg-[#38BDF8]/15 text-[#38BDF8] text-xs font-sans font-medium align-baseline select-none border border-[#38BDF8]/25';
      span.title = `${chip.kind === 'agent' ? 'Субагент' : 'Скилл'}: ${chip.command}`;

      const badge = document.createElement('span');
      badge.className =
        'inline-flex items-center justify-center rounded border border-current/40 px-0.5 text-[9px] font-mono font-bold leading-tight opacity-85';
      badge.textContent = '<>';
      span.appendChild(badge);

      const labelSpan = document.createElement('span');
      labelSpan.textContent = chip.label;
      span.appendChild(labelSpan);

      return span;
    }, []);

    // Replaces the active `/query` or `@query` trigger in-place with a DOM node or plain text
    const replaceTriggerInCanvas = useCallback(
      (triggerChar: '/' | '@', replacement: Node | string) => {
        const root = editorRef.current;
        if (!root) return;

        const sel = window.getSelection();
        let targetTextNode: Text | null = null;
        let caretOffset = 0;

        // 1. Prefer saved or active caret if it is inside a Text node in our editor
        const activeRange =
          sel && sel.rangeCount > 0 && root.contains(sel.anchorNode)
            ? sel.getRangeAt(0)
            : lastSavedRangeRef.current && root.contains(lastSavedRangeRef.current.startContainer)
              ? lastSavedRangeRef.current
              : null;

        if (activeRange && activeRange.startContainer.nodeType === Node.TEXT_NODE) {
          targetTextNode = activeRange.startContainer as Text;
          caretOffset = activeRange.startOffset;
        } else {
          // Fallback: find the last text node containing the trigger
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          let current = walker.nextNode();
          while (current) {
            const parentEl = current.parentElement;
            if (
              !parentEl?.closest('[data-quote-chip="true"]') &&
              !parentEl?.closest('[data-command-chip="true"]') &&
              (current.textContent || '').includes(triggerChar)
            ) {
              targetTextNode = current as Text;
              caretOffset = (current.textContent || '').length;
            }
            current = walker.nextNode();
          }
        }

        const placeCaretAfter = (node: Node) => {
          const newRange = document.createRange();
          if (node.nodeType === Node.TEXT_NODE) {
            newRange.setStart(node, (node.textContent || '').length);
          } else {
            newRange.setStartAfter(node);
          }
          newRange.collapse(true);
          sel?.removeAllRanges();
          sel?.addRange(newRange);
          lastSavedRangeRef.current = newRange.cloneRange();
        };

        if (targetTextNode) {
          const fullText = (targetTextNode.textContent || '').replace(/\u00A0/g, ' ');
          const beforeCaret = fullText.slice(0, caretOffset);
          const afterCaret = fullText.slice(caretOffset);
          const triggerRegex = triggerChar === '/' ? /(?:^|\s)(\/[^\s]*)$/ : /(?:^|\s)(@[^\s]*)$/;
          const match = triggerRegex.exec(beforeCaret);

          if (match) {
            const tokenLen = match[1].length;
            const prefixText = beforeCaret.slice(0, beforeCaret.length - tokenLen);
            targetTextNode.textContent = prefixText;

            if (typeof replacement === 'string') {
              const suffix = afterCaret.startsWith(' ') ? afterCaret : afterCaret;
              targetTextNode.textContent = `${prefixText}${replacement}${suffix}`;
              const newPos = prefixText.length + replacement.length;
              const newRange = document.createRange();
              newRange.setStart(targetTextNode, newPos);
              newRange.collapse(true);
              sel?.removeAllRanges();
              sel?.addRange(newRange);
              lastSavedRangeRef.current = newRange.cloneRange();
            } else {
              const spaceNode = document.createTextNode(
                afterCaret ? ` ${afterCaret.trimStart()}` : ' ',
              );
              targetTextNode.after(replacement, spaceNode);
              const newRange = document.createRange();
              newRange.setStart(spaceNode, 1);
              newRange.collapse(true);
              sel?.removeAllRanges();
              sel?.addRange(newRange);
              lastSavedRangeRef.current = newRange.cloneRange();
            }

            setIsEmpty(checkIsEmpty());
            onChange?.(extractUserPlainText());
            root.focus();
            return;
          }
        }

        // Fallback if no matching trigger text was found: append cleanly at end
        if (typeof replacement === 'string') {
          const textNode = document.createTextNode(replacement);
          root.appendChild(textNode);
          placeCaretAfter(textNode);
        } else {
          const spaceNode = document.createTextNode(' ');
          root.appendChild(replacement);
          root.appendChild(spaceNode);
          placeCaretAfter(spaceNode);
        }

        setIsEmpty(checkIsEmpty());
        onChange?.(extractUserPlainText());
        root.focus();
      },
      [checkIsEmpty, extractUserPlainText, onChange],
    );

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

        // Accessible hover tooltip inside chip (ignored by extractUserPlainText & serializePrompt)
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
        replaceTriggerWithChip: (triggerChar: '/' | '@', chip: InlineCommandChip) => {
          const chipNode = createCommandChipNode(chip);
          replaceTriggerInCanvas(triggerChar, chipNode);
        },
        replaceTriggerWithText: (triggerChar: '/' | '@', replacement: string) => {
          replaceTriggerInCanvas(triggerChar, replacement);
        },
        getSerializedPrompt: serializePrompt,
        isEmpty: checkIsEmpty,
      }),
      [
        checkIsEmpty,
        createCommandChipNode,
        insertQuote,
        replaceTriggerInCanvas,
        serializePrompt,
        onQuotesChange,
      ],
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
        // Only sync synthetic `change` events from test harnesses (e.g. fireEvent.change).
        // NEVER overwrite `textContent` on real browser `input` events — doing so destroys
        // quote chips and resets the caret to position 0 (especially on Space / Backspace / NBSP).
        if (e && e.type === 'change') {
          const customVal = (e as unknown as { target?: { value?: string } }).target?.value;
          if (
            typeof customVal === 'string' &&
            editorRef.current &&
            extractUserPlainText() !== customVal
          ) {
            editorRef.current.textContent = customVal;
          }
        }

        const empty = checkIsEmpty();
        setIsEmpty(empty);

        const plain = extractUserPlainText();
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

        if (lastWord.startsWith('/')) {
          onSlashTrigger?.(lastWord.slice(1));
        } else if (lastWord.startsWith('@')) {
          onMentionTrigger?.(lastWord.slice(1));
        } else if (!plain.includes('@') && !plain.includes('/')) {
          onCloseMenu?.();
        }
      },
      [checkIsEmpty, extractUserPlainText, onChange, onCloseMenu, onMentionTrigger, onSlashTrigger],
    );

    // Backward-compatible value property for testing and standard input listeners
    useEffect(() => {
      const el = editorRef.current;
      if (!el) return;
      Object.defineProperty(el, 'value', {
        get() {
          return extractUserPlainText();
        },
        set(val: string) {
          el.textContent = val;
          handleInputOrChange();
          el.dispatchEvent(new Event('input', { bubbles: true }));
        },
        configurable: true,
      });
    }, [extractUserPlainText, handleInputOrChange]);

    // Set placeholder attribute dynamically for Testing Library without TS2322
    useEffect(() => {
      if (editorRef.current && placeholder) {
        editorRef.current.setAttribute('placeholder', placeholder);
      }
    }, [placeholder]);

    // Keyboard navigation and sending
    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (onKeyDownIntercept?.(e)) {
        return;
      }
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
        } else {
          // Allow parent to send when screenshots or file context chips are attached
          onSend('');
        }
        return;
      }

      // Handle Backspace ONLY when caret is directly adjacent to a quote/command chip
      if (e.key === 'Backspace') {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          let prevChip: HTMLElement | null = null;

          const isRemovableChip = (node: Node | null | undefined): node is HTMLElement =>
            Boolean(
              node &&
                node.nodeType === Node.ELEMENT_NODE &&
                ((node as HTMLElement).dataset.quoteChip === 'true' ||
                  (node as HTMLElement).dataset.commandChip === 'true'),
            );

          if (range.startContainer.nodeType === Node.TEXT_NODE) {
            const textContent = range.startContainer.textContent || '';
            const isAtZero = range.startOffset === 0;
            const isOnlyTrailingSpacer =
              range.startOffset === 1 && (textContent === '\u00A0' || textContent === ' ');

            if (isAtZero || isOnlyTrailingSpacer) {
              const candidate =
                range.startContainer.previousSibling ||
                (isAtZero ? range.startContainer.parentElement?.previousSibling : null);
              if (isRemovableChip(candidate)) {
                prevChip = candidate;
                if (isOnlyTrailingSpacer) {
                  range.startContainer.textContent = '';
                }
              }
            }
          } else if (range.startContainer === editorRef.current && range.startOffset > 0) {
            const candidate = editorRef.current.childNodes[range.startOffset - 1];
            if (isRemovableChip(candidate)) {
              prevChip = candidate;
            }
          }

          if (prevChip) {
            e.preventDefault();
            const quoteId = prevChip.dataset.quoteId;
            prevChip.remove();
            if (quoteId) {
              quotesRef.current.delete(quoteId);
              onQuotesChange?.(Array.from(quotesRef.current.values()));
            }
            setIsEmpty(checkIsEmpty());
            onChange?.(extractUserPlainText());
            return;
          }
        }
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const clipboard = e.clipboardData;
      if (!clipboard) return;

      const pastedImages: File[] = [];
      if (clipboard.items) {
        for (let i = 0; i < clipboard.items.length; i++) {
          const item = clipboard.items[i];
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) pastedImages.push(file);
          }
        }
      }
      if (pastedImages.length === 0 && clipboard.files) {
        for (let i = 0; i < clipboard.files.length; i++) {
          const file = clipboard.files[i];
          if (file.type.startsWith('image/')) {
            pastedImages.push(file);
          }
        }
      }

      if (pastedImages.length > 0) {
        e.preventDefault();
        onPasteImages?.(pastedImages);
        return;
      }

      // Force clean plain-text paste so rich HTML / raw <img> tags never corrupt contentEditable
      const plain = clipboard.getData('text/plain');
      if (plain) {
        e.preventDefault();
        document.execCommand('insertText', false, plain);
        handleInputOrChange();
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
          onPaste={handlePaste}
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
