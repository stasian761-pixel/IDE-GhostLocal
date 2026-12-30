import { Code2, Eye, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type { EditorTab } from '../../core/ipc/types';
import type { UseHorizontalResizeResult } from '../../hooks/useHorizontalResize';
import { SideQuestionPane } from '../chat/SideQuestionPane';
import { MarkdownViewer } from '../customizations/MarkdownViewer';
import { DebugSidebarPanel } from '../debugger/DebugSidebarPanel';
import { SplitDiffContainer } from '../diff/SplitDiffContainer';
import { ReviewChangesPanel } from '../git/ReviewChangesPanel';
import type { AuxDrawerTab } from './AgenticAuxPane';
import { EditorTabsBar } from './EditorTabsBar';
import { FileTreeExplorer } from './FileTreeExplorer';
import { MonacoEditorPane } from './MonacoEditorPane';
import { ResizeSeparator } from './ResizeSeparator';

export type MarkdownViewMode = 'preview' | 'source';

export function isMarkdownTab(tab?: EditorTab): tab is EditorTab {
  if (!tab || tab.tabType === 'side-question') {
    return false;
  }
  return /\.(md|markdown)$/i.test(tab.filePath);
}

const DRAWER_TABS: ReadonlyArray<{ id: Exclude<AuxDrawerTab, null>; label: string }> = [
  { id: 'files', label: 'Файлы и Код' },
  { id: 'review', label: 'Ревью / Git' },
  { id: 'debugger', label: 'Отладчик' },
];

const ICON_BTN_CLS =
  'rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer';

interface AuxDrawerHeaderProps {
  activeDrawer: Exclude<AuxDrawerTab, null>;
  isFileTreeCollapsed: boolean;
  onSelectDrawer: (tab: Exclude<AuxDrawerTab, null>) => void;
  onToggleFileTree: () => void;
  onCloseDrawer: () => void;
}

const TAB_BTN_BASE =
  'rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

const AuxDrawerHeader: React.FC<AuxDrawerHeaderProps> = (props) => {
  const { activeDrawer, isFileTreeCollapsed, onSelectDrawer, onToggleFileTree, onCloseDrawer } =
    props;
  const treeToggleLabel = isFileTreeCollapsed ? 'Показать дерево файлов' : 'Свернуть дерево файлов';
  const TreeIcon = isFileTreeCollapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <div className="flex h-8 items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-3 text-xs">
      <div className="flex items-center gap-1.5">
        {DRAWER_TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSelectDrawer(id)}
            className={`${TAB_BTN_BASE} ${
              activeDrawer === id
                ? 'bg-[var(--muted)] font-semibold text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        {activeDrawer === 'files' && (
          <button
            type="button"
            onClick={onToggleFileTree}
            aria-label={treeToggleLabel}
            title={treeToggleLabel}
            data-testid="toggle-file-tree-btn"
            className={ICON_BTN_CLS}
          >
            <TreeIcon className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onCloseDrawer}
          aria-label="Закрыть дополнительную панель"
          className={ICON_BTN_CLS}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

interface MarkdownModeToolbarProps {
  fileName: string;
  mode: MarkdownViewMode;
  onChangeMode: (next: MarkdownViewMode) => void;
}

const MarkdownModeToolbar: React.FC<MarkdownModeToolbarProps> = ({
  fileName,
  mode,
  onChangeMode,
}) => {
  const modeBtnCls = (active: boolean) =>
    `flex items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
      active
        ? 'bg-[var(--primary)]/15 font-medium text-[var(--primary)]'
        : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
    }`;

  return (
    <div
      data-testid="markdown-view-mode-bar"
      className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--card)]/80 px-3 text-xs"
    >
      <span className="truncate font-mono text-[11px] text-[var(--muted-foreground)]">
        {fileName}
      </span>
      <div className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] p-0.5">
        <button
          type="button"
          data-testid="md-mode-preview-btn"
          aria-pressed={mode === 'preview'}
          onClick={() => onChangeMode('preview')}
          className={modeBtnCls(mode === 'preview')}
        >
          <Eye className="h-3 w-3" />
          <span>Предпросмотр</span>
        </button>
        <button
          type="button"
          data-testid="md-mode-source-btn"
          aria-pressed={mode === 'source'}
          onClick={() => onChangeMode('source')}
          className={modeBtnCls(mode === 'source')}
        >
          <Code2 className="h-3 w-3" />
          <span>Исходный код</span>
        </button>
      </div>
    </div>
  );
};

interface AuxEditorContentProps {
  activeTab?: EditorTab;
  showMarkdownToolbar: boolean;
  mdViewMode: MarkdownViewMode;
  onCloseTab: (tab: EditorTab) => void;
}

const AuxEditorContent: React.FC<AuxEditorContentProps> = ({
  activeTab,
  showMarkdownToolbar,
  mdViewMode,
  onCloseTab,
}) => {
  if (activeTab?.tabType === 'side-question') {
    return (
      <SideQuestionPane
        tabId={activeTab.id}
        initialQuote={activeTab.initialQuote}
        onClose={() => onCloseTab(activeTab)}
      />
    );
  }
  if (showMarkdownToolbar && mdViewMode === 'preview' && activeTab) {
    return (
      <div
        data-testid="markdown-preview-container"
        className="h-full w-full overflow-y-auto bg-[var(--background)] px-5 py-4"
      >
        <MarkdownViewer content={activeTab.content} />
      </div>
    );
  }
  return <MonacoEditorPane />;
};

const AuxFileTreeColumn: React.FC<{ fileTreeResize: UseHorizontalResizeResult }> = ({
  fileTreeResize,
}) => (
  <>
    <div
      data-testid="file-tree-panel"
      style={{ width: `${fileTreeResize.width}px` }}
      className="shrink-0 overflow-hidden"
    >
      <FileTreeExplorer />
    </div>
    <ResizeSeparator
      testId="file-tree-resize-handle"
      ariaLabel="Изменить ширину дерева файлов"
      valueNow={fileTreeResize.width}
      valueMin={110}
      valueMax={320}
      isDragging={fileTreeResize.isDragging}
      onMouseDown={fileTreeResize.handleMouseDown}
      onKeyDown={fileTreeResize.handleKeyDown}
      onDoubleClick={fileTreeResize.resetWidth}
      className="w-1 border-r border-[var(--border)]"
    />
  </>
);

interface AuxFilesPaneProps {
  fileTreeResize: UseHorizontalResizeResult;
  isFileTreeCollapsed: boolean;
  openTabs: EditorTab[];
  activeTabId: string | null;
  activeTab?: EditorTab;
  mdViewMode: MarkdownViewMode;
  onChangeMdViewMode: (next: MarkdownViewMode) => void;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tab: EditorTab) => void;
  onCloseOtherTabs: (tabId: string) => void;
  onCloseSavedTabs: () => void;
}

const AuxFilesPane: React.FC<AuxFilesPaneProps> = ({
  fileTreeResize,
  isFileTreeCollapsed,
  openTabs,
  activeTabId,
  activeTab,
  mdViewMode,
  onChangeMdViewMode,
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseSavedTabs,
}) => {
  const showMarkdownToolbar = isMarkdownTab(activeTab);

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      {!isFileTreeCollapsed && <AuxFileTreeColumn fileTreeResize={fileTreeResize} />}
      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        <EditorTabsBar
          tabs={openTabs}
          activeTabId={activeTabId}
          onSelectTab={onSelectTab}
          onCloseTab={onCloseTab}
          onCloseOtherTabs={onCloseOtherTabs}
          onCloseSavedTabs={onCloseSavedTabs}
        />
        {showMarkdownToolbar && (
          <MarkdownModeToolbar
            fileName={activeTab.fileName}
            mode={mdViewMode}
            onChangeMode={onChangeMdViewMode}
          />
        )}
        <div className="relative flex-1 overflow-hidden">
          <AuxEditorContent
            activeTab={activeTab}
            showMarkdownToolbar={showMarkdownToolbar}
            mdViewMode={mdViewMode}
            onCloseTab={onCloseTab}
          />
        </div>
      </div>
    </div>
  );
};

export interface AuxWorkspaceDrawerProps {
  activeDrawer: Exclude<AuxDrawerTab, null>;
  auxDrawerResize: UseHorizontalResizeResult;
  auxDrawerMaxWidth?: number;
  fileTreeResize: UseHorizontalResizeResult;
  isFileTreeCollapsed: boolean;
  isDiffOpen: boolean;
  projectId: string;
  openTabs: EditorTab[];
  activeTabId: string | null;
  activeTab?: EditorTab;
  onSelectDrawer: (tab: Exclude<AuxDrawerTab, null>) => void;
  onToggleFileTree: () => void;
  onCloseDrawer: () => void;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tab: EditorTab) => void;
  onCloseOtherTabs: (tabId: string) => void;
  onCloseSavedTabs: () => void;
}

const AuxDrawerBody: React.FC<
  AuxWorkspaceDrawerProps & {
    mdViewMode: MarkdownViewMode;
    onChangeMdViewMode: (next: MarkdownViewMode) => void;
  }
> = (props) => {
  if (props.activeDrawer === 'files') {
    return (
      <AuxFilesPane
        fileTreeResize={props.fileTreeResize}
        isFileTreeCollapsed={props.isFileTreeCollapsed}
        openTabs={props.openTabs}
        activeTabId={props.activeTabId}
        activeTab={props.activeTab}
        mdViewMode={props.mdViewMode}
        onChangeMdViewMode={props.onChangeMdViewMode}
        onSelectTab={props.onSelectTab}
        onCloseTab={props.onCloseTab}
        onCloseOtherTabs={props.onCloseOtherTabs}
        onCloseSavedTabs={props.onCloseSavedTabs}
      />
    );
  }
  if (props.activeDrawer === 'review') {
    return (
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
        {props.isDiffOpen ? <SplitDiffContainer /> : <ReviewChangesPanel />}
      </div>
    );
  }
  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      <DebugSidebarPanel projectId={props.projectId} />
    </div>
  );
};

export const AuxWorkspaceDrawer: React.FC<AuxWorkspaceDrawerProps> = (props) => {
  const [mdViewMode, setMdViewMode] = useState<MarkdownViewMode>('preview');
  const { activeDrawer, auxDrawerResize, auxDrawerMaxWidth } = props;

  return (
    <>
      <ResizeSeparator
        testId="aux-drawer-resize-handle"
        ariaLabel="Изменить ширину панели Файлы и Код"
        title="Потяните для изменения ширины (двойной клик — 50% экрана)"
        valueNow={auxDrawerResize.width}
        valueMin={320}
        valueMax={auxDrawerMaxWidth}
        isDragging={auxDrawerResize.isDragging}
        onMouseDown={auxDrawerResize.handleMouseDown}
        onKeyDown={auxDrawerResize.handleKeyDown}
        onDoubleClick={auxDrawerResize.resetWidth}
      />
      <div
        data-testid="aux-drawer-panel"
        style={{ width: `${auxDrawerResize.width}px` }}
        className="flex min-w-[320px] max-w-[80%] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--card)]/50"
      >
        <AuxDrawerHeader
          activeDrawer={activeDrawer}
          isFileTreeCollapsed={props.isFileTreeCollapsed}
          onSelectDrawer={props.onSelectDrawer}
          onToggleFileTree={props.onToggleFileTree}
          onCloseDrawer={props.onCloseDrawer}
        />
        <AuxDrawerBody {...props} mdViewMode={mdViewMode} onChangeMdViewMode={setMdViewMode} />
      </div>
    </>
  );
};
