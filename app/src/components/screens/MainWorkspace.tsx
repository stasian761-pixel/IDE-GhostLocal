import { type UnlistenFn, listen } from '@tauri-apps/api/event';
import { Command, PanelLeft, PanelLeftClose, PanelLeftOpen, Play, Search, X } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorTab } from '../../core/ipc/types';
import { useHorizontalResize } from '../../hooks/useHorizontalResize';
import { useAppStore } from '../../stores/appStore';
import { useChatStore } from '../../stores/chatStore';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { useGitStore } from '../../stores/gitStore';
import { usePluginStore } from '../../stores/pluginStore';
import { useQuickOpenStore } from '../../stores/quickOpenStore';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useTerminalStore } from '../../stores/terminalStore';
import { useTimelineStore } from '../../stores/timelineStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { AgentMessagesFeed } from '../chat/AgentMessagesFeed';
import { ChatInputArea } from '../chat/ChatInputArea';
import { SideQuestionPane } from '../chat/SideQuestionPane';
import { SubagentStatusBadge } from '../chat/SubagentStatusBadge';
import { CheckpointHistoryModal } from '../checkpoints/CheckpointHistoryModal';
import { PostRollbackLearnModal } from '../checkpoints/PostRollbackLearnModal';
import { PostRollbackSynergyBanner } from '../checkpoints/PostRollbackSynergyBanner';
import { RollbackOverlayModal } from '../checkpoints/RollbackOverlayModal';
import { UnsavedChangesConflictDialog } from '../checkpoints/UnsavedChangesConflictDialog';
import { CustomizationsModal } from '../customizations/CustomizationsModal';
import { AiCrashAnalyzerModal } from '../debugger/AiCrashAnalyzerModal';
import { DebugSidebarPanel } from '../debugger/DebugSidebarPanel';
import { FloatingDebugToolbar } from '../debugger/FloatingDebugToolbar';
import { SplitDiffContainer } from '../diff/SplitDiffContainer';
import { AddRemoteModal } from '../git/AddRemoteModal';
import { GitRepositoryVisualizerModal } from '../git/GitRepositoryVisualizerModal';
import { RemoteSyncConsentModal } from '../git/RemoteSyncConsentModal';
import { ReviewChangesPanel } from '../git/ReviewChangesPanel';
import { SecretShieldAlertModal } from '../git/SecretShieldAlertModal';
import { ThreeWayMergeModal } from '../git/ThreeWayMergeModal';
import { LearnedRulesModal } from '../knowledge/LearnedRulesModal';
import { WorkspaceStatusBar } from '../layout/WorkspaceStatusBar';
import { QuickOpenOverlay } from '../palette/QuickOpenOverlay';
import { ModelRegistryManager } from '../settings/ModelRegistryManager';
import { SshServersModal } from '../settings/SshServersModal';
import { BottomPanelContainer } from '../terminal/BottomPanelContainer';
import { AgenticAuxPane, type AuxDrawerTab } from '../workspace/AgenticAuxPane';
import { AgenticLeftSidebar } from '../workspace/AgenticLeftSidebar';
import { DirtyFileCloseDialog } from '../workspace/DirtyFileCloseDialog';
import { EditorTabsBar } from '../workspace/EditorTabsBar';
import { FileTreeExplorer } from '../workspace/FileTreeExplorer';
import { MonacoEditorPane } from '../workspace/MonacoEditorPane';
import { getLanguageFromPath } from '../workspace/monacoConfig';
import { AdaptiveMemoryModal } from './AdaptiveMemoryModal';

