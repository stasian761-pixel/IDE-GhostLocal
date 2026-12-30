import {
  ArrowLeft,
  BookOpen,
  Brain,
  Cpu,
  Folder,
  FolderPlus,
  Pin,
  PinOff,
  Plus,
  Puzzle,
  Server,
  Settings,
  Trash2,
} from 'lucide-react';
import type React from 'react';
import { useEffect } from 'react';
import { useAppStore } from '../../stores/appStore';
import { type ChatSession, useChatStore } from '../../stores/chatStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { usePluginStore } from '../../stores/pluginStore';
import { useProjectWizardStore } from '../../stores/projectWizardStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useWelcomeStore } from '../../stores/welcomeStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

export interface AgenticLeftSidebarProps {
  width?: number;
  onOpenCustomizations: () => void;
  onOpenAdaptiveMemory: () => void;
  onOpenAutoTuner: () => void;
  onOpenSshServers: () => void;
}

function formatCompactAge(ts: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return 'сейчас';
  if (diffMin < 60) return `${diffMin}м`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}ч`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}д`;
}

export const AgenticLeftSidebar: React.FC<AgenticLeftSidebarProps> = ({
  width = 240,
  onOpenCustomizations,
  onOpenAdaptiveMemory,
  onOpenAutoTuner,
  onOpenSshServers,
}) => {
  const sessions = useChatStore((state) => state.sessions);
  const currentSessionId = useChatStore((state) => state.currentSessionId);
  const createNewSession = useChatStore((state) => state.createNewSession);
  const switchSession = useChatStore((state) => state.switchSession);
  const togglePinSession = useChatStore((state) => state.togglePinSession);
  const deleteSession = useChatStore((state) => state.deleteSession);
  const syncCurrentSession = useChatStore((state) => state.syncCurrentSession);

  const recentProjects = useWelcomeStore((state) => state.recentProjects);
  const loadInitialData = useWelcomeStore((state) => state.loadInitialData);
  const activeProjectPath = useWorkspaceStore((state) => state.projectPath);
  const setProjectPath = useWorkspaceStore((state) => state.setProjectPath);
  const setActiveProject = useAppStore((state) => state.setActiveProject);

  useEffect(() => {
    syncCurrentSession();
    void loadInitialData();
  }, [syncCurrentSession, loadInitialData]);

  const pinned = sessions.filter((s) => s.isPinned);
  const regular = sessions.filter((s) => !s.isPinned);

  const handleSelectSession = (session: ChatSession) => {
    switchSession(session.id);
    if (session.projectPath && session.projectPath !== activeProjectPath) {
      setActiveProject(session.projectName, session.projectPath, session.projectName);
      setProjectPath(session.projectPath);
    }
  };

  const handleNewChat = () => {
    createNewSession(activeProjectPath);
  };

  const handleSelectProject = (projId: string, projPath: string, projName: string) => {
    setActiveProject(projId, projPath, projName);
    setProjectPath(projPath);
  };

  const renderSessionRow = (s: ChatSession) => {
    const isActive = s.id === currentSessionId;
    return (
      <div
        key={s.id}
        className={`group flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
          isActive
            ? 'bg-[var(--muted)] text-[var(--foreground)] font-medium border border-[var(--border)]'
            : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] border border-transparent'
        }`}
      >
        <button
          type="button"
          onClick={() => handleSelectSession(s)}
          className="flex-1 min-w-0 text-left cursor-pointer"
          title={`${s.title} (${s.projectName})`}
        >
          <div className="truncate leading-snug">{s.title}</div>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <span className="text-[10px] font-mono text-[var(--muted-foreground)]/80 group-hover:hidden">
            {formatCompactAge(s.updatedAt)}
          </span>
          <button
            type="button"
            onClick={() => togglePinSession(s.id)}
            aria-label={s.isPinned ? 'Открепить чат' : 'Закрепить чат'}
            title={s.isPinned ? 'Открепить' : 'Закрепить'}
            className="hidden group-hover:inline-flex rounded p-0.5 text-[var(--muted-foreground)] hover:text-[var(--primary)] cursor-pointer"
          >
            {s.isPinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => deleteSession(s.id)}
            aria-label={`Удалить чат ${s.title}`}
            title="Удалить чат"
            className="hidden group-hover:inline-flex rounded p-0.5 text-[var(--muted-foreground)] hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside
      aria-label="Навигация и чаты Antigravity"
      style={{ width: `${width}px` }}
      className="flex h-full min-w-[180px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--card)]/75 text-[var(--foreground)] select-none"
    >
      {/* + New Conversation button (Antigravity 2.0 top CTA) */}
      <div className="p-2.5 pb-2">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex w-full items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)]/60 hover:bg-[var(--muted)]/70 transition-colors cursor-pointer shadow-2xs"
        >
          <Plus className="h-3.5 w-3.5 text-[var(--primary)]" />
          <span>Новый чат</span>
        </button>
      </div>

      {/* Quick Surfaces Navigation (Plugins, Skills, Models, Memory, SSH) */}
      <nav
        aria-label="Разделы приложения"
        className="px-2 pb-2 space-y-0.5 border-b border-[var(--border)]/60"
      >
        <button
          type="button"
          onClick={onOpenCustomizations}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
        >
          <BookOpen className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Скиллы и правила</span>
        </button>
        <button
          type="button"
          onClick={() => void usePluginStore.getState().openPluginManager()}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
        >
          <Puzzle className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Плагины и MCP</span>
        </button>
        <button
          type="button"
          onClick={() => void useModelHubStore.getState().openModelHub()}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
        >
          <Cpu className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Модели и Model Hub</span>
        </button>
        <button
          type="button"
          onClick={onOpenAdaptiveMemory}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
        >
          <Brain className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">База знаний и RAG</span>
        </button>
        <button
          type="button"
          onClick={onOpenSshServers}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
        >
          <Server className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">VPS / SSH серверы</span>
        </button>
      </nav>

      {/* Scrollable Conversations (Pinned / Idle) + Projects */}
      <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-3">
        {pinned.length > 0 && (
          <div>
            <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]/75">
              Закреплённые
            </div>
            <div className="space-y-0.5">{pinned.map(renderSessionRow)}</div>
          </div>
        )}

        <div>
          <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]/75">
            Диалоги
          </div>
          {regular.length === 0 ? (
            <div className="px-2 py-1 text-[11px] text-[var(--muted-foreground)]/70">
              Начните новый диалог — он сохранится здесь.
            </div>
          ) : (
            <div className="space-y-0.5">{regular.map(renderSessionRow)}</div>
          )}
        </div>

        {/* Projects quick switcher */}
        <div className="border-t border-[var(--border)]/60 pt-2.5">
          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]/75">
              Проекты
            </span>
            <button
              type="button"
              onClick={() => void useProjectWizardStore.getState().openWizard()}
              aria-label="Создать новый проект (Ctrl+Shift+N)"
              title="Новый проект (Ctrl+Shift+N)"
              className="rounded p-0.5 text-[var(--muted-foreground)] hover:text-[var(--primary)] cursor-pointer"
            >
              <FolderPlus className="h-3 w-3" />
            </button>
          </div>
          {recentProjects.length === 0 ? (
            <div className="px-2 py-1 text-[11px] text-[var(--muted-foreground)]/70">
              Нет недавних проектов
            </div>
          ) : (
            <div className="space-y-0.5">
              {recentProjects.slice(0, 6).map((proj) => {
                const isCurrent = proj.path === activeProjectPath;
                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => handleSelectProject(proj.id, proj.path, proj.name)}
                    title={proj.path}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[var(--muted)] text-[var(--foreground)] font-medium'
                        : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]/50 hover:text-[var(--foreground)]'
                    }`}
                  >
                    <Folder className="h-3 w-3 shrink-0 opacity-75" />
                    <span className="truncate">{proj.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Footer: Settings + Auto-Tuner + Welcome */}
      <div className="border-t border-[var(--border)]/70 p-2 space-y-0.5">
        <button
          type="button"
          onClick={onOpenAutoTuner}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
        >
          <Cpu className="h-3.5 w-3.5 text-[var(--primary)] shrink-0" />
          <span className="truncate">Авто-тюнер / Hot-Swap</span>
        </button>
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={() => void useSettingsStore.getState().openSettings(activeProjectPath)}
            aria-label="Настройки (Ctrl+,)"
            className="flex flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5 shrink-0" />
            <span>Настройки</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveProject(null)}
            aria-label="Закрыть проект и вернуться на экран приветствия"
            title="К списку проектов"
            className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60 hover:text-[var(--foreground)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
