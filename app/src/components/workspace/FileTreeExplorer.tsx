import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { getFileIcon } from './EditorTabsBar';
import { type FlatFileNode, flattenTree } from './fileTreeUtils';

interface CreateItemState {
  parentPath: string;
  isDir: boolean;
}

export const FileTreeExplorer: React.FC = () => {
  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const fileTree = useWorkspaceStore((state) => state.fileTree);
  const isLoadingTree = useWorkspaceStore((state) => state.isLoadingTree);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const loadDirectoryTree = useWorkspaceStore((state) => state.loadDirectoryTree);
  const openFile = useWorkspaceStore((state) => state.openFile);
  const createFile = useWorkspaceStore((state) => state.createFile);
  const deletePath = useWorkspaceStore((state) => state.deletePath);
  const renamePath = useWorkspaceStore((state) => state.renamePath);

  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [createState, setCreateState] = useState<CreateItemState | null>(null);
  const [createName, setCreateName] = useState('');
  const [renamingNode, setRenamingNode] = useState<FlatFileNode | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const parentRef = useRef<HTMLDivElement>(null);
  const createInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (createState) {
      createInputRef.current?.focus();
    }
  }, [createState]);

  useEffect(() => {
    if (renamingNode) {
      renameInputRef.current?.focus();
    }
  }, [renamingNode]);

  const flatNodes = useMemo(() => flattenTree(fileTree, expandedPaths), [fileTree, expandedPaths]);

  const rowVirtualizer = useVirtualizer({
    count: flatNodes.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 10,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();
  // In jsdom or initial zero-height tick, fallback to all nodes so tests and SSR work seamlessly
  const itemsToRender =
    virtualItems.length > 0
      ? virtualItems
      : flatNodes.map((_, index) => ({
          index,
          start: index * 26,
          size: 26,
        }));

  const toggleFolder = (path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const handleNodeClick = (node: FlatFileNode) => {
    setSelectedPath(node.path);
    if (node.isDir) {
      toggleFolder(node.path);
    } else {
      openFile(node.path, node.name);
    }
  };

  const handleStartCreate = (isDir: boolean) => {
    const parent =
      selectedPath && expandedPaths.has(selectedPath)
        ? selectedPath
        : projectPath || (fileTree ? fileTree.path : '');
    setCreateState({ parentPath: parent, isDir });
    setCreateName('');
  };

  const handleConfirmCreate = async () => {
    if (!createState || !createName.trim()) {
      setCreateState(null);
      return;
    }
    await createFile(createState.parentPath, createName.trim(), createState.isDir);
    setExpandedPaths((prev) => new Set([...prev, createState.parentPath]));
    setCreateState(null);
    setCreateName('');
  };

  const handleConfirmRename = async () => {
    if (!renamingNode || !renameValue.trim() || renameValue === renamingNode.name) {
      setRenamingNode(null);
      return;
    }
    const separator = renamingNode.path.includes('\\') ? '\\' : '/';
    const parts = renamingNode.path.split(/[\\/]/);
    parts.pop();
    const newPath = `${parts.join(separator)}${separator}${renameValue.trim()}`;
    await renamePath(renamingNode.path, newPath);
    setRenamingNode(null);
    setRenameValue('');
  };

  const projectName = projectPath?.split(/[\\/]/).pop() || fileTree?.name || 'ПРОЕКТ';

  return (
    <div className="flex h-full w-full flex-col bg-[#141B24] border-r border-[#1E293B] select-none text-xs text-[#E2E8F0]">
      {/* Explorer Header */}
      <div className="flex h-9 items-center justify-between px-3 border-b border-[#1E293B] bg-[#0E141C]">
        <span className="font-semibold uppercase tracking-wider text-[11px] text-[#94A3B8] truncate">
          {projectName}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleStartCreate(false)}
            title="Создать файл"
            aria-label="Создать новый файл"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            <FilePlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleStartCreate(true)}
            title="Создать папку"
            aria-label="Создать новую папку"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => loadDirectoryTree()}
            title="Обновить дерево"
            aria-label="Обновить структуру файлов"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoadingTree ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setExpandedPaths(new Set())}
            title="Свернуть все"
            aria-label="Свернуть все папки"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Inline Create Input */}
      {createState && (
        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0E141C] border-b border-[#1E293B]">
          {createState.isDir ? (
            <Folder className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
          ) : (
            <FilePlus className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
          )}
          <input
            ref={createInputRef}
            type="text"
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleConfirmCreate();
              if (e.key === 'Escape') setCreateState(null);
            }}
            placeholder={createState.isDir ? 'Имя папки...' : 'Имя файла...'}
            className="flex-1 rounded border border-[#1E293B] bg-[#141B24] px-1.5 py-0.5 text-xs text-[#E2E8F0] focus:border-[#5BF0B8] focus:outline-none"
          />
        </div>
      )}

      {/* Virtualized File List */}
      <div
        ref={parentRef}
        role="tree"
        aria-label="Дерево файлов проекта"
        className="flex-1 overflow-auto focus:outline-none"
      >
        {isLoadingTree && flatNodes.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-6 text-center text-[#94A3B8]">
            <Loader2 className="h-5 w-5 animate-spin text-[#5BF0B8]" />
            <span className="mt-2 text-xs">Загрузка структуры...</span>
          </div>
        ) : flatNodes.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-6 text-center text-[#94A3B8]">
            <span className="text-xs">Директория пуста</span>
          </div>
        ) : (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {itemsToRender.map((virtualRow) => {
              const node = flatNodes[virtualRow.index];
              const isExpanded = expandedPaths.has(node.path);
              const isActiveFile = activeTabId === node.path;
              const isSelected = selectedPath === node.path;

              return (
                <div
                  key={node.path}
                  role="treeitem"
                  aria-expanded={node.isDir ? isExpanded : undefined}
                  aria-selected={isSelected}
                  draggable={!renamingNode}
                  onDragStart={(e) => {
                    if (renamingNode) {
                      e.preventDefault();
                      return;
                    }
                    const payload = JSON.stringify({
                      path: node.path,
                      name: node.name,
                      isDir: node.isDir,
                      type: node.isDir ? 'folder' : 'file',
                    });
                    e.dataTransfer.setData('application/json', payload);
                    e.dataTransfer.setData('text/plain', node.path);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => handleNodeClick(node)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleNodeClick(node);
                    }
                  }}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                    paddingLeft: `${Math.max(node.depth * 14 + 8, 8)}px`,
                  }}
                  className={`group flex items-center justify-between pr-2 cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
                    isActiveFile
                      ? 'bg-[#1E293B] text-[#5BF0B8] font-medium'
                      : isSelected
                        ? 'bg-[#1E293B]/60 text-[#E2E8F0]'
                        : 'hover:bg-[#1E293B]/40 text-[#CBD5E1]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {node.isDir ? (
                      <>
                        <span className="flex h-3.5 w-3.5 items-center justify-center text-[#94A3B8]">
                          {isExpanded ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                        </span>
                        {isExpanded ? (
                          <FolderOpen className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
                        ) : (
                          <Folder className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
                        )}
                      </>
                    ) : (
                      <>
                        <span className="w-3.5" />
                        {getFileIcon(node.name)}
                      </>
                    )}

                    {renamingNode?.path === node.path ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleConfirmRename();
                          if (e.key === 'Escape') setRenamingNode(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="rounded border border-[#5BF0B8] bg-[#0E141C] px-1 py-0 text-xs text-[#E2E8F0] focus:outline-none"
                      />
                    ) : (
                      <span className="truncate text-[11px] font-mono leading-none">
                        {node.name}
                      </span>
                    )}
                  </div>

                  {/* Actions on hover */}
                  <div className="hidden group-hover:flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenamingNode(node);
                        setRenameValue(node.name);
                      }}
                      title="Переименовать"
                      aria-label={`Переименовать ${node.name}`}
                      className="flex h-5 w-5 items-center justify-center rounded hover:bg-[#283548] text-[#94A3B8] hover:text-[#E2E8F0]"
                    >
                      <Pencil className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm(`Удалить ${node.name}?`)) {
                          deletePath(node.path);
                        }
                      }}
                      title="Удалить"
                      aria-label={`Удалить ${node.name}`}
                      className="flex h-5 w-5 items-center justify-center rounded hover:bg-red-500/20 text-[#94A3B8] hover:text-red-400"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