export const MainWorkspace: React.FC = () => {
  const activeProjectId = useAppStore((state) => state.activeProjectId);
  const activeProjectPath = useAppStore((state) => state.activeProjectPath);
  const activeProjectName = useAppStore((state) => state.activeProjectName);

  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const setProjectPath = useWorkspaceStore((state) => state.setProjectPath);
  const loadDirectoryTree = useWorkspaceStore((state) => state.loadDirectoryTree);
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const setActiveTab = useWorkspaceStore((state) => state.setActiveTab);
  const closeTab = useWorkspaceStore((state) => state.closeTab);
  const closeOtherTabs = useWorkspaceStore((state) => state.closeOtherTabs);
  const closeSavedTabs = useWorkspaceStore((state) => state.closeSavedTabs);
  const saveActiveFile = useWorkspaceStore((state) => state.saveActiveFile);
  const openFile = useWorkspaceStore((state) => state.openFile);
  const sidebarCollapsed = useWorkspaceStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useWorkspaceStore((state) => state.toggleSidebar);

  const isDiffOpen = useDiffViewerStore((state) => state.isOpen);
  const triggerInstantRollback = useCheckpointStore((state) => state.triggerInstantRollback);

  const chatMessages = useChatStore((state) => state.messages);
  const pipelineStatus = useChatStore((state) => state.pipelineStatus);
  const currentIteration = useChatStore((state) => state.currentIteration);
  const activeTestReport = useChatStore((state) => state.activeTestReport);
  const currentSessionId = useChatStore((state) => state.currentSessionId);
  const sessions = useChatStore((state) => state.sessions);

  const toggleTerminal = useTerminalStore((state) => state.toggleTerminal);
  const [isAutoTunerOpen, setIsAutoTunerOpen] = useState(false);
  const [isRollbackModalOpen, setIsRollbackModalOpen] = useState(false);
  const [isAdaptiveMemoryOpen, setIsAdaptiveMemoryOpen] = useState(false);
  const [isCustomizationsOpen, setIsCustomizationsOpen] = useState(false);
  const [isSshModalOpen, setIsSshModalOpen] = useState(false);
  const [closingDirtyTab, setClosingDirtyTab] = useState<EditorTab | null>(null);
  const [activeAuxDrawer, setActiveAuxDrawer] = useState<AuxDrawerTab>(null);
  const [isFileTreeCollapsed, setIsFileTreeCollapsed] = useState(false);
  const workspaceBodyRef = useRef<HTMLDivElement>(null);

  const getMaxAuxDrawerWidth = useCallback(() => {
    const containerWidth =
      workspaceBodyRef.current?.clientWidth ||
      (typeof window !== 'undefined' ? window.innerWidth : 1280);
    return Math.max(320, Math.floor(containerWidth * 0.82));
  }, []);

  const auxDrawerResize = useHorizontalResize({
    initialWidth: 560,
    minWidth: 320,
    maxWidth: getMaxAuxDrawerWidth,
    direction: 'left',
    keyboardStep: 24,
  });

  const fileTreeResize = useHorizontalResize({
    initialWidth: 156,
    minWidth: 110,
    maxWidth: 320,
    direction: 'right',
    keyboardStep: 16,
  });

  const gitBranch = useGitStore((state) => state.currentBranch || 'main');

  // Subscribe to Tauri rollback events
  useEffect(() => {
    const unlistenPromise = useCheckpointStore.getState().initEventListener();
    return () => {
      unlistenPromise.then((unlisten) => unlisten());
    };
  }, []);

  // Initialize workspace directory tree and Git status when project path changes
  useEffect(() => {
    const targetPath = activeProjectPath || projectPath;
    if (targetPath) {
      if (targetPath !== projectPath) {
        setProjectPath(targetPath);
      } else if (!useWorkspaceStore.getState().fileTree) {
        void loadDirectoryTree(targetPath);
      }
      void useGitStore.getState().loadRepoStatus(targetPath);
      void useGitStore.getState().fetchGitInfo(targetPath);
    }
  }, [activeProjectPath, projectPath, setProjectPath, loadDirectoryTree]);

  // Auto-refresh File Explorer and auto-open newly created/updated files in Monaco Editor
  // whenever the autonomous AI agent writes files into the workspace.
  useEffect(() => {
    let active = true;
    let unlisten: UnlistenFn | null = null;

    void listen<string[]>('workspace:files-changed', async (event) => {
      if (!active) return;
      const changedPaths = Array.isArray(event.payload) ? event.payload : [];
      const ws = useWorkspaceStore.getState();
      const targetRoot = ws.projectPath || useAppStore.getState().activeProjectPath;
      if (targetRoot) {
        await ws.loadDirectoryTree(targetRoot);
        void useGitStore.getState().loadRepoStatus(targetRoot);
      }
      void import('../../stores/customizationsStore').then(({ useCustomizationsStore }) => {
        void useCustomizationsStore.getState().fetchCustomizations(targetRoot || undefined);
      });
      await ws.reloadOpenTabs();

      // Auto-open newly written files in Monaco Editor so the user immediately sees them
      const filePaths = changedPaths.filter((p) => {
        const name = p.split(/[/\\]/).pop() || '';
        return name.includes('.') || !p.endsWith('/');
      });
      for (const filePath of filePaths.slice(0, 3)) {
        try {
          await useWorkspaceStore.getState().openFile(filePath);
        } catch {
          // Skip directories or unreadable paths silently
        }
      }
    })
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {
        // Running outside Tauri desktop runtime (e.g. Vitest jsdom)
      });

    return () => {
      active = false;
      if (unlisten) {
        unlisten();
      }
    };
  }, []);

  const isTimelineModalOpen = useTimelineStore((state) => state.historyModalOpen);
  const setTimelineModalOpen = useTimelineStore((state) => state.setHistoryModalOpen);

  // Global Hotkeys: Ctrl+~ (Terminal), Ctrl+B (File Tree), Ctrl+Alt+Z (Instant Rollback), Ctrl+Alt+H (Timeline History)
  const handleDebuggerHotkeys = useCallback((e: KeyboardEvent, pId: string) => {
    const store = useDebuggerStore.getState();
    if (e.key === 'F5') {
      e.preventDefault();
      if (e.shiftKey) {
        store.stopSession(pId);
      } else if (store.sessionStatus.isActive) {
        store.resume(pId);
      } else {
        store.startSession(pId);
      }
      return true;
    }
    if (e.key === 'F10' && store.sessionStatus.isActive) {
      e.preventDefault();
      store.stepOver(pId);
      return true;
    }
    if (e.key === 'F11' && store.sessionStatus.isActive) {
      e.preventDefault();
      if (e.shiftKey) {
        store.stepOut(pId);
      } else {
        store.stepInto(pId);
      }
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const currentPid = activeProjectId || 'default';
      if (handleDebuggerHotkeys(e, currentPid)) {
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        (e.code === 'KeyS' || e.key.toLowerCase() === 's' || e.key.toLowerCase() === 'ы')
      ) {
        e.preventDefault();
        e.stopPropagation();
        void saveActiveFile();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.altKey &&
        (e.code === 'KeyZ' || e.key === 'z' || e.key === 'Z' || e.key === 'я' || e.key === 'Я')
      ) {
        if (e.defaultPrevented || usePluginStore.getState().isOpen) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        useCheckpointStore.getState().triggerInstantRollback();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.altKey &&
        (e.code === 'KeyH' || e.key === 'h' || e.key === 'H' || e.key === 'р' || e.key === 'Р')
      ) {
        e.preventDefault();
        e.stopPropagation();
        useTimelineStore
          .getState()
          .setHistoryModalOpen(!useTimelineStore.getState().historyModalOpen);
      } else if (
        e.ctrlKey &&
        (e.code === 'Backquote' || e.key === '`' || e.key === '~' || e.key === 'ё' || e.key === 'Ё')
      ) {
        e.preventDefault();
        toggleTerminal();
      } else if (e.ctrlKey && (e.key === 'b' || e.key === 'B' || e.key === 'и' || e.key === 'И')) {
        e.preventDefault();
        toggleSidebar();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        (e.code === 'KeyM' || e.key === 'm' || e.key === 'M' || e.key === 'ь' || e.key === 'Ь')
      ) {
        e.preventDefault();
        setIsCustomizationsOpen((prev) => !prev);
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        (e.code === 'KeyD' || e.key === 'd' || e.key === 'D' || e.key === 'в' || e.key === 'В')
      ) {
        e.preventDefault();
        setActiveAuxDrawer((prev) => (prev === 'debugger' ? null : 'debugger'));
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        (e.code === 'KeyG' || e.key === 'g' || e.key === 'G' || e.key === 'п' || e.key === 'П')
      ) {
        e.preventDefault();
        setActiveAuxDrawer((prev) => (prev === 'review' ? null : 'review'));
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.code === 'KeyP' || e.key === 'p' || e.key === 'P' || e.key === 'з' || e.key === 'З')
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          useQuickOpenStore.getState().open('>');
        } else {
          useQuickOpenStore.getState().open('');
        }
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.altKey &&
        (e.code === 'KeyG' || e.key === 'g' || e.key === 'G' || e.key === 'п' || e.key === 'П')
      ) {
        e.preventDefault();
        e.stopPropagation();
        const isOpen = useGitStore.getState().isFullGraphModalOpen;
        useGitStore.getState().setFullGraphModalOpen(!isOpen);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [toggleSidebar, toggleTerminal, activeProjectId, handleDebuggerHotkeys, saveActiveFile]);

  const handleCloseTabRequest = (tab: EditorTab) => {
    if (tab.isDirty) {
      setClosingDirtyTab(tab);
    } else {
      closeTab(tab.id);
    }
  };

  const handleSaveAndClose = async () => {
    if (!closingDirtyTab) return;
    await saveActiveFile();
    closeTab(closingDirtyTab.id);
    setClosingDirtyTab(null);
  };

  const handleDiscardAndClose = () => {
    if (!closingDirtyTab) return;
    closeTab(closingDirtyTab.id);
    setClosingDirtyTab(null);
  };

  const handleExecutePaletteCommand = (commandId: string) => {
    switch (commandId) {
      case 'editor.save':
        saveActiveFile();
        break;
      case 'memory.open':
        setIsAdaptiveMemoryOpen(true);
        break;
      case 'terminal.toggle':
        toggleTerminal();
        break;
      case 'checkpoints.open':
        setTimelineModalOpen(true);
        break;
      case 'pipeline.coder':
      case 'pipeline.reviewer':
      case 'pipeline.orchestrator':
        setActiveAuxDrawer(null);
        break;
      default:
        break;
    }
  };

  const activeTab = openTabs.find((t) => t.id === activeTabId);
  const activeLanguage = activeTab ? getLanguageFromPath(activeTab.filePath) : 'TypeScript / Rust';

  const displayProjectName =
    activeProjectName ||
    (activeProjectPath ? activeProjectPath.split(/[\\/]/).filter(Boolean).pop() : null) ||
    activeProjectId ||
    'LocalGhost Core';

  const openLearnModal = useTelemetryStore((state) => state.openLearnModal);
  const setActiveLanguage = useTelemetryStore((state) => state.setActiveLanguage);

  useEffect(() => {
    setActiveLanguage(activeLanguage);
  }, [activeLanguage, setActiveLanguage]);

  const activeSessionTitle = sessions.find((s) => s.id === currentSessionId)?.title || 'Новый чат';

  const effectiveAuxDrawer: AuxDrawerTab = isDiffOpen ? 'review' : activeAuxDrawer;

  return (
    <div className="flex h-full w-full flex-col bg-[var(--background)] text-[var(--foreground)]">
      {/* Antigravity 2.0 Minimalist Top Breadcrumb Bar */}
      <div className="flex h-9 w-full items-center justify-between border-b border-[var(--border)]/70 bg-[var(--card)]/70 px-3 text-xs backdrop-blur-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={
              sidebarCollapsed
                ? 'Показать боковую панель (Ctrl+B)'
                : 'Скрыть боковую панель (Ctrl+B)'
            }
            title="Боковая панель чатов (Ctrl+B)"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] transition-colors cursor-pointer"
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => useQuickOpenStore.getState().open('')}
            aria-label="Поиск по проекту (Ctrl+P)"
            title="Быстрый поиск (Ctrl+P)"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] transition-colors cursor-pointer"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => useQuickOpenStore.getState().open('>')}
            aria-label="Палитра команд (Ctrl+Shift+P)"
            title="Палитра команд (Ctrl+Shift+P)"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] transition-colors cursor-pointer"
          >
            <Command className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 text-[var(--border)]">/</span>
          <span className="truncate font-medium text-[var(--muted-foreground)]">
            {displayProjectName}
          </span>
          <span className="text-[var(--muted-foreground)]/50">/</span>
          <span className="truncate max-w-[260px] font-semibold text-[var(--foreground)]">
            {activeSessionTitle}
          </span>
          <span className="ml-1.5 rounded-full border border-[var(--border)] bg-[var(--background)] px-2 py-0 text-[10px] font-mono text-[var(--muted-foreground)]">
            {gitBranch}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveAuxDrawer((prev) => (prev === 'files' ? null : 'files'))}
            className={`rounded-md border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
              effectiveAuxDrawer === 'files'
                ? 'border-[var(--primary)]/50 bg-[var(--primary)]/15 text-[var(--primary)]'
                : 'border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--muted)]'
            }`}
          >
            Файлы / Код
          </button>
          <button
            type="button"
            onClick={() => {
              const pId = activeProjectId || 'default';
              const s = useDebuggerStore.getState();
              if (s.sessionStatus.isActive) {
                s.resume(pId);
              } else {
                s.startSession(pId);
              }
            }}
            aria-label="Запустить проект или отладчик"
            className="flex items-center gap-1 rounded-md bg-[var(--primary)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--primary-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>Запустить (F5)</span>
          </button>
        </div>
      </div>

      {/* Antigravity 2.0 Agentic Window Main Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Navigation & Conversations Sidebar (Collapsible) */}
        {!sidebarCollapsed && (
          <AgenticLeftSidebar
            onOpenCustomizations={() => setIsCustomizationsOpen(true)}
            onOpenAdaptiveMemory={() => setIsAdaptiveMemoryOpen(true)}
            onOpenAutoTuner={() => setIsAutoTunerOpen(true)}
            onOpenSshServers={() => setIsSshModalOpen(true)}
          />
        )}

        {/* Center + Optional Right Aux Drawer + Bottom Terminal */}
        <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
          <div ref={workspaceBodyRef} className="relative flex flex-1 min-h-0 overflow-hidden">
            {/* Centerpiece: Antigravity Chat Canvas */}
            <div className="relative flex flex-1 min-w-0 flex-row overflow-hidden bg-[var(--background)]">
              <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
                {pipelineStatus !== 'idle' && (
                  <div className="mx-auto w-full max-w-3xl px-4 pt-2">
                    <SubagentStatusBadge
                      status={pipelineStatus}
                      iteration={currentIteration}
                      testReport={activeTestReport}
                    />
                  </div>
                )}

                <div className="mx-auto flex w-full max-w-3xl flex-1 min-h-0 flex-col">
                  <AgentMessagesFeed messages={chatMessages} />
                  <div className="px-3 pb-3 pt-1">
                    <ChatInputArea />
                  </div>
                </div>
              </div>

              {/* Overview Auxiliary Pane (non-overlapping right flex slot) */}
              {!effectiveAuxDrawer && (
                <div
                  data-testid="agentic-aux-pane-slot"
                  className="hidden shrink-0 items-start py-3 pr-4 pl-2 lg:flex"
                >
                  <AgenticAuxPane
                    activeDrawer={effectiveAuxDrawer}
                    onSelectDrawer={setActiveAuxDrawer}
                    onTriggerSafeUndo={triggerInstantRollback}
                  />
                </div>
              )}
            </div>

            {/* Expandable Auxiliary Workspace Drawer (Files+Monaco / Review+Diff / Debugger) */}
            {effectiveAuxDrawer && (
              <>
                <div
                  role="separator"
                  tabIndex={0}
                  aria-orientation="vertical"
                  aria-label="Изменить ширину панели Файлы и Код"
                  aria-valuenow={auxDrawerResize.width}
                  aria-valuemin={320}
                  data-testid="aux-drawer-resize-handle"
                  onMouseDown={auxDrawerResize.handleMouseDown}
                  onKeyDown={auxDrawerResize.handleKeyDown}
                  className={`w-1.5 shrink-0 cursor-col-resize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                    auxDrawerResize.isDragging
                      ? 'bg-[var(--primary)]/60'
                      : 'bg-transparent hover:bg-[var(--primary)]/50'
                  }`}
                />
                <div
                  data-testid="aux-drawer-panel"
                  style={{ width: `${auxDrawerResize.width}px` }}
                  className="flex min-w-[320px] max-w-[82%] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--card)]/50"
                >
                  <div className="flex h-8 items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-3 text-xs">
                    <div className="flex items-center gap-1.5">
                      {(['files', 'review', 'debugger'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setActiveAuxDrawer(tab)}
                          className={`rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
                            effectiveAuxDrawer === tab
                              ? 'bg-[var(--muted)] font-semibold text-[var(--foreground)]'
                              : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                          }`}
                        >
                          {tab === 'files'
                            ? 'Файлы и Код'
                            : tab === 'review'
                              ? 'Ревью / Git'
                              : 'Отладчик'}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      {effectiveAuxDrawer === 'files' && (
                        <button
                          type="button"
                          onClick={() => setIsFileTreeCollapsed((prev) => !prev)}
                          aria-label={
                            isFileTreeCollapsed
                              ? 'Показать дерево файлов'
                              : 'Свернуть дерево файлов'
                          }
                          title={
                            isFileTreeCollapsed
                              ? 'Показать дерево файлов'
                              : 'Свернуть дерево файлов'
                          }
                          data-testid="toggle-file-tree-btn"
                          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
                        >
                          {isFileTreeCollapsed ? (
                            <PanelLeftOpen className="h-3.5 w-3.5" />
                          ) : (
                            <PanelLeftClose className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (isDiffOpen) {
                            useDiffViewerStore.getState().closeDiff();
                          }
                          setActiveAuxDrawer(null);
                        }}
                        aria-label="Закрыть дополнительную панель"
                        className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {effectiveAuxDrawer === 'files' && (
                    <div className="flex flex-1 min-h-0 overflow-hidden">
                      {!isFileTreeCollapsed && (
                        <>
                          <div
                            data-testid="file-tree-panel"
                            style={{ width: `${fileTreeResize.width}px` }}
                            className="shrink-0 overflow-hidden"
                          >
                            <FileTreeExplorer />
                          </div>
                          <div
                            role="separator"
                            tabIndex={0}
                            aria-orientation="vertical"
                            aria-label="Изменить ширину дерева файлов"
                            aria-valuenow={fileTreeResize.width}
                            aria-valuemin={110}
                            aria-valuemax={320}
                            data-testid="file-tree-resize-handle"
                            onMouseDown={fileTreeResize.handleMouseDown}
                            onKeyDown={fileTreeResize.handleKeyDown}
                            className={`w-1 shrink-0 cursor-col-resize border-r border-[var(--border)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                              fileTreeResize.isDragging
                                ? 'bg-[var(--primary)]/60'
                                : 'bg-transparent hover:bg-[var(--primary)]/50'
                            }`}
                          />
                        </>
                      )}
                      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
                        <EditorTabsBar
                          tabs={openTabs}
                          activeTabId={activeTabId}
                          onSelectTab={setActiveTab}
                          onCloseTab={handleCloseTabRequest}
                          onCloseOtherTabs={closeOtherTabs}
                          onCloseSavedTabs={closeSavedTabs}
                        />
                        <div className="relative flex-1 overflow-hidden">
                          {activeTab?.tabType === 'side-question' ? (
                            <SideQuestionPane
                              tabId={activeTab.id}
                              initialQuote={activeTab.initialQuote}
                              onClose={() => handleCloseTabRequest(activeTab)}
                            />
                          ) : (
                            <MonacoEditorPane />
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {effectiveAuxDrawer === 'review' && (
                    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
                      {isDiffOpen ? <SplitDiffContainer /> : <ReviewChangesPanel />}
                    </div>
                  )}

                  {effectiveAuxDrawer === 'debugger' && (
                    <div className="flex flex-1 min-h-0 overflow-hidden">
                      <DebugSidebarPanel projectId={activeProjectId || 'default'} />
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Bottom Docked Terminal Panel (TASK-018) */}
          <BottomPanelContainer defaultCwd={activeProjectPath || projectPath || undefined} />
        </div>
      </div>

      {/* Workspace Bottom Status Bar (TASK-019 / FEAT-SCR02-010) */}
      <WorkspaceStatusBar
        onOpenAutoTuner={() => setIsAutoTunerOpen(true)}
        onGitClick={() => setActiveAuxDrawer((prev) => (prev === 'review' ? null : 'review'))}
      />

      {/* Dirty Tab Confirmation Dialog */}
      {closingDirtyTab && (
        <DirtyFileCloseDialog
          tab={closingDirtyTab}
          onSaveAndClose={handleSaveAndClose}
          onDiscardAndClose={handleDiscardAndClose}
          onCancel={() => setClosingDirtyTab(null)}
        />
      )}

      {/* Modal SCR-05: Model Registry & Auto-Tuner */}
      {isAutoTunerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E141C]/80 backdrop-blur-sm p-6 animate-in fade-in duration-150">
          <div className="w-full max-w-5xl max-h-[90vh] overflow-y-auto">
            <ModelRegistryManager onClose={() => setIsAutoTunerOpen(false)} />
          </div>
        </div>
      )}

      {/* Checkpoint & Instant Rollback Overlays (TASK-016 & TASK-017 & TASK-019) */}
      <UnsavedChangesConflictDialog />
      <PostRollbackSynergyBanner
        onLearnFromMistake={(checkpointId) => openLearnModal(checkpointId)}
      />
      <PostRollbackLearnModal />
      <RollbackOverlayModal
        isOpen={isRollbackModalOpen}
        onClose={() => setIsRollbackModalOpen(false)}
      />
      <CheckpointHistoryModal
        isOpen={isTimelineModalOpen}
        onClose={() => setTimelineModalOpen(false)}
      />
      <LearnedRulesModal />
      <CustomizationsModal
        isOpen={isCustomizationsOpen}
        onClose={() => setIsCustomizationsOpen(false)}
      />

      <SshServersModal isOpen={isSshModalOpen} onClose={() => setIsSshModalOpen(false)} />
      <AdaptiveMemoryModal
        isOpen={isAdaptiveMemoryOpen}
        onClose={() => setIsAdaptiveMemoryOpen(false)}
        projectId={activeProjectPath || activeProjectId || 'current_project'}
      />
      <GitRepositoryVisualizerModal />
      <ThreeWayMergeModal />
      <SecretShieldAlertModal />
      <RemoteSyncConsentModal />
      <AddRemoteModal />
      <QuickOpenOverlay
        projectId={activeProjectPath || projectPath || activeProjectId || 'current_project'}
        activeFilePath={activeTab?.filePath}
        activeFileContent={activeTab?.content}
        onOpenFile={(path) => {
          let targetPath = path;
          const currentProject = activeProjectPath || projectPath;
          const isAbsolute = path.startsWith('/') || /^[a-zA-Z]:[/\\]/.test(path);
          if (!isAbsolute && currentProject) {
            const cleanProject = currentProject.replace(/[/\\]+$/, '');
            const cleanRelative = path.replace(/^[/\\]+/, '');
            const sep = cleanProject.includes('\\') ? '\\' : '/';
            targetPath = `${cleanProject}${sep}${cleanRelative}`;
          }
          openFile(targetPath);
          setActiveAuxDrawer('files');
        }}
        onExecuteCommand={handleExecutePaletteCommand}
      />
      {/* Floating Debugger Toolbar (TASK-031 / FEAT-SCR10-017 / FEAT-SCR10-018) */}
      <FloatingDebugToolbar projectId={activeProjectId || 'default'} />
      {/* AI Crash Analyzer Modal (TASK-033 / FEAT-SCR10-022) */}
      <AiCrashAnalyzerModal projectId={activeProjectId || 'default'} />
    </div>
  );
};
