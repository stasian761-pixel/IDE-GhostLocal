import { type UnlistenFn, listen } from '@tauri-apps/api/event';
import {
  ArrowLeft,
  BookOpen,
  Brain,
  Bug,
  CloudDownload,
  Command,
  Cpu,
  FolderPlus,
  FolderTree,
  GitGraph,
  Globe,
  HardDrive,
  History,
  MessageSquareCode,
  PanelRight,
  Play,
  Puzzle,
  RotateCcw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorTab } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import { useChatStore } from '../../stores/chatStore';
import { useCheckpointStore } from '../../stores/checkpointStore';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { useGitStore } from '../../stores/gitStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { usePluginStore } from '../../stores/pluginStore';
import { useProjectWizardStore } from '../../stores/projectWizardStore';
import { useQuickOpenStore } from '../../stores/quickOpenStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useTerminalStore } from '../../stores/terminalStore';
import { useTimelineStore } from '../../stores/timelineStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { AgentSidebarContainer } from '../chat/AgentSidebarContainer';
import { ChatSessionsDrawer } from '../chat/ChatSessionsDrawer';
import { SideQuestionPane } from '../chat/SideQuestionPane';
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
import { GitStagingPanel } from '../git/GitStagingPanel';
import { RemoteSyncConsentModal } from '../git/RemoteSyncConsentModal';
import { SecretShieldAlertModal } from '../git/SecretShieldAlertModal';
import { ThreeWayMergeModal } from '../git/ThreeWayMergeModal';
import { LearnedRulesModal } from '../knowledge/LearnedRulesModal';
import { WorkspaceStatusBar } from '../layout/WorkspaceStatusBar';
import { QuickOpenOverlay } from '../palette/QuickOpenOverlay';
import { ModelRegistryManager } from '../settings/ModelRegistryManager';
import { SshServersModal } from '../settings/SshServersModal';
import { BottomPanelContainer } from '../terminal/BottomPanelContainer';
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
  const setActiveProject = useAppStore((state) => state.setActiveProject);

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

  const isChatSidebarOpen = useChatStore((state) => state.isSidebarOpen);
  const toggleChatSidebar = useChatStore((state) => state.toggleSidebar);

  const isTerminalOpen = useTerminalStore((state) => state.isOpen);
  const toggleTerminal = useTerminalStore((state) => state.toggleTerminal);
  const [isAutoTunerOpen, setIsAutoTunerOpen] = useState(false);
  const [isRollbackModalOpen, setIsRollbackModalOpen] = useState(false);
  const [isAdaptiveMemoryOpen, setIsAdaptiveMemoryOpen] = useState(false);
  const [isCustomizationsOpen, setIsCustomizationsOpen] = useState(false);
  const [isSshModalOpen, setIsSshModalOpen] = useState(false);
  const [isSessionsDrawerOpen, setIsSessionsDrawerOpen] = useState(false);
  const chatSessionsCount = useChatStore((state) => state.sessions.length);
  const [closingDirtyTab, setClosingDirtyTab] = useState<EditorTab | null>(null);
  const [activeSidebarTab, setActiveSidebarTab] = useState<'files' | 'git' | 'debugger'>('files');
  const gitDirtyCount = useGitStore((state) => state.dirtyCount);

  // Resizable File Tree Explorer / Git Staging Sidebar (SCR-01 & SCR-09)
  const [fileTreeWidth, setFileTreeWidth] = useState(280);
  const [isTreeResizing, setIsTreeResizing] = useState(false);
  const startTreeXRef = useRef(0);
  const startTreeWidthRef = useRef(280);

  const startTreeResizing = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsTreeResizing(true);
      startTreeXRef.current = e.clientX;
      startTreeWidthRef.current = fileTreeWidth;
    },
    [fileTreeWidth],
  );

  useEffect(() => {
    if (!isTreeResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const delta = e.clientX - startTreeXRef.current;
      const newWidth = Math.max(200, Math.min(600, startTreeWidthRef.current + delta));
      setFileTreeWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsTreeResizing(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
    };
  }, [isTreeResizing]);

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
        if (sidebarCollapsed) {
          toggleSidebar();
          setActiveSidebarTab('debugger');
        } else if (activeSidebarTab === 'debugger') {
          toggleSidebar();
        } else {
          setActiveSidebarTab('debugger');
        }
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        (e.code === 'KeyG' || e.key === 'g' || e.key === 'G' || e.key === 'п' || e.key === 'П')
      ) {
        e.preventDefault();
        if (sidebarCollapsed) {
          toggleSidebar();
          setActiveSidebarTab('git');
        } else if (activeSidebarTab === 'git') {
          toggleSidebar();
        } else {
          setActiveSidebarTab('git');
        }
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
  }, [
    toggleSidebar,
    toggleTerminal,
    sidebarCollapsed,
    activeSidebarTab,
    activeProjectId,
    handleDebuggerHotkeys,
    saveActiveFile,
  ]);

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
        if (!isChatSidebarOpen) toggleChatSidebar();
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

  return (
    <div className="flex h-full w-full flex-col bg-[#0E141C] text-[#E2E8F0]">
      {/* Workspace Sub-Toolbar */}
      <div className="flex h-8 w-full items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-3 text-xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveProject(null)}
            aria-label="Закрыть проект и вернуться на экран приветствия"
            className="flex items-center gap-1 text-[#94A3B8] hover:text-[#E2E8F0] focus-visible:ring-1 focus-visible:ring-[#5BF0B8] rounded px-1.5 py-0.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Закрыть проект</span>
          </button>
          <span className="text-[#1E293B]">|</span>
          <span className="font-semibold text-[#E2E8F0]">Проект: {displayProjectName}</span>
          <span className="rounded bg-[#0E141C] px-1.5 py-0.2 text-[10px] text-[#5BF0B8]">
            🌿 dev
          </span>
          <button
            type="button"
            onClick={() => setIsSessionsDrawerOpen(true)}
            aria-label="Чаты и проекты"
            title="Переключение между чатами и проектами"
            className="ml-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--foreground)] hover:border-[#5BF0B8]/50 hover:text-[#5BF0B8] transition-colors cursor-pointer"
          >
            <MessageSquareCode className="h-3.5 w-3.5 text-[#5BF0B8]" />
            <span>Чаты и проекты</span>
            {chatSessionsCount > 0 && (
              <span className="rounded-full bg-[#1E293B] px-1.5 py-0 text-[10px] font-mono text-[#94A3B8]">
                {chatSessionsCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2">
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
            className="flex items-center gap-1 rounded bg-[#5BF0B8] px-2 py-0.5 text-[11px] font-medium text-[#0E141C] hover:bg-[#5BF0B8]/90 focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>Запустить (F5)</span>
          </button>
          <button
            type="button"
            onClick={toggleChatSidebar}
            aria-label={
              isChatSidebarOpen
                ? 'Скрыть боковую панель AI (Ctrl+J)'
                : 'Открыть боковую панель AI (Ctrl+J)'
            }
            title={
              isChatSidebarOpen
                ? 'Скрыть панель AI-конвейера (Ctrl+J)'
                : 'Открыть панель AI-конвейера (Ctrl+J)'
            }
            aria-pressed={isChatSidebarOpen}
            className={`flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
              isChatSidebarOpen
                ? 'bg-[#1E293B] border border-[#5BF0B8]/50 text-[#5BF0B8]'
                : 'bg-[#0E141C] border border-[#1E293B] text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] hover:border-[#5BF0B8]/40'
            }`}
          >
            <PanelRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Activity Bar */}
        <div className="flex w-11 flex-col items-center justify-between border-r border-[var(--border)] bg-[var(--card)] py-2 text-[var(--muted-foreground)]">
          <div className="flex w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto px-1 pt-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => {
                if (sidebarCollapsed) {
                  toggleSidebar();
                  setActiveSidebarTab('files');
                } else if (activeSidebarTab === 'files') {
                  toggleSidebar();
                } else {
                  setActiveSidebarTab('files');
                }
              }}
              aria-label="Файловый проводник (Ctrl+B)"
              title="Файловый проводник (Ctrl+B)"
              className={`flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] hover:text-[#E2E8F0] ${
                !sidebarCollapsed && activeSidebarTab === 'files'
                  ? 'text-[#5BF0B8] bg-[#0E141C]'
                  : ''
              }`}
            >
              <FolderTree className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => useQuickOpenStore.getState().open('')}
              aria-label="Поиск по проекту (Ctrl+P)"
              title="Поиск по проекту (Ctrl+P)"
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => useQuickOpenStore.getState().open('>')}
              aria-label="Палитра команд (Ctrl+Shift+P)"
              title="Палитра команд (Ctrl+Shift+P)"
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
            >
              <Command className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void useProjectWizardStore.getState().openWizard()}
              aria-label="Новый проект (Ctrl+Shift+N)"
              title="Новый проект (Ctrl+Shift+N)"
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--primary)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
            >
              <FolderPlus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleChatSidebar}
              aria-label="AI Агент чат и конвейер субагентов (Ctrl+J)"
              title="AI Агент чат и конвейер субагентов (Ctrl+J)"
              className={`flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] hover:text-[#E2E8F0] ${
                isChatSidebarOpen ? 'text-[#9B77F5] bg-[#0E141C]' : ''
              }`}
            >
              <MessageSquareCode className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsAdaptiveMemoryOpen(true)}
              aria-label="Адаптивная память и база знаний"
              title="Адаптивная память и база знаний"
              className={`flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] hover:text-[#5BF0B8] transition-colors cursor-pointer ${
                isAdaptiveMemoryOpen ? 'text-[#5BF0B8] bg-[#0E141C]' : 'text-[#94A3B8]'
              }`}
            >
              <Brain className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setTimelineModalOpen(true)}
              aria-label="История чекпоинтов и таймлайн (Ctrl+Alt+H)"
              title="История чекпоинтов и таймлайн (Ctrl+Alt+H)"
              className={`flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] hover:text-[#E2E8F0] ${
                isTimelineModalOpen ? 'text-[#5BF0B8] bg-[#0E141C]' : ''
              }`}
            >
              <History className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (sidebarCollapsed) {
                  toggleSidebar();
                  setActiveSidebarTab('git');
                } else if (activeSidebarTab === 'git') {
                  toggleSidebar();
                } else {
                  setActiveSidebarTab('git');
                }
              }}
              aria-label="Контроль версий Git (Ctrl+Shift+G)"
              title="Контроль версий Git (Ctrl+Shift+G)"
              className={`relative flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] hover:text-[#E2E8F0] ${
                !sidebarCollapsed && activeSidebarTab === 'git' ? 'text-[#5BF0B8] bg-[#0E141C]' : ''
              }`}
            >
              <GitGraph className="h-4 w-4" />
              {gitDirtyCount > 0 && (
                <span className="absolute -top-0.5 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#5BF0B8] px-1 text-[9px] font-bold text-[#0E141C] shadow-xs">
                  {gitDirtyCount > 99 ? '99+' : gitDirtyCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (sidebarCollapsed) {
                  toggleSidebar();
                  setActiveSidebarTab('debugger');
                } else if (activeSidebarTab === 'debugger') {
                  toggleSidebar();
                } else {
                  setActiveSidebarTab('debugger');
                }
              }}
              aria-label="Отладка и запуск DAP (Ctrl+Shift+D)"
              title="Отладка и запуск DAP (Ctrl+Shift+D)"
              className={`flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] hover:text-[#5BF0B8] transition-colors cursor-pointer ${
                !sidebarCollapsed && activeSidebarTab === 'debugger'
                  ? 'text-[#5BF0B8] bg-[#0E141C]'
                  : 'text-[#94A3B8]'
              }`}
            >
              <Bug className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsAutoTunerOpen(true)}
              aria-label="Авто-тюнер и менеджер моделей"
              title="Авто-тюнер и менеджер моделей (Hot-Swap)"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] hover:text-[#E2E8F0]"
            >
              <Cpu className="h-4 w-4 text-[#5BF0B8]" />
            </button>
            <button
              type="button"
              onClick={() => void useModelHubStore.getState().openModelHub('local')}
              aria-label="Локальные .gguf модели и импорт с диска"
              title="Локальные .gguf модели и импорт с диска"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
            >
              <HardDrive className="h-4 w-4 text-[var(--primary)]" />
            </button>
            <button
              type="button"
              onClick={() => void useModelHubStore.getState().openModelHub()}
              aria-label="Model Hub и загрузки моделей"
              title="Model Hub и загрузки моделей (Hugging Face)"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
            >
              <CloudDownload className="h-4 w-4 text-[var(--primary)]" />
            </button>
            <button
              type="button"
              onClick={() => void useModelHubStore.getState().openModelHub('webGateway')}
              aria-label="Web-поиск агента (Shield)"
              title="Web-поиск агента (Shield)"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
            >
              <Globe className="h-4 w-4 text-[var(--primary)]" />
            </button>
            <button
              type="button"
              onClick={() => void useModelHubStore.getState().openModelHub('audit')}
              aria-label="Журнал Air-Gapped Shield и HF Token"
              title="Журнал Air-Gapped Shield и HF Token"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4 text-[var(--primary)]" />
            </button>
            <button
              type="button"
              onClick={() => void usePluginStore.getState().openPluginManager()}
              aria-label="Расширения (Ctrl+Shift+X)"
              title="Расширения (Ctrl+Shift+X)"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
            >
              <Puzzle className="h-4 w-4 text-[var(--primary)]" />
            </button>
            <button
              type="button"
              onClick={() => triggerInstantRollback()}
              aria-label="Мгновенный откат Safe Undo (Ctrl+Alt+Z)"
              title="Мгновенный откат Safe Undo (Ctrl+Alt+Z)"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] text-amber-400 hover:text-amber-300 active:scale-[0.98] transition-all cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsCustomizationsOpen(true)}
              aria-label="Навыки и правила (Customizations) (Ctrl+Shift+M)"
              title="Навыки и правила (Customizations) (Ctrl+Shift+M)"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] text-[#9B77F5] hover:text-[#C4B5FD] transition-colors cursor-pointer"
            >
              <BookOpen className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsSshModalOpen(true)}
              aria-label="VPS / SSH-серверы (Explicit Gateway)"
              title="VPS / SSH-серверы (Explicit Gateway)"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] text-[#5BF0B8] hover:text-[#86F7CE] transition-colors cursor-pointer"
            >
              <Server className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={toggleTerminal}
              aria-label="Встроенный терминал (Ctrl+`)"
              title="Встроенный терминал (Ctrl+`)"
              className={`flex h-7 w-7 items-center justify-center rounded hover:bg-[#1E293B] hover:text-[#E2E8F0] ${
                isTerminalOpen ? 'text-[#5BF0B8] bg-[#0E141C]' : ''
              }`}
            >
              <Terminal className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void useSettingsStore.getState().openSettings(activeProjectPath)}
              aria-label="Настройки (Ctrl+,)"
              title="Настройки (Ctrl+,)"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Collapsible and Resizable Sidebar (Files / Git Staging) */}
        {!sidebarCollapsed && (
          <div
            style={{ width: `${fileTreeWidth}px` }}
            className="relative h-full shrink-0 border-r border-[#1E293B]"
          >
            {activeSidebarTab === 'files' ? (
              <FileTreeExplorer />
            ) : activeSidebarTab === 'git' ? (
              <GitStagingPanel />
            ) : (
              <DebugSidebarPanel projectId={activeProjectId || 'default'} />
            )}
            {/* Drag Resizer on right border of Sidebar */}
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-valuenow={fileTreeWidth}
              aria-valuemin={200}
              aria-valuemax={600}
              aria-label="Изменить размер проводника файлов"
              onMouseDown={startTreeResizing}
              className={`absolute -right-1 top-0 z-30 h-full w-2 cursor-ew-resize hover:bg-[#5BF0B8]/40 transition-colors ${
                isTreeResizing ? 'bg-[#5BF0B8] w-2' : ''
              }`}
            />
          </div>
        )}

        {/* Central Workspace Area (Tabs + Monaco Editor + Bottom Panel Terminal) */}
        <div className="flex flex-1 flex-col overflow-hidden bg-[#0E141C]">
          {/* Tabs Bar */}
          <EditorTabsBar
            tabs={openTabs}
            activeTabId={activeTabId}
            onSelectTab={setActiveTab}
            onCloseTab={handleCloseTabRequest}
            onCloseOtherTabs={closeOtherTabs}
            onCloseSavedTabs={closeSavedTabs}
          />

          {/* Monaco Editor Pane or Split Diff or Side Question Container */}
          <div className="flex-1 overflow-hidden relative">
            {isDiffOpen ? (
              <SplitDiffContainer />
            ) : activeTab?.tabType === 'side-question' ? (
              <SideQuestionPane
                tabId={activeTab.id}
                initialQuote={activeTab.initialQuote}
                onClose={() => handleCloseTabRequest(activeTab)}
              />
            ) : (
              <MonacoEditorPane />
            )}
          </div>

          {/* Bottom Docked Terminal Panel (TASK-018) */}
          <BottomPanelContainer defaultCwd={activeProjectPath || projectPath || undefined} />
        </div>

        {/* Right Subagent Pipeline Chat Sidebar */}
        <AgentSidebarContainer />
      </div>

      {/* Workspace Bottom Status Bar (TASK-019 / FEAT-SCR02-010) */}
      <WorkspaceStatusBar
        onOpenAutoTuner={() => setIsAutoTunerOpen(true)}
        onGitClick={() => {
          setActiveSidebarTab('git');
          if (sidebarCollapsed) toggleSidebar();
        }}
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

      <ChatSessionsDrawer
        isOpen={isSessionsDrawerOpen}
        onClose={() => setIsSessionsDrawerOpen(false)}
      />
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
