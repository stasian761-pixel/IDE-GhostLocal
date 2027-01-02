export type TableAlign = 'left' | 'center' | 'right';

export type MarkdownBlock =
  | { kind: 'code'; language: string; code: string; lineIndex: number }
  | { kind: 'hr'; lineIndex: number }
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; text: string; lineIndex: number }
  | { kind: 'blockquote'; lines: string[]; lineIndex: number }
  | { kind: 'ul'; items: string[]; lineIndex: number }
  | { kind: 'ol'; items: string[]; lineIndex: number }
  | {
      kind: 'table';
      headers: string[];
      alignments: TableAlign[];
      rows: string[][];
      lineIndex: number;
    }
  | { kind: 'paragraph'; text: string; lineIndex: number };

const UNORDERED_ITEM_RE = /^\s*[-*•]\s+(.+)$/;
const ORDERED_ITEM_RE = /^\s*\d+\.\s+(.+)$/;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const HR_RE = /^(?:---+|\*\*\*+|___+)$/;
const SEP_CELL_RE = /^:?-{3,}:?$/;

export function parseTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

function isTableRowLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes('|')) return false;
  const cells = parseTableCells(trimmed);
  return trimmed.startsWith('|') ? cells.length >= 1 : cells.length >= 2;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = parseTableCells(trimmed);
  if (cells.length === 0) return false;
  if (cells.length === 1 && !trimmed.startsWith('|') && !trimmed.endsWith('|')) {
    return false;
  }
  return cells.every((cell) => SEP_CELL_RE.test(cell));
}

function parseAlignments(sepLine: string): TableAlign[] {
  return parseTableCells(sepLine).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function findNextNonBlank(lines: string[], from: number): number {
  let idx = from;
  while (idx < lines.length && lines[idx].trim() === '') {
    idx += 1;
  }
  return idx;
}

function tryParseTableBlock(
  lines: string[],
  start: number,
): { block: MarkdownBlock; nextIndex: number } | null {
  if (!isTableRowLine(lines[start])) return null;
  const sepIdx = findNextNonBlank(lines, start + 1);
  if (sepIdx >= lines.length || !isTableSeparatorLine(lines[sepIdx])) {
    return null;
  }

  const headers = parseTableCells(lines[start]);
  const alignments = parseAlignments(lines[sepIdx]);
  const rows: string[][] = [];
  let j = sepIdx + 1;

  while (j < lines.length) {
    if (lines[j].trim() === '') {
      const nextIdx = findNextNonBlank(lines, j + 1);
      const afterNextIdx = findNextNonBlank(lines, nextIdx + 1);
      const startsNewTable =
        afterNextIdx < lines.length && isTableSeparatorLine(lines[afterNextIdx]);
      if (
        !startsNewTable &&
        nextIdx < lines.length &&
        isTableRowLine(lines[nextIdx]) &&
        !isTableSeparatorLine(lines[nextIdx])
      ) {
        j = nextIdx;
        continue;
      }
      break;
    }
    if (isTableRowLine(lines[j]) && !isTableSeparatorLine(lines[j])) {
      rows.push(parseTableCells(lines[j]));
      j += 1;
      continue;
    }
    break;
  }

  return {
    block: { kind: 'table', headers, alignments, rows, lineIndex: start },
    nextIndex: j,
  };
}

function parseCodeBlock(
  lines: string[],
  start: number,
): { block: MarkdownBlock; nextIndex: number } {
  const language = lines[start].trim().slice(3).trim();
  const buffer: string[] = [];
  let j = start + 1;
  while (j < lines.length && !lines[j].trim().startsWith('```')) {
    buffer.push(lines[j]);
    j += 1;
  }
  // If closed, skip closing fence; if unclosed (streaming), render accumulated buffer up to EOF
  const nextIndex = j < lines.length ? j + 1 : j;
  return {
    block: { kind: 'code', language, code: buffer.join('\n'), lineIndex: start },
    nextIndex,
  };
}

function parseListBlock(
  lines: string[],
  start: number,
  kind: 'ul' | 'ol',
): { block: MarkdownBlock; nextIndex: number } {
  const regex = kind === 'ul' ? UNORDERED_ITEM_RE : ORDERED_ITEM_RE;
  const items: string[] = [];
  let j = start;
  while (j < lines.length) {
    const match = regex.exec(lines[j]);
    if (!match) break;
    items.push(match[1]);
    j += 1;
  }
  return { block: { kind, items, lineIndex: start }, nextIndex: j };
}

function parseBlockquoteBlock(
  lines: string[],
  start: number,
): { block: MarkdownBlock; nextIndex: number } {
  const quoteLines: string[] = [];
  let j = start;
  while (j < lines.length && lines[j].trim().startsWith('>')) {
    quoteLines.push(lines[j].trim().replace(/^>\s?/, ''));
    j += 1;
  }
  return { block: { kind: 'blockquote', lines: quoteLines, lineIndex: start }, nextIndex: j };
}

function parseBlockAt(
  lines: string[],
  i: number,
): { block: MarkdownBlock; nextIndex: number } {
  const line = lines[i];
  const trimmed = line.trim();

  if (trimmed.startsWith('```')) return parseCodeBlock(lines, i);
  if (HR_RE.test(trimmed)) return { block: { kind: 'hr', lineIndex: i }, nextIndex: i + 1 };

  const headingMatch = HEADING_RE.exec(line);
  if (headingMatch) {
    const level = headingMatch[1].length as 1 | 2 | 3 | 4;
    return {
      block: { kind: 'heading', level, text: headingMatch[2], lineIndex: i },
      nextIndex: i + 1,
    };
  }

  const tableParsed = tryParseTableBlock(lines, i);
  if (tableParsed) return tableParsed;

  if (trimmed.startsWith('>')) return parseBlockquoteBlock(lines, i);
  if (UNORDERED_ITEM_RE.test(line)) return parseListBlock(lines, i, 'ul');
  if (ORDERED_ITEM_RE.test(line)) return parseListBlock(lines, i, 'ol');

  return { block: { kind: 'paragraph', text: line, lineIndex: i }, nextIndex: i + 1 };
}

export function parseMarkdownBlocks(text: string): MarkdownBlock[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    if (!lines[i].trim()) {
      i += 1;
      continue;
    }
    const { block, nextIndex } = parseBlockAt(lines, i);
    blocks.push(block);
    i = nextIndex;
  }

  return blocks;
}
