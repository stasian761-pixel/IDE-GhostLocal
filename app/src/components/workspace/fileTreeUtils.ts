import type { FileTreeNode } from '../../core/ipc/types';

export interface FlatFileNode {
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  depth: number;
  gitStatus?: string | null;
}

export function flattenTree(
  node: FileTreeNode | null,
  expandedPaths: Set<string>,
  depth = 0,
): FlatFileNode[] {
  if (!node) return [];
  const result: FlatFileNode[] = [];

  // If this is the root node at depth 0, we only list its children
  if (depth === 0) {
    if (node.children) {
      for (const child of node.children) {
        result.push(...flattenTree(child, expandedPaths, 1));
      }
    }
    return result;
  }

  result.push({
    id: node.id,
    name: node.name,
    path: node.path,
    isDir: node.isDir,
    depth: depth - 1,
    gitStatus: node.gitStatus,
  });

  if (node.isDir && expandedPaths.has(node.path) && node.children) {
    for (const child of node.children) {
      result.push(...flattenTree(child, expandedPaths, depth + 1));
    }
  }

  return result;
}

export function collectAllDirPaths(node: FileTreeNode | null): string[] {
  if (!node || !node.isDir) return [];
  const paths: string[] = [];
  if (node.path) {
    paths.push(node.path);
  }
  if (node.children) {
    for (const child of node.children) {
      if (child.isDir) {
        paths.push(...collectAllDirPaths(child));
      }
    }
  }
  return paths;
}
