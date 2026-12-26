import {
  Archive,
  ArchiveRestore,
  Copy,
  GitBranch,
  Mail,
  MailOpen,
  Pencil,
  Pin,
  PinOff,
  Scissors,
  Trash2,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ChatSession } from '../../stores/chatStore';

const ROLE_LABELS: Record<string, string> = {
  user: 'Пользователь',
  assistant: 'Ассистент',
  coder: 'Кодер',
  reviewer: 'Ревьюер',
  system: 'Система',
};

export function formatSessionAsMarkdown(session: ChatSession): string {
  const header = `# ${session.title}\n\n`;
  if (session.messages.length === 0) {
    return `${header}_Диалог пуст._`;
  }
  const body = session.messages
    .map((m) => {
      const label = ROLE_LABELS[m.role] ?? m.role;
      return `## ${label}\n\n${m.content.trim()}`;
    })
    .join('\n\n---\n\n');
  return `${header}${body}`;
}

export interface ChatSessionMenuAnchor {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

interface ChatSessionMenuProps {
  session: ChatSession;
  anchor: ChatSessionMenuAnchor;
  onClose: () => void;
  onRename: (session: ChatSession) => void;
  onTogglePin: (sessionId: string) => void;
  onToggleUnread: (sessionId: string) => void;
  onCopy: (session: ChatSession) => void;
  onFork: (sessionId: string) => void;
  onSplit: (sessionId: string) => void;
  onToggleArchive: (sessionId: string) => void;
  onDelete: (sessionId: string) => void;
}

const MENU_WIDTH = 224;
const MENU_ESTIMATED_HEIGHT = 320;
const VIEWPORT_PADDING = 8;

function computeMenuPosition(
  anchor: ChatSessionMenuAnchor,
  menuHeight: number,
): { top: number; left: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  let left = anchor.right - MENU_WIDTH;
  if (left < VIEWPORT_PADDING) {
    left = Math.min(anchor.left, vw - MENU_WIDTH - VIEWPORT_PADDING);
  }
  left = Math.max(VIEWPORT_PADDING, Math.min(left, vw - MENU_WIDTH - VIEWPORT_PADDING));

  let top = anchor.bottom + 4;
  if (top + menuHeight > vh - VIEWPORT_PADDING) {
    top = Math.max(VIEWPORT_PADDING, anchor.top - menuHeight - 4);
  }

  return { top, left };
}

export const ChatSessionMenu: React.FC<ChatSessionMenuProps> = ({
  session,
  anchor,
  onClose,
  onRename,
  onTogglePin,
  onToggleUnread,
  onCopy,
  onFork,
  onSplit,
  onToggleArchive,
  onDelete,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(() => computeMenuPosition(anchor, MENU_ESTIMATED_HEIGHT));

  useLayoutEffect(() => {
    const height = menuRef.current?.offsetHeight || MENU_ESTIMATED_HEIGHT;
    setPos(computeMenuPosition(anchor, height));
  }, [anchor]);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [onClose]);

  const itemBaseClass =
    'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] transition-colors hover:bg-[#1E293B] hover:text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8] cursor-pointer';

  const menuContent = (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Меню действий для чата ${session.title}`}
      style={{ top: pos.top, left: pos.left, width: MENU_WIDTH }}
      className="fixed z-[70] rounded-lg border border-[#2A374A] bg-[#141C26] p-1 shadow-2xl"
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onRename(session);
        }}
        className={itemBaseClass}
      >
        <Pencil className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        <span>Переименовать</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onTogglePin(session.id);
          onClose();
        }}
        className={itemBaseClass}
      >
        {session.isPinned ? (
          <PinOff className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        ) : (
          <Pin className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        )}
        <span>{session.isPinned ? 'Открепить' : 'Закрепить'}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onToggleUnread(session.id);
          onClose();
        }}
        className={itemBaseClass}
      >
        {session.isUnread ? (
          <MailOpen className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        ) : (
          <Mail className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        )}
        <span>{session.isUnread ? 'Пометить как прочитанное' : 'Пометить как непрочитанное'}</span>
      </button>

      <hr className="my-1 border-0 border-t border-[#243041]" />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onCopy(session);
          onClose();
        }}
        className={itemBaseClass}
      >
        <Copy className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        <span>Копировать</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onFork(session.id);
          onClose();
        }}
        className={itemBaseClass}
      >
        <GitBranch className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        <span>Создать ответвление</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onSplit(session.id);
          onClose();
        }}
        className={itemBaseClass}
      >
        <Scissors className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        <span>Разделить</span>
      </button>

      <hr className="my-1 border-0 border-t border-[#243041]" />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onToggleArchive(session.id);
          onClose();
        }}
        className={itemBaseClass}
      >
        {session.isArchived ? (
          <ArchiveRestore className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        ) : (
          <Archive className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
        )}
        <span>{session.isArchived ? 'Разархивировать' : 'Архивировать'}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onDelete(session.id);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs text-[#F87171] transition-colors hover:bg-[#2B1820] hover:text-[#FCA5A5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F87171] cursor-pointer"
      >
        <Trash2 className="h-3.5 w-3.5 shrink-0" />
        <span>Удалить</span>
      </button>
    </div>
  );

  return createPortal(menuContent, document.body);
};
