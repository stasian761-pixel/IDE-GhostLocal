import {
  Archive,
  ChevronDown,
  ChevronRight,
  Folder,
  MessageSquare,
  MoreVertical,
  Plus,
  X,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAppStore } from '../../stores/appStore';
import { type ChatSession, useChatStore } from '../../stores/chatStore';
import { useWelcomeStore } from '../../stores/welcomeStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import {
  ChatSessionMenu,
  type ChatSessionMenuAnchor,
  formatSessionAsMarkdown,
} from './ChatSessionMenu';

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
  const renameSession = useChatStore((state) => state.renameSession);
  const togglePinSession = useChatStore((state) => state.togglePinSession);
  const toggleUnreadSession = useChatStore((state) => state.toggleUnreadSession);
  const forkSession = useChatStore((state) => state.forkSession);
  const splitSession = useChatStore((state) => state.splitSession);
  const toggleArchiveSession = useChatStore((state) => state.toggleArchiveSession);
  const deleteSession = useChatStore((state) => state.deleteSession);
  const syncCurrentSession = useChatStore((state) => state.syncCurrentSession);

  const recentProjects = useWelcomeStore((state) => state.recentProjects);
  const loadInitialData = useWelcomeStore((state) => state.loadInitialData);
  const activeProjectPath = useWorkspaceStore((state) => state.projectPath);
  const setProjectPath = useWorkspaceStore((state) => state.setProjectPath);
  const setActiveProject = useAppStore((state) => state.setActiveProject);

  const [openMenu, setOpenMenu] = useState<{
    sessionId: string;
    anchor: ChatSessionMenuAnchor;
  } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);

  const closeMenu = useCallback(() => setOpenMenu(null), []);

  useEffect(() => {
    if (!isOpen) {
      setOpenMenu(null);
      setRenamingId(null);
      return;
    }
    syncCurrentSession();
    void loadInitialData();
  }, [isOpen, syncCurrentSession, loadInitialData]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (openMenu || renamingId) return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, openMenu, renamingId]);

  if (!isOpen) return null;

  const pinned = sessions.filter((s) => !s.isArchived && s.isPinned);
  const regular = sessions.filter((s) => !s.isArchived && !s.isPinned);
  const archived = sessions.filter((s) => Boolean(s.isArchived));

  const activeMenuSession = openMenu
    ? (sessions.find((s) => s.id === openMenu.sessionId) ?? null)
    : null;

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

  const handleStartRename = (session: ChatSession) => {
    setRenamingId(session.id);
    setRenameDraft(session.title);
  };

  const handleCommitRename = (sessionId: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      renameSession(sessionId, trimmed);
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleCancelRename = () => {
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleCopySession = (session: ChatSession) => {
    const markdown = formatSessionAsMarkdown(session);
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      toast.error('Буфер обмена недоступен');
      return;
    }
    void navigator.clipboard
      .writeText(markdown)
      .then(() => {
        toast.success('Чат скопирован в буфер обмена');
      })
      .catch(() => {
        toast.error('Не удалось скопировать чат в буфер обмена');
      });
  };

  const handleOpenMenu = (sessionId: string, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (openMenu?.sessionId === sessionId) {
      setOpenMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setOpenMenu({
      sessionId,
      anchor: {
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom,
        right: rect.right,
      },
    });
  };

  const renderSessionRow = (s: ChatSession) => {
    const isActive = s.id === currentSessionId;
    const isRenaming = renamingId === s.id;
    const isMenuOpen = openMenu?.sessionId === s.id;

    return (
      <div
        key={s.id}
        className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
          isActive
            ? 'bg-[#1E293B] text-[#F8FAFC] border border-[#5BF0B8]/40'
            : 'text-[#CBD5E1] hover:bg-[#141C26] border border-transparent'
        }`}
      >
        {isRenaming ? (
          <input
            type="text"
            value={renameDraft}
            aria-label={`Новое название чата ${s.title}`}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => handleCommitRename(s.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                handleCommitRename(s.id);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                handleCancelRename();
              }
            }}
            // biome-ignore lint/a11y/noAutofocus: intentional focus transfer on explicit inline rename action
            autoFocus
            className="flex-1 min-w-0 rounded border border-[#5BF0B8]/70 bg-[#0E141C] px-2 py-1 text-xs text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]"
          />
        ) : (
          <button
            type="button"
            onClick={() => handleSelectSession(s)}
            className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] rounded"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {s.isUnread && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-[#5BF0B8]"
                  aria-label="Непрочитанный чат"
                  title="Непрочитанный чат"
                />
              )}
              <span
                className={`truncate leading-snug ${s.isUnread ? 'font-semibold text-[#F8FAFC]' : 'font-medium'}`}
              >
                {s.title}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[#64748B]">
              <span className="truncate max-w-[130px]">{s.projectName}</span>
              <span>·</span>
              <span>{s.messages.length} сообщ.</span>
            </div>
          </button>
        )}

        {!isRenaming && (
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[10px] font-mono text-[#64748B]">
              {formatCompactAge(s.updatedAt)}
            </span>
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => handleOpenMenu(s.id, e)}
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              aria-label={`Действия для чата ${s.title}`}
              title="Действия"
              className={`rounded p-1 text-[#94A3B8] transition-colors hover:bg-[#0E141C] hover:text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] cursor-pointer ${
                isMenuOpen
                  ? 'bg-[#0E141C] text-[#5BF0B8] opacity-100'
                  : 'opacity-70 group-hover:opacity-100 focus-visible:opacity-100'
              }`}
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex bg-[#0B0F17]/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Чаты и проекты"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !openMenu && !renamingId) onClose();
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
            className="rounded p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* + New Conversation button */}
        <div className="p-3 border-b border-[#1E293B]/60">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center gap-2 rounded-lg border border-[#334155] bg-[#141C26] px-3 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#5BF0B8]/60 hover:bg-[#1E293B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] transition-colors cursor-pointer"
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

          {archived.length > 0 && (
            <div className="border-t border-[#1E293B]/70 pt-2">
              <button
                type="button"
                onClick={() => setIsArchiveOpen((prev) => !prev)}
                aria-expanded={isArchiveOpen}
                className="flex w-full items-center gap-1.5 rounded px-1 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#CBD5E1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] cursor-pointer"
              >
                {isArchiveOpen ? (
                  <ChevronDown className="h-3 w-3 shrink-0" />
                ) : (
                  <ChevronRight className="h-3 w-3 shrink-0" />
                )}
                <Archive className="h-3 w-3 shrink-0" />
                <span>Архив ({archived.length})</span>
              </button>
              {isArchiveOpen && (
                <div className="mt-1.5 space-y-1">{archived.map(renderSessionRow)}</div>
              )}
            </div>
          )}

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
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] cursor-pointer ${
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

      {activeMenuSession && openMenu && (
        <ChatSessionMenu
          session={activeMenuSession}
          anchor={openMenu.anchor}
          onClose={closeMenu}
          onRename={handleStartRename}
          onTogglePin={togglePinSession}
          onToggleUnread={toggleUnreadSession}
          onCopy={handleCopySession}
          onFork={forkSession}
          onSplit={splitSession}
          onToggleArchive={toggleArchiveSession}
          onDelete={deleteSession}
        />
      )}
    </div>
  );
};
