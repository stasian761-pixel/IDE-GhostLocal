import { describe, expect, it } from 'vitest';
import type { FileTreeNode } from '../../core/ipc/types';
import { collectAllDirPaths, flattenTree } from './fileTreeUtils';

const mockRoot: FileTreeNode = {
  id: 'd:C:/project',
  name: 'project',
  path: 'C:/project',
  isDir: true,
  children: [
    {
      id: 'd:C:/project/src',
      name: 'src',
      path: 'C:/project/src',
      isDir: true,
      children: [
        {
          id: 'f:C:/project/src/index.ts',
          name: 'index.ts',
          path: 'C:/project/src/index.ts',
          isDir: false,
        },
      ],
    },
    {
      id: 'f:C:/project/package.json',
      name: 'package.json',
      path: 'C:/project/package.json',
      isDir: false,
    },
  ],
};

describe('fileTreeUtils', () => {
  it('flattenTree returns empty array for null', () => {
    expect(flattenTree(null, new Set())).toEqual([]);
  });

  it('flattenTree returns collapsed nodes by default', () => {
    const flat = flattenTree(mockRoot, new Set());
    expect(flat).toHaveLength(2);
    expect(flat[0].name).toBe('src');
    expect(flat[0].isDir).toBe(true);
    expect(flat[0].depth).toBe(0);
    expect(flat[1].name).toBe('package.json');
    expect(flat[1].isDir).toBe(false);
  });

  it('flattenTree includes children when dir is in expandedPaths', () => {
    const expanded = new Set(['C:/project/src']);
    const flat = flattenTree(mockRoot, expanded);
    expect(flat).toHaveLength(3);
    expect(flat[0].name).toBe('src');
    expect(flat[1].name).toBe('index.ts');
    expect(flat[1].depth).toBe(1);
    expect(flat[2].name).toBe('package.json');
  });

  it('collectAllDirPaths gathers all directory paths', () => {
    const paths = collectAllDirPaths(mockRoot);
    expect(paths).toContain('C:/project');
    expect(paths).toContain('C:/project/src');
  });
});
