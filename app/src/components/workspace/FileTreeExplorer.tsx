import { useVirtualizer } from '@tanstack/react-virtual';
import { listen } from '@tauri-apps/api/event';
import {
  Check,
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
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../stores/appStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { getFileIcon } from './EditorTabsBar';
import { type FlatFileNode, flattenTree } from './fileTreeUtils';

interface CreateItemState {
  parentPath: string;
  isDir: boolean;
}

interface FileTreeHeaderProps {
  projectName: string;
  isLoadingTree: boolean;
  onCreateFile: () => void;
  onCreateFolder: () => void;
  onRefresh: () => void;
  onCollapseAll: () => void;
}

const FileTreeHeader: React.FC<FileTreeHeaderProps> = ({
  projectName,
  isLoadingTree,
  onCreateFile,
  onCreateFolder,
  onRefresh,
  onCollapseAll,
}) => (
  <div className="flex h-9 items-center justify-between px-3 border-b border-[#1E293B] bg-[#0E141C]">
    <span className="font-semibold uppercase tracking-wider text-[11px] text-[#94A3B8] truncate">
      {projectName}
    </span>
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={onCreateFile}
        title="Создать файл"
        aria-label="Создать новый файл"
        className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
      >
        <FilePlus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onCreateFolder}
        title="Создать папку"
        aria-label="Создать новую папку"
        className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
      >
        <FolderPlus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onRefresh}
        title="Обновить дерево"
        aria-label="Обновить структуру файлов"
        className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${isLoadingTree ? 'animate-spin' : ''}`} />
      </button>
      <button
        type="button"
        onClick={onCollapseAll}
        title="Свернуть все"
        aria-label="Свернуть все папки"
        className="flex h-6 w-6 items-center justify-center rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
      >
        <ChevronsDownUp className="h-3.5 w-3.5" />
      </button>
    </div>
  </div>
);

interface FileTreeErrorBannerProps {
  error: string;
  hasStaleConflict: boolean;
  onDismiss: () => void;
  onForceSave: () => void;
  onReloadFromDisk: () => void;
}

const FileTreeErrorBanner: React.FC<FileTreeErrorBannerProps> = ({
  error,
  hasStaleConflict,
  onDismiss,
  onForceSave,
  onReloadFromDisk,
}) => (
  <div
    role="alert"
    className="flex flex-col gap-1.5 px-3 py-1.5 bg-[#f87171]/10 border-b border-[#f87171]/30 text-[11px] text-[#f87171]"
  >
    <div className="flex items-start justify-between gap-2">
      <span className="break-words">{error}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Закрыть ошибку проводника"
        className="shrink-0 rounded p-0.5 hover:bg-[#f87171]/20 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
    {hasStaleConflict && (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onForceSave}
          aria-label="Принудительно сохранить файл"
          className="rounded bg-[#5BF0B8] px-2 py-0.5 text-[10px] font-semibold text-[#0E141C] hover:bg-[#48d39f] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E2E8F0] cursor-pointer"
        >
          Перезаписать
        </button>
        <button
          type="button"
          onClick={onReloadFromDisk}
          aria-label="Перезагрузить файл с диска"
          className="rounded border border-[#222f3e] bg-[#141B24] px-2 py-0.5 text-[10px] font-medium text-[#E2E8F0] hover:bg-[#1E293B] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
        >
          С диска
        </button>
      </div>
    )}
  </div>
);

interface FileTreeCreateInputProps {
  isDir: boolean;
  value: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onChange: (val: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

const FileTreeCreateInput: React.FC<FileTreeCreateInputProps> = ({
  isDir,
  value,
  inputRef,
  onChange,
  onConfirm,
  onCancel,
}) => (
  <div className="flex items-center gap-1 px-2.5 py-1.5 bg-[#0E141C] border-b border-[#1E293B]">
    {isDir ? (
      <Folder className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
    ) : (
      <FilePlus className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
    )}
    <input
      ref={inputRef}
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onConfirm();
        if (e.key === 'Escape') onCancel();
      }}
      placeholder={isDir ? 'Имя папки...' : 'Имя файла...'}
      aria-label={isDir ? 'Имя новой папки' : 'Имя нового файла'}
      className="flex-1 min-w-0 rounded border border-[#1E293B] bg-[#141B24] px-1.5 py-0.5 text-xs text-[#E2E8F0] placeholder:text-[#64748B] focus-visible:border-[#5BF0B8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
    />
    <button
      type="button"
      onClick={onConfirm}
      title="Создать"
      aria-label="Подтвердить создание"
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#5BF0B8]/15 text-[#5BF0B8] hover:bg-[#5BF0B8]/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
    >
      <Check className="h-3 w-3" />
    </button>
    <button
      type="button"
      onClick={onCancel}
      title="Отмена"
      aria-label="Отменить создание"
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
    >
      <X className="h-3 w-3" />
    </button>
  </div>
);

const FileTreeLoadingState: React.FC = () => (
  <div className="flex flex-col items-center justify-center p-6 text-center text-[#94A3B8]">
    <Loader2 className="h-5 w-5 animate-spin text-[#5BF0B8]" />
    <span className="mt-2 text-xs">Загрузка структуры...</span>
  </div>
);

interface FileTreeEmptyStateProps {
  onCreateFile: () => void;
  onCreateFolder: () => void;
}

const FileTreeEmptyState: React.FC<FileTreeEmptyStateProps> = ({
  onCreateFile,
  onCreateFolder,
}) => (
  <div className="flex flex-col items-center justify-center gap-2.5 p-6 text-center text-[#94A3B8]">
    <span className="text-xs">Директория пуста</span>
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onCreateFile}
        aria-label="Создать файл"
        className="flex items-center gap-1 rounded border border-[#5BF0B8]/40 bg-[#5BF0B8]/10 px-2.5 py-1 text-[11px] font-medium text-[#5BF0B8] hover:bg-[#5BF0B8]/20 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
      >
        <FilePlus className="h-3 w-3" />
        <span>Создать файл</span>
      </button>
      <button
        type="button"
        onClick={onCreateFolder}
        aria-label="Создать папку"
        className="flex items-center gap-1 rounded border border-[#1E293B] bg-[#0E141C] px-2.5 py-1 text-[11px] font-medium text-[#E2E8F0] hover:bg-[#1E293B] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
      >
        <FolderPlus className="h-3 w-3" />
        <span>Создать папку</span>
      </button>
    </div>
  </div>
);

interface FileTreeRowActionsProps {
  node: FlatFileNode;
  onCreateInFolder: (parentPath: string, isDir: boolean) => void;
  onStartRename: (node: FlatFileNode) => void;
  onDelete: (node: FlatFileNode) => void;
}

const FileTreeRowActions: React.FC<FileTreeRowActionsProps> = ({
  node,
  onCreateInFolder,
  onStartRename,
  onDelete,
}) => (
  <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5">
    {node.isDir && (
      <>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCreateInFolder(node.path, false);
          }}
          title="Создать файл в папке"
          aria-label={`Создать файл в ${node.name}`}
          className="flex h-5 w-5 items-center justify-center rounded hover:bg-[#283548] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
        >
          <FilePlus className="h-2.5 w-2.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCreateInFolder(node.path, true);
          }}
          title="Создать папку внутри"
          aria-label={`Создать папку в ${node.name}`}
          className="flex h-5 w-5 items-center justify-center rounded hover:bg-[#283548] text-[#94A3B8] hover:text-[#5BF0B8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
        >
          <FolderPlus className="h-2.5 w-2.5" />
        </button>
      </>
    )}
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onStartRename(node);
      }}
      title="Переименовать"
      aria-label={`Переименовать ${node.name}`}
      className="flex h-5 w-5 items-center justify-center rounded hover:bg-[#283548] text-[#94A3B8] hover:text-[#E2E8F0] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
    >
      <Pencil className="h-2.5 w-2.5" />
    </button>
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onDelete(node);
      }}
      title="Удалить"
      aria-label={`Удалить ${node.name}`}
      className="flex h-5 w-5 items-center justify-center rounded hover:bg-red-500/20 text-[#94A3B8] hover:text-red-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
    >
      <Trash2 className="h-2.5 w-2.5" />
    </button>
  </div>
);

interface FileTreeRowProps {
  node: FlatFileNode;
  start: number;
  size: number;
  isExpanded: boolean;
  isActiveFile: boolean;
  isSelected: boolean;
  isRenaming: boolean;
  renameValue: string;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  onNodeClick: (node: FlatFileNode) => void;
  onRenameChange: (val: string) => void;
  onConfirmRename: () => void;
  onCancelRename: () => void;
  onCreateInFolder: (parentPath: string, isDir: boolean) => void;
  onStartRename: (node: FlatFileNode) => void;
  onDelete: (node: FlatFileNode) => void;
}

function startNodeDrag(e: React.DragEvent<HTMLDivElement>, node: FlatFileNode) {
  const payload = JSON.stringify({
    path: node.path,
    name: node.name,
    isDir: node.isDir,
    type: node.isDir ? 'folder' : 'file',
  });
  e.dataTransfer.setData('application/json', payload);
  e.dataTransfer.setData('text/plain', node.path);
  e.dataTransfer.effectAllowed = 'copy';
}

const FileTreeNodeIcon: React.FC<{ node: FlatFileNode; isExpanded: boolean }> = ({
  node,
  isExpanded,
}) =>
  node.isDir ? (
    <>
      <span className="flex h-3.5 w-3.5 items-center justify-center text-[#94A3B8]">
        {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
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
  );

function getRowTone(isActiveFile: boolean, isSelected: boolean): string {
  if (isActiveFile) return 'bg-[#1E293B] text-[#5BF0B8] font-medium';
  if (isSelected) return 'bg-[#1E293B]/60 text-[#E2E8F0]';
  return 'hover:bg-[#1E293B]/40 text-[#CBD5E1]';
}

const FileTreeRow: React.FC<FileTreeRowProps> = ({
  node,
  start,
  size,
  isExpanded,
  isActiveFile,
  isSelected,
  isRenaming,
  renameValue,
  renameInputRef,
  onNodeClick,
  onRenameChange,
  onConfirmRename,
  onCancelRename,
  onCreateInFolder,
  onStartRename,
  onDelete,
}) => {
  const rowTone = getRowTone(isActiveFile, isSelected);
  const rowStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: `${size}px`,
    transform: `translateY(${start}px)`,
    paddingLeft: `${Math.max(node.depth * 14 + 8, 8)}px`,
  };

  return (
    <div
      role="treeitem"
      aria-expanded={node.isDir ? isExpanded : undefined}
      aria-selected={isSelected}
      draggable={!isRenaming}
      onDragStart={(e) => (isRenaming ? e.preventDefault() : startNodeDrag(e, node))}
      onClick={() => onNodeClick(node)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onNodeClick(node);
        }
      }}
      style={rowStyle}
      className={`group flex items-center justify-between pr-2 cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${rowTone}`}
    >
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <FileTreeNodeIcon node={node} isExpanded={isExpanded} />
        {isRenaming ? (
          <input
            ref={renameInputRef}
            type="text"
            value={renameValue}
            onChange={(e) => onRenameChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onConfirmRename();
              if (e.key === 'Escape') onCancelRename();
            }}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Переименовать ${node.name}`}
            className="rounded border border-[#5BF0B8] bg-[#0E141C] px-1 py-0 text-xs text-[#E2E8F0] focus:outline-none"
          />
        ) : (
          <span className="truncate text-[11px] font-mono leading-none">{node.name}</span>
        )}
      </div>
      <FileTreeRowActions
        node={node}
        onCreateInFolder={onCreateInFolder}
        onStartRename={onStartRename}
        onDelete={onDelete}
      />
    </div>
  );
};

