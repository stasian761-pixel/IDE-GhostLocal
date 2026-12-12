export {
  type FileDiffSidesResult,
  type LoadFileDiffSidesParams,
  loadFileDiffSides,
} from './gitDiffLoader';

export type DiffLineType = 'context' | 'added' | 'removed';

export interface DiffLine {
  type: DiffLineType;
  oldLine: number | null;
  newLine: number | null;
  content: string;
}

export interface DiffHunk {
  lines: DiffLine[];
  collapsedBefore: number;
}

export interface UnifiedDiffResult {
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

const MAX_DIFF_LINES = 3000;
const MAX_LCS_CELLS = 4_000_000;

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const trimmed = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  return trimmed.split('\n');
}

function buildFallbackMiddleDiff(
  oldMid: string[],
  newMid: string[],
  oldOffset: number,
  newOffset: number,
): DiffLine[] {
  const result: DiffLine[] = [];
  for (let i = 0; i < oldMid.length; i++) {
    result.push({ type: 'removed', oldLine: oldOffset + i + 1, newLine: null, content: oldMid[i] });
  }
  for (let j = 0; j < newMid.length; j++) {
    result.push({ type: 'added', oldLine: null, newLine: newOffset + j + 1, content: newMid[j] });
  }
  return result;
}

function buildLcsTable(oldMid: string[], newMid: string[]): Uint32Array {
  const m = oldMid.length;
  const n = newMid.length;
  const stride = n + 1;
  const dp = new Uint32Array((m + 1) * stride);

  for (let i = m - 1; i >= 0; i--) {
    const row = i * stride;
    const nextRow = (i + 1) * stride;
    for (let j = n - 1; j >= 0; j--) {
      if (oldMid[i] === newMid[j]) {
        dp[row + j] = dp[nextRow + j + 1] + 1;
      } else {
        dp[row + j] = Math.max(dp[nextRow + j], dp[row + j + 1]);
      }
    }
  }
  return dp;
}

function backtrackLcsDiff(
  oldMid: string[],
  newMid: string[],
  dp: Uint32Array,
  oldOffset: number,
  newOffset: number,
): DiffLine[] {
  const m = oldMid.length;
  const n = newMid.length;
  const stride = n + 1;
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;

  while (i < m && j < n) {
    if (oldMid[i] === newMid[j]) {
      lines.push({
        type: 'context',
        oldLine: oldOffset + i + 1,
        newLine: newOffset + j + 1,
        content: oldMid[i],
      });
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
      lines.push({
        type: 'removed',
        oldLine: oldOffset + i + 1,
        newLine: null,
        content: oldMid[i],
      });
      i++;
    } else {
      lines.push({ type: 'added', oldLine: null, newLine: newOffset + j + 1, content: newMid[j] });
      j++;
    }
  }
  while (i < m) {
    lines.push({ type: 'removed', oldLine: oldOffset + i + 1, newLine: null, content: oldMid[i] });
    i++;
  }
  while (j < n) {
    lines.push({ type: 'added', oldLine: null, newLine: newOffset + j + 1, content: newMid[j] });
    j++;
  }
  return lines;
}

function computeMiddleDiff(
  oldMid: string[],
  newMid: string[],
  oldOffset: number,
  newOffset: number,
): DiffLine[] {
  if (oldMid.length === 0 || newMid.length === 0) {
    return buildFallbackMiddleDiff(oldMid, newMid, oldOffset, newOffset);
  }
  const exceedsLimit =
    oldMid.length + newMid.length > MAX_DIFF_LINES || oldMid.length * newMid.length > MAX_LCS_CELLS;
  if (exceedsLimit) {
    return buildFallbackMiddleDiff(oldMid, newMid, oldOffset, newOffset);
  }
  const dp = buildLcsTable(oldMid, newMid);
  return backtrackLcsDiff(oldMid, newMid, dp, oldOffset, newOffset);
}

function buildHunks(allLines: DiffLine[], contextLines: number): DiffHunk[] {
  const changedIndices: number[] = [];
  for (let i = 0; i < allLines.length; i++) {
    if (allLines[i].type !== 'context') {
      changedIndices.push(i);
    }
  }
  if (changedIndices.length === 0) return [];

  const ranges: Array<[number, number]> = [];
  const safeContext = Math.max(0, contextLines);
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - safeContext);
    const end = Math.min(allLines.length - 1, idx + safeContext);
    const prev = ranges[ranges.length - 1];
    if (prev && start <= prev[1] + 1) {
      prev[1] = Math.max(prev[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  let prevEnd = -1;
  return ranges.map(([start, end]) => {
    const collapsedBefore = Math.max(0, start - prevEnd - 1);
    prevEnd = end;
    return {
      lines: allLines.slice(start, end + 1),
      collapsedBefore,
    };
  });
}

/** Computes a unified line diff with collapsed context hunks and safe large-file fallback. */
export function computeUnifiedDiff(
  original: string,
  modified: string,
  contextLines = 3,
): UnifiedDiffResult {
  const oldLines = splitLines(original);
  const newLines = splitLines(modified);

  let prefixLen = 0;
  while (
    prefixLen < oldLines.length &&
    prefixLen < newLines.length &&
    oldLines[prefixLen] === newLines[prefixLen]
  ) {
    prefixLen++;
  }

  let suffixLen = 0;
  while (
    suffixLen < oldLines.length - prefixLen &&
    suffixLen < newLines.length - prefixLen &&
    oldLines[oldLines.length - 1 - suffixLen] === newLines[newLines.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const oldMid = oldLines.slice(prefixLen, oldLines.length - suffixLen);
  const newMid = newLines.slice(prefixLen, newLines.length - suffixLen);
  if (oldMid.length === 0 && newMid.length === 0) {
    return { additions: 0, deletions: 0, hunks: [] };
  }

  const allLines: DiffLine[] = [];
  for (let i = 0; i < prefixLen; i++) {
    allLines.push({ type: 'context', oldLine: i + 1, newLine: i + 1, content: oldLines[i] });
  }
  const middle = computeMiddleDiff(oldMid, newMid, prefixLen, prefixLen);
  allLines.push(...middle);

  const oldSuffixStart = oldLines.length - suffixLen;
  const newSuffixStart = newLines.length - suffixLen;
  for (let k = 0; k < suffixLen; k++) {
    allLines.push({
      type: 'context',
      oldLine: oldSuffixStart + k + 1,
      newLine: newSuffixStart + k + 1,
      content: oldLines[oldSuffixStart + k],
    });
  }

  let additions = 0;
  let deletions = 0;
  for (const line of middle) {
    if (line.type === 'added') additions++;
    else if (line.type === 'removed') deletions++;
  }

  return {
    additions,
    deletions,
    hunks: buildHunks(allLines, contextLines),
  };
}
