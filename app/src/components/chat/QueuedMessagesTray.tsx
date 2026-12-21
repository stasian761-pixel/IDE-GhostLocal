import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Paperclip,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { type QueuedMessage, useChatStore } from '../../stores/chatStore';

interface QueuedMessageRowProps {
  item: QueuedMessage;
  onEdit: (id: string, nextPrompt: string) => void;
  onRemove: (id: string) => void;
  onSendNow: (id: string) => Promise<void>;
}

const QueuedMessageRow: React.FC<QueuedMessageRowProps> = ({
  item,
  onEdit,
  onRemove,
  onSendNow,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(item.prompt);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
    }
  }, [isEditing]);

  const handleSave = () => {
    const trimmed = draft.trim();
    if (trimmed) {
      onEdit(item.id, trimmed);
    } else {
      setDraft(item.prompt);
    }
    setIsEditing(false);
  };

  const handleCancel = () => {
    setDraft(item.prompt);
    setIsEditing(false);
  };

  if (isEditing) {
    return (
      <li className="flex items-center gap-1.5 rounded-lg border border-[#5BF0B8]/40 bg-[#141B24] px-2 py-1.5">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSave();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              handleCancel();
            }
          }}
          aria-label="Редактировать текст сообщения в очереди"
          className="flex-1 min-w-0 bg-[#0E141C] text-[#E2E8F0] text-xs rounded-md border border-[#1E293B] px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]/70"
        />
        <button
          type="button"
          onClick={handleSave}
          aria-label="Сохранить изменения"
          title="Сохранить изменения"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#5BF0B8] hover:bg-[#1E293B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]/70 cursor-pointer transition-colors"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleCancel}
          aria-label="Отменить редактирование"
          title="Отменить редактирование"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]/70 cursor-pointer transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-2 rounded-lg border border-[#1E293B]/80 bg-[#141B24]/90 px-2.5 py-1.5 hover:border-[#334155] transition-colors">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <span className="truncate text-xs text-[#E2E8F0]" title={item.prompt}>
          {item.prompt}
        </span>
        {item.attachments.length > 0 && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#9B77F5]/30 bg-[#1B1834] px-1.5 py-0.5 text-[10px] font-medium text-[#C4B5FD]"
            title={`Вложений: ${item.attachments.length}`}
          >
            <Paperclip className="h-2.5 w-2.5" />
            <span>{item.attachments.length}</span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => {
            void onSendNow(item.id);
          }}
          aria-label="Отправить сообщение сейчас вдогонку"
          title="Отправить сейчас вдогонку"
          className="flex h-6 w-6 items-center justify-center rounded-md text-[#5BF0B8] hover:bg-[#123B2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]/70 cursor-pointer transition-colors"
        >
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setDraft(item.prompt);
            setIsEditing(true);
          }}
          aria-label="Редактировать сообщение в очереди"
          title="Редактировать"
          className="flex h-6 w-6 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]/70 cursor-pointer transition-colors"
        >
          <Pencil className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={() => onRemove(item.id)}
          aria-label="Удалить сообщение из очереди"
          title="Удалить из очереди"
          className="flex h-6 w-6 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#3B1822] hover:text-[#F87171] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]/70 cursor-pointer transition-colors"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    </li>
  );
};

export const QueuedMessagesTray: React.FC = () => {
  const [isExpanded, setIsExpanded] = useState(true);

  const queuedMessages = useChatStore((state) => state.queuedMessages);
  const editQueuedMessage = useChatStore((state) => state.editQueuedMessage);
  const removeQueuedMessage = useChatStore((state) => state.removeQueuedMessage);
  const sendQueuedMessageNow = useChatStore((state) => state.sendQueuedMessageNow);

  if (queuedMessages.length === 0) return null;

  return (
    <section
      data-testid="queued-messages-tray"
      aria-label="Очередь сообщений"
      className="mb-2 rounded-xl border border-[#1E293B] bg-[#0E141C] px-2.5 py-2 shadow-lg"
    >
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
        className="flex w-full items-center justify-between gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]/70 cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold text-[#E2E8F0]">Очередь сообщений</span>
          <span
            data-testid="queued-messages-count"
            className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#1B1834] border border-[#9B77F5]/40 px-1.5 text-[10px] font-semibold text-[#C4B5FD]"
          >
            {queuedMessages.length}
          </span>
          <span className="truncate text-[10px] text-[#94A3B8]">
            Отправится после завершения работы агента
          </span>
        </div>
        <span className="shrink-0 text-[#94A3B8]">
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {isExpanded && (
        <ul className="mt-2 flex flex-col gap-1.5 max-h-36 overflow-y-auto">
          {queuedMessages.map((item) => (
            <QueuedMessageRow
              key={item.id}
              item={item}
              onEdit={editQueuedMessage}
              onRemove={removeQueuedMessage}
              onSendNow={sendQueuedMessageNow}
            />
          ))}
        </ul>
      )}
    </section>
  );
};