export const FileTreeExplorer: React.FC = () => {
  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const activeProjectPath = useAppStore((state) => state.activeProjectPath);
  const fileTree = useWorkspaceStore((state) => state.fileTree);
  const isLoadingTree = useWorkspaceStore((state) => state.isLoadingTree);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const error = useWorkspaceStore((state) => state.error);
  const staleConflictTabId = useWorkspaceStore((state) => state.staleConflictTabId);
  const loadDirectoryTree = useWorkspaceStore((state) => state.loadDirectoryTree);
  const openFile = useWorkspaceStore((state) => state.openFile);
  const createFile = useWorkspaceStore((state) => state.createFile);
  const deletePath = useWorkspaceStore((state) => state.deletePath);
  const renamePath = useWorkspaceStore((state) => state.renamePath);
  const saveActiveFile = useWorkspaceStore((state) => state.saveActiveFile);
  const reloadOpenTabs = useWorkspaceStore((state) => state.reloadOpenTabs);
  const resetError = useWorkspaceStore((state) => state.resetError);

  const effectiveProjectPath = projectPath || activeProjectPath || (fileTree ? fileTree.path : '');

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
    if (effectiveProjectPath) {
      void loadDirectoryTree(effectiveProjectPath);
    }
  }, [effectiveProjectPath, loadDirectoryTree]);

  useEffect(() => {
    if (createState) createInputRef.current?.focus();
  }, [createState]);

  // Auto-refresh directory tree and expand parent folders when Turbo agent creates files
  useEffect(() => {
    let active = true;
    let unlistenFn: (() => void) | null = null;
    if (typeof listen === 'function') {
      void Promise.resolve(
        listen<string[]>('workspace:files-changed', (event) => {
          if (!active) return;
          const createdPaths = Array.isArray(event.payload) ? event.payload : [];
          const parentsToExpand: string[] = [];
          for (const fullPath of createdPaths) {
            const normalized = fullPath.replace(/\//g, '\\');
            let idx = normalized.lastIndexOf('\\');
            while (idx > 2) {
              const parentDir = normalized.slice(0, idx);
              parentsToExpand.push(parentDir);
              if (
                effectiveProjectPath &&
                parentDir.toLowerCase() === effectiveProjectPath.replace(/\//g, '\\').toLowerCase()
              ) {
                break;
              }
              idx = parentDir.lastIndexOf('\\');
            }
          }
          if (parentsToExpand.length > 0) {
            setExpandedPaths((prev) => new Set([...prev, ...parentsToExpand]));
          }
          void loadDirectoryTree(effectiveProjectPath || undefined);
        }),
      )
        .then((fn) => {
          if (typeof fn !== 'function') return;
          if (active) {
            unlistenFn = fn;
          } else {
            fn();
          }
        })
        .catch(() => {
          // Ignore in pure jsdom unit tests without Tauri runtime
        });
    }
    return () => {
      active = false;
      if (unlistenFn) unlistenFn();
    };
  }, [effectiveProjectPath, loadDirectoryTree]);

  useEffect(() => {
    if (renamingNode) renameInputRef.current?.focus();
  }, [renamingNode]);

  const flatNodes = useMemo(() => flattenTree(fileTree, expandedPaths), [fileTree, expandedPaths]);

  const rowVirtualizer = useVirtualizer({
    count: flatNodes.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 10,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();
  const itemsToRender =
    virtualItems.length > 0
      ? virtualItems
      : flatNodes.map((_, index) => ({ index, start: index * 26, size: 26 }));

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

  const handleStartCreate = (isDir: boolean, explicitParentPath?: string) => {
    resetError();
    const selectedNode = selectedPath ? flatNodes.find((n) => n.path === selectedPath) : null;
    const parent =
      explicitParentPath ?? (selectedNode?.isDir ? selectedNode.path : effectiveProjectPath);
    if (explicitParentPath) {
      setExpandedPaths((prev) => new Set([...prev, explicitParentPath]));
    }
    setCreateState({ parentPath: parent, isDir });
    setCreateName('');
  };

  const handleConfirmCreate = async () => {
    if (!createState || !createName.trim()) {
      setCreateState(null);
      return;
    }
    const ok = await createFile(createState.parentPath, createName.trim(), createState.isDir);
    if (ok) {
      setExpandedPaths((prev) => new Set([...prev, createState.parentPath]));
      setCreateState(null);
      setCreateName('');
    }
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

  const handleDeleteNode = (node: FlatFileNode) => {
    if (confirm(`Удалить ${node.name}?`)) {
      void deletePath(node.path);
    }
  };

  const projectName = effectiveProjectPath?.split(/[\\/]/).pop() || fileTree?.name || 'ПРОЕКТ';

  const handleStartRename = (target: FlatFileNode) => {
    setRenamingNode(target);
    setRenameValue(target.name);
  };

  const renderTreeBody = () => {
    if (isLoadingTree && flatNodes.length === 0) return <FileTreeLoadingState />;
    if (flatNodes.length === 0) {
      return (
        <FileTreeEmptyState
          onCreateFile={() => handleStartCreate(false)}
          onCreateFolder={() => handleStartCreate(true)}
        />
      );
    }
    const listStyle: React.CSSProperties = {
      height: `${rowVirtualizer.getTotalSize()}px`,
      width: '100%',
      position: 'relative',
    };
    return (
      <div style={listStyle}>
        {itemsToRender.map((row) => {
          const node = flatNodes[row.index];
          return (
            <FileTreeRow
              key={node.path}
              node={node}
              start={row.start}
              size={row.size}
              isExpanded={expandedPaths.has(node.path)}
              isActiveFile={activeTabId === node.path}
              isSelected={selectedPath === node.path}
              isRenaming={renamingNode?.path === node.path}
              renameValue={renameValue}
              renameInputRef={renameInputRef}
              onNodeClick={handleNodeClick}
              onRenameChange={setRenameValue}
              onConfirmRename={() => void handleConfirmRename()}
              onCancelRename={() => setRenamingNode(null)}
              onCreateInFolder={(p, isDir) => handleStartCreate(isDir, p)}
              onStartRename={handleStartRename}
              onDelete={handleDeleteNode}
            />
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#141B24] border-r border-[#1E293B] select-none text-xs text-[#E2E8F0]">
      <FileTreeHeader
        projectName={projectName}
        isLoadingTree={isLoadingTree}
        onCreateFile={() => handleStartCreate(false)}
        onCreateFolder={() => handleStartCreate(true)}
        onRefresh={() => loadDirectoryTree(effectiveProjectPath || undefined)}
        onCollapseAll={() => setExpandedPaths(new Set())}
      />
      {error && (
        <FileTreeErrorBanner
          error={error}
          hasStaleConflict={Boolean(staleConflictTabId)}
          onDismiss={resetError}
          onForceSave={() => void saveActiveFile(true)}
          onReloadFromDisk={() => {
            void reloadOpenTabs();
            resetError();
          }}
        />
      )}
      {createState && (
        <FileTreeCreateInput
          isDir={createState.isDir}
          value={createName}
          inputRef={createInputRef}
          onChange={setCreateName}
          onConfirm={() => void handleConfirmCreate()}
          onCancel={() => setCreateState(null)}
        />
      )}
      <div
        ref={parentRef}
        role="tree"
        aria-label="Дерево файлов проекта"
        className="flex-1 overflow-auto focus:outline-none"
      >
        {renderTreeBody()}
      </div>
    </div>
  );
};
