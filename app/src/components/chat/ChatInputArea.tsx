import { invoke } from '@tauri-apps/api/core';
import {
  BookOpen,
  Code2,
  FileCode,
  Folder,
  Paperclip,
  Plus,
  Send,
  Sparkles,
  Square,
  Users,
} from 'lucide-react';
import type React from 'react';
import { useRef, useState } from 'react';
import { useChatStore } from '../../stores/chatStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { ContextPillsBar } from './ContextPillsBar';
import { QuotePreviewCard } from './QuotePreviewCard';

export const ChatInputArea: React.FC = () => {
  const [inputText, setInputText] = useState('');
  const [mentions, setMentions] = useState<string[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showMentionsMenu, setShowMentionsMenu] = useState(false);
  const [showAddContextMenu, setShowAddContextMenu] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isLoading = useChatStore((state) => state.isLoading);
  const isPairMode = useChatStore((state) => state.isPairMode);
  const activeQuote = useChatStore((state) => state.activeQuote);
  const attachedContext = useChatStore((state) => state.attachedContext);
  const sendMessage = useChatStore((state) => state.sendMessage);
  const abortPipeline = useChatStore((state) => state.abortPipeline);
  const setIsPairMode = useChatStore((state) => state.setIsPairMode);
  const setQuote = useChatStore((state) => state.setQuote);
  const addContextAttachment = useChatStore((state) => state.addContextAttachment);
  const removeContextAttachment = useChatStore((state) => state.removeContextAttachment);
  const clearContext = useChatStore((state) => state.clearContext);

  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const activeTab = openTabs.find((t) => t.id === activeTabId);

  const handleSend = () => {
    if (!inputText.trim() || isLoading) return;
    sendMessage(inputText, mentions);
    setInputText('');
    setMentions([]);
    setShowMentionsMenu(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      if (showMentionsMenu) {
        setShowMentionsMenu(false);
      }
      e.preventDefault();
      handleSend();
    } else if (e.key === 'Escape') {
      if (showMentionsMenu) {
        setShowMentionsMenu(false);
        e.preventDefault();
      } else if (isLoading) {
        e.preventDefault();
        abortPipeline();
      }
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setInputText(val);

    const cursorPos = e.target.selectionEnd;
    const textBeforeCursor = val.slice(0, cursorPos);
    const atMatch = /@([a-zA-Z0-9_\-./]*)$/.exec(textBeforeCursor);
    setShowMentionsMenu(Boolean(atMatch));
  };

  const attachActiveFile = () => {
    if (activeTab) {
      addContextAttachment({
        id: `file-${Date.now()}`,
        type: 'file',
        path: activeTab.filePath,
        name: activeTab.fileName,
      });
    }
  };

  const handlePickFiles = async () => {
    setShowAddContextMenu(false);
    try {
      const paths = await invoke<string[]>('cmd_dialog_pick_files');
      if (Array.isArray(paths)) {
        for (const p of paths) {
          const name = p.split(/[/\\]/).pop() || p;
          addContextAttachment({
            id: `file-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            type: 'file',
            path: p,
            name,
          });
        }
      }
      textareaRef.current?.focus();
    } catch (err) {
      console.warn('Failed to pick files:', err);
    }
  };

  const handlePickFolder = async () => {
    setShowAddContextMenu(false);
    try {
      const folder = await invoke<string | null>('cmd_dialog_pick_folder');
      if (folder) {
        const name = folder.split(/[/\\]/).pop() || folder;
        addContextAttachment({
          id: `folder-${Date.now()}`,
          type: 'folder',
          path: folder,
          name,
        });
      }
      textareaRef.current?.focus();
    } catch (err) {
      console.warn('Failed to pick folder:', err);
    }
  };

  const removeMention = (filePath: string) => {
    setMentions((prev) => prev.filter((m) => m !== filePath));
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    // 1. JSON payload from FileTreeExplorer
    const jsonStr = e.dataTransfer.getData('application/json');
    if (jsonStr) {
      try {
        const data = JSON.parse(jsonStr);
        if (data?.path) {
          addContextAttachment({
            id: `ctx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            type: data.isDir ? 'folder' : 'file',
            path: data.path,
            name: data.name || data.path.split(/[/\\]/).pop() || 'item',
          });
          return;
        }
      } catch {
        // continue
      }
    }

    // 2. Plain text path
    const plain = e.dataTransfer.getData('text/plain');
    if (plain?.trim()) {
      const trimmed = plain.trim();
      addContextAttachment({
        id: `ctx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        type: 'file',
        path: trimmed,
        name: trimmed.split(/[/\\]/).pop() || trimmed,
      });
      return;
    }

    // 3. Native files from OS
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const file = e.dataTransfer.files[i];
        const path = (file as unknown as { path?: string }).path || file.name;
        addContextAttachment({
          id: `ctx-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 7)}`,
          type: 'file',
          path,
          name: file.name,
        });
      }
    }
  };

  const handleSelectMention = (type: 'active_file' | 'folder' | 'rules' | 'code' | string) => {
    if (type === 'active_file' && activeTab) {
      addContextAttachment({
        id: `file-${Date.now()}`,
        type: 'file',
        path: activeTab.filePath,
        name: activeTab.fileName,
      });
    } else if (type === 'folder' && projectPath) {
      const folderName = projectPath.split(/[/\\]/).pop() || 'root';
      addContextAttachment({
        id: `folder-${Date.now()}`,
        type: 'folder',
        path: projectPath,
        name: folderName,
      });
    } else if (type === 'rules') {
      setInputText((prev) => `${prev.replace(/@\w*$/, '')}@rules `);
    } else if (type === 'code') {
      if (activeTab) {
        addContextAttachment({
          id: `code-${Date.now()}`,
          type: 'code_snippet',
          path: activeTab.filePath,
          name: activeTab.fileName,
          lineRange: { start: 1, end: 50 },
        });
      }
    } else {
      // Specific tab file
      const foundTab = openTabs.find((t) => t.id === type || t.filePath === type);
      if (foundTab) {
        addContextAttachment({
          id: `file-${Date.now()}-${foundTab.id}`,
          type: 'file',
          path: foundTab.filePath,
          name: foundTab.fileName,
        });
      }
    }
    setShowMentionsMenu(false);
    textareaRef.current?.focus();
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={`relative border-t border-[#1E293B] bg-[#141B24] p-3 text-xs select-none transition-colors ${
        isDragOver ? 'bg-[#5BF0B8]/10 border-[#5BF0B8]/60' : ''
      }`}
    >
      {/* Quote Mode (REQ-SUB-006) */}
      <QuotePreviewCard quote={activeQuote} onClear={() => setQuote(null)} />

      {/* Legacy Mention chips if any */}
      {mentions.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {mentions.map((path) => {
            const fileName = path.split(/[/\\]/).pop() || path;
            return (
              <span
                key={path}
                className="flex items-center gap-1 rounded bg-[#0E141C] border border-[#1E293B] px-2 py-0.5 font-mono text-[11px] text-[#5BF0B8]"
              >
                <FileCode className="h-3 w-3" />
                <span>{fileName}</span>
                <button
                  type="button"
                  onClick={() => removeMention(path)}
                  className="ml-1 text-[#94A3B8] hover:text-[#F87171] cursor-pointer"
                  aria-label={`Удалить ${fileName}`}
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Input container */}
      <div className="relative rounded-xl border border-[#1E293B] bg-[#0E141C] focus-within:border-[#5BF0B8]/60 focus-within:ring-1 focus-within:ring-[#5BF0B8]/60 transition-colors">
        {/* Context Pills inside the input box (REQ-SUB-007) */}
        {attachedContext.length > 0 && (
          <div className="px-2.5 pt-2">
            <ContextPillsBar
              attachments={attachedContext}
              onRemove={removeContextAttachment}
              onClearAll={clearContext}
            />
          </div>
        )}
        {/* Mentions autocomplete menu */}
        {showMentionsMenu && (
          <div
            role="menu"
            aria-label="Быстрый контекст"
            className="absolute bottom-full left-0 mb-1 w-64 rounded-xl border border-[#1E293B] bg-[#141B24] p-1.5 shadow-2xl z-50 text-xs flex flex-col gap-1"
          >
            <div className="px-2 py-1 text-[10px] font-semibold text-[#94A3B8] uppercase tracking-wider flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-[#5BF0B8]" />
              <span>Быстрый контекст (@)</span>
            </div>

            {activeTab && (
              <button
                type="button"
                onClick={() => handleSelectMention('active_file')}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
              >
                <FileCode className="h-3.5 w-3.5 text-[#38BDF8]" />
                <span className="truncate">Текущий файл: {activeTab.fileName}</span>
              </button>
            )}

            {projectPath && (
              <button
                type="button"
                onClick={() => handleSelectMention('folder')}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
              >
                <Folder className="h-3.5 w-3.5 text-[#5BF0B8]" />
                <span className="truncate">Вся рабочая папка</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleSelectMention('rules')}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#9B77F5] cursor-pointer transition-colors"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#9B77F5]" />
              <span>Правила проекта (@rules)</span>
            </button>

            {activeTab && (
              <button
                type="button"
                onClick={() => handleSelectMention('code')}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#F6AD55] cursor-pointer transition-colors"
              >
                <Code2 className="h-3.5 w-3.5 text-[#F6AD55]" />
                <span>Фрагмент кода из {activeTab.fileName}</span>
              </button>
            )}
          </div>
        )}

        <textarea
          id="chat-prompt-textarea"
          ref={textareaRef}
          value={inputText}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder="Опишите задачу для автономного конвейера «Кодер + Ревьюер» (или введите @ для контекста)..."
          rows={3}
          className="w-full resize-none bg-transparent p-2.5 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:outline-none"
        />

        {/* Toolbar below input */}
        <div className="flex items-center justify-between border-t border-[#1E293B]/60 px-2.5 py-1.5 text-[11px]">
          <div className="flex items-center gap-2">
            {/* Antigravity-style + (Add Context) button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowAddContextMenu(!showAddContextMenu)}
                aria-label="Добавить контекст"
                title="Добавить файлы, папку или контекст"
                className="flex h-5 w-5 items-center justify-center rounded bg-[#182230] hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#5BF0B8] transition-colors cursor-pointer border border-[#1E293B]"
              >
                <Plus className="h-3 w-3" />
              </button>

              {showAddContextMenu && (
                <div
                  role="menu"
                  aria-label="Add Context Menu"
                  className="absolute bottom-full left-0 mb-1.5 w-56 rounded-xl border border-white/10 bg-[#141B24] p-1.5 shadow-2xl z-50 text-xs flex flex-col gap-1 backdrop-blur-md"
                >
                  <div className="px-2 py-1 text-[10px] font-semibold text-[#94A3B8] uppercase tracking-wider">
                    Add Context
                  </div>

                  <button
                    type="button"
                    onClick={handlePickFiles}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-[#38BDF8]" />
                    <span>📎 Files (с диска...)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePickFolder}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
                  >
                    <Folder className="h-3.5 w-3.5 text-[#5BF0B8]" />
                    <span>📁 Folder (папка с диска...)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowAddContextMenu(false);
                      setShowMentionsMenu(true);
                    }}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#9B77F5] cursor-pointer transition-colors"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#9B77F5]" />
                    <span>@ Mentions (быстрый контекст)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowAddContextMenu(false);
                      handleSelectMention('rules');
                    }}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#9B77F5] cursor-pointer transition-colors"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-[#9B77F5]" />
                    <span>Правила проекта (@rules)</span>
                  </button>
                </div>
              )}
            </div>

            {/* Quick attach current file */}
            {activeTab && (
              <button
                type="button"
                onClick={attachActiveFile}
                title={`Прикрепить текущий файл: ${activeTab.fileName}`}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#5BF0B8] transition-colors cursor-pointer"
              >
                <Paperclip className="h-3 w-3" />
                <span className="truncate max-w-[120px] font-mono text-[10px]">
                  @{activeTab.fileName}
                </span>
              </button>
            )}

            {/* Toggle Pair Mode */}
            <button
              type="button"
              onClick={() => setIsPairMode(!isPairMode)}
              aria-pressed={isPairMode}
              title={
                isPairMode
                  ? 'Включен автономный конвейер «Кодер + Ревьюер» с автотестами'
                  : 'Включен одиночный режим генерации'
              }
              className={`flex items-center gap-1.5 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                isPairMode
                  ? 'bg-[#123B2E] text-[#5BF0B8] border border-[#5BF0B8]/40'
                  : 'bg-[#1E293B] text-[#94A3B8] border border-transparent'
              }`}
            >
              <Users className="h-3 w-3" />
              <span>{isPairMode ? '👥 Парный конвейер' : '👤 Одиночный'}</span>
            </button>
          </div>

          {/* Action button: Send or Abort */}
          {isLoading ? (
            <button
              type="button"
              onClick={abortPipeline}
              aria-label="Остановить генерацию (Esc)"
              className="flex items-center gap-1 rounded bg-[#4A1D24] border border-[#F87171]/40 px-2.5 py-1 text-[11px] font-semibold text-[#F87171] hover:bg-[#5C232C] transition-colors cursor-pointer"
            >
              <Square className="h-3 w-3" />
              <span>Стоп</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!inputText.trim()}
              onClick={handleSend}
              aria-label="Отправить задачу (Enter)"
              className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#5BF0B8] text-[#0E141C] hover:bg-[#6EF3C2] disabled:opacity-30 disabled:hover:bg-[#5BF0B8] transition-all shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] cursor-pointer"
            >
              <Send className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
