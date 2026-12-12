import { describe, expect, it } from 'vitest';
import { computeUnifiedDiff } from './unifiedDiff';

describe('computeUnifiedDiff', () => {
  it('returns empty hunks for empty and identical inputs', () => {
    expect(computeUnifiedDiff('', '')).toEqual({
      additions: 0,
      deletions: 0,
      hunks: [],
    });

    expect(computeUnifiedDiff('alpha\nbeta\ngamma\n', 'alpha\nbeta\ngamma')).toEqual({
      additions: 0,
      deletions: 0,
      hunks: [],
    });
  });

  it('computes pure additions for new/untracked files', () => {
    const result = computeUnifiedDiff('', 'const a = 1;\nconst b = 2;\nconst c = 3;');
    expect(result.additions).toBe(3);
    expect(result.deletions).toBe(0);
    expect(result.hunks).toHaveLength(1);
    expect(result.hunks[0].collapsedBefore).toBe(0);
    expect(result.hunks[0].lines).toEqual([
      { type: 'added', oldLine: null, newLine: 1, content: 'const a = 1;' },
      { type: 'added', oldLine: null, newLine: 2, content: 'const b = 2;' },
      { type: 'added', oldLine: null, newLine: 3, content: 'const c = 3;' },
    ]);
  });

  it('computes pure deletions for removed files', () => {
    const result = computeUnifiedDiff('line 1\nline 2', '');
    expect(result.additions).toBe(0);
    expect(result.deletions).toBe(2);
    expect(result.hunks).toHaveLength(1);
    expect(result.hunks[0].lines).toEqual([
      { type: 'removed', oldLine: 1, newLine: null, content: 'line 1' },
      { type: 'removed', oldLine: 2, newLine: null, content: 'line 2' },
    ]);
  });

  it('computes mixed modifications with exact removed and added lines', () => {
    const original = ['header', 'old line 1', 'old line 2', 'footer'].join('\n');
    const modified = ['header', 'new line 1', 'new line 2', 'extra line', 'footer'].join('\n');

    const result = computeUnifiedDiff(original, modified, 1);
    expect(result.additions).toBe(3);
    expect(result.deletions).toBe(2);
    expect(result.hunks).toHaveLength(1);

    const removed = result.hunks[0].lines.filter((l) => l.type === 'removed');
    const added = result.hunks[0].lines.filter((l) => l.type === 'added');
    const context = result.hunks[0].lines.filter((l) => l.type === 'context');

    expect(removed.map((l) => l.content)).toEqual(['old line 1', 'old line 2']);
    expect(added.map((l) => l.content)).toEqual(['new line 1', 'new line 2', 'extra line']);
    expect(context.map((l) => l.content)).toEqual(['header', 'footer']);
  });

  it('splits distant changes into multiple hunks with accurate collapsedBefore counts', () => {
    const originalLines = Array.from({ length: 20 }, (_, i) => `line-${i + 1}`);
    const modifiedLines = [...originalLines];
    modifiedLines[5] = 'line-6-edited';
    modifiedLines[16] = 'line-17-edited';

    const result = computeUnifiedDiff(originalLines.join('\n'), modifiedLines.join('\n'), 2);
    expect(result.additions).toBe(2);
    expect(result.deletions).toBe(2);
    expect(result.hunks).toHaveLength(2);

    // First hunk covers indices 3..8 (lines 4..8 around edited index 5), so 3 lines collapsed before it
    expect(result.hunks[0].collapsedBefore).toBe(3);
    // Second hunk has unchanged lines between first hunk end and second hunk start
    expect(result.hunks[1].collapsedBefore).toBeGreaterThan(0);
  });

  it('uses safe linear fallback for very large files (> 3000 changed lines)', () => {
    const oldLines = Array.from({ length: 1600 }, (_, i) => `old-${i}`).join('\n');
    const newLines = Array.from({ length: 1600 }, (_, i) => `new-${i}`).join('\n');

    const result = computeUnifiedDiff(oldLines, newLines);
    expect(result.deletions).toBe(1600);
    expect(result.additions).toBe(1600);
    expect(result.hunks).toHaveLength(1);
  });
});
