import { Folder, MessageSquare, Pin, PinOff, Plus, Trash2, X } from 'lucide-react';
import type React from 'react';
import { useEffect } from 'react';
import { useAppStore } from '../../stores/appStore';
import { type ChatSession, useChatStore } from '../../stores/chatStore';
import { useWelcomeStore } from '../../stores/welcomeStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

interface ChatSessionsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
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

export const ChatSessionsDrawer: React.FC<ChatSessionsDrawerProps> = ({ isOpen, onClose }) => {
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
    if (!isOpen) return;
    syncCurrentSession();
    void loadInitialData();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, syncCurrentSession, loadInitialData]);

  if (!isOpen) return null;

  const pinned = sessions.filter((s) => s.isPinned);
  const regular = sessions.filter((s) => !s.isPinned);

  const handleSelectSession = (session: ChatSession) => {
    switchSession(session.id);
    if (session.projectPath && session.projectPath !== activeProjectPath) {
      setActiveProject(session.projectName, session.projectPath, session.projectName);
      setProjectPath(session.projectPath);
    }
    if (!useChatStore.getState().isSidebarOpen) {
      useChatStore.getState().toggleSidebar();
    }
    onClose();
  };

  const handleNewChat = () => {
    createNewSession(activeProjectPath);
    if (!useChatStore.getState().isSidebarOpen) {
      useChatStore.getState().toggleSidebar();
    }
    onClose();
  };

  const handleSelectProject = (projId: string, projPath: string, projName: string) => {
    setActiveProject(projId, projPath, projName);
    setProjectPath(projPath);
    onClose();
  };

  const renderSessionRow = (s: ChatSession) => {
    const isActive = s.id === currentSessionId;
    return (
      <div
        key={s.id}
        className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
          isActive
            ? 'bg-[#1E293B] text-[#F8FAFC] border border-[#5BF0B8]/40'
            : 'text-[#CBD5E1] hover:bg-[#141C26] border border-transparent'
        }`}
      >
        <button
          type="button"
          onClick={() => handleSelectSession(s)}
          className="flex-1 min-w-0 text-left cursor-pointer"
        >
          <div className="truncate font-medium leading-snug">{s.title}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[#64748B]">
            <span className="truncate max-w-[130px]">{s.projectName}</span>
            <span>·</span>
            <span>{s.messages.length} сообщ.</span>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] font-mono text-[#64748B] group-hover:hidden">
            {formatCompactAge(s.updatedAt)}
          </span>
          <button
            type="button"
            onClick={() => togglePinSession(s.id)}
            aria-label={s.isPinned ? 'Открепить чат' : 'Закрепить чат'}
            title={s.isPinned ? 'Открепить' : 'Закрепить'}
            className="hidden group-hover:inline-flex rounded p-1 text-[#94A3B8] hover:bg-[#0E141C] hover:text-[#5BF0B8] cursor-pointer"
          >
            {s.isPinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => deleteSession(s.id)}
            aria-label={`Удалить чат ${s.title}`}
            title="Удалить чат"
            className="hidden group-hover:inline-flex rounded p-1 text-[#94A3B8] hover:bg-[#0E141C] hover:text-[#F87171] cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Чаты и проекты"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="flex h-full w-76 flex-col border-r border-[#243041] bg-[#0E141C] text-[#E2E8F0] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1E293B] px-3.5 py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
            <MessageSquare className="h-4 w-4 text-[#5BF0B8]" />
            <span>Чаты и проекты</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель чатов и проектов"
            className="rounded p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* + New Conversation button (Screenshot 6 style) */}
        <div className="p-3 border-b border-[#1E293B]/60">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center gap-2 rounded-lg border border-[#334155] bg-[#141C26] px-3 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#5BF0B8]/60 hover:bg-[#1E293B] transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 text-[#5BF0B8]" />
            <span>Новый чат</span>
          </button>
        </div>

        {/* Scrollable Conversations & Projects list */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {pinned.length > 0 && (
            <div>
              <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Закреплённые ({pinned.length})
              </div>
              <div className="space-y-1">{pinned.map(renderSessionRow)}</div>
            </div>
          )}

          <div>
            <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Диалоги ({regular.length})
            </div>
            {regular.length === 0 ? (
              <div className="px-2 py-2 text-[11px] text-[#64748B]">
                Начните диалог — история чатов автоматически сохранится здесь.
              </div>
            ) : (
              <div className="space-y-1">{regular.map(renderSessionRow)}</div>
            )}
          </div>

          {/* Projects switcher */}
          <div className="border-t border-[#1E293B] pt-3">
            <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Проекты ({recentProjects.length})
            </div>
            {recentProjects.length === 0 ? (
              <div className="px-2 py-1.5 text-[11px] text-[#64748B]">
                Нет сохранённых недавних проектов.
              </div>
            ) : (
              <div className="space-y-1">
                {recentProjects.map((proj) => {
                  const isCurrent = proj.path === activeProjectPath;
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => handleSelectProject(proj.id, proj.path, proj.name)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-[#123B2E]/50 text-[#5BF0B8] border border-[#5BF0B8]/30'
                          : 'text-[#CBD5E1] hover:bg-[#141C26] border border-transparent'
                      }`}
                    >
                      <Folder className="h-3.5 w-3.5 shrink-0 text-[#5BF0B8]" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{proj.name}</div>
                        <div className="truncate text-[10px] font-mono text-[#64748B]">
                          {proj.path}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
