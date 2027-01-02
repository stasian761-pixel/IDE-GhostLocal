import { invoke } from '@tauri-apps/api/core';
import {
  ArrowUp,
  BookOpen,
  ChevronDown,
  Code2,
  Cpu,
  FileCode,
  Folder,
  MessageSquare,
  Paperclip,
  Plus,
  Sparkles,
  Square,
  Users,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../stores/appStore';
import { type QuoteReference, useChatStore } from '../../stores/chatStore';
import { type CustomizationItem, useCustomizationsStore } from '../../stores/customizationsStore';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { ChatTopBar } from './ChatTopBar';
import { ContextPillsBar } from './ContextPillsBar';
import {
  InlineQuoteCanvas,
  type InlineQuoteCanvasHandle,
  type InlineQuoteItem,
} from './InlineQuoteCanvas';
import { QueuedMessagesTray } from './QueuedMessagesTray';
import { SlashCommandAutocomplete } from './SlashCommandAutocomplete';

export const ChatInputArea: React.FC = () => {
  const [inputText, setInputText] = useState('');
  const [mentions, setMentions] = useState<string[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showMentionsMenu, setShowMentionsMenu] = useState(false);
  const [showAddContextMenu, setShowAddContextMenu] = useState(false);
  const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [slashQuery, setSlashQuery] = useState('');
  const [selectedSlashIndex, setSelectedSlashIndex] = useState(0);

  const canvasRef = useRef<InlineQuoteCanvasHandle>(null);
  const [canvasQuotes, setCanvasQuotes] = useState<InlineQuoteItem[]>([]);
  const addContextRef = useRef<HTMLDivElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);

  // Chat store state
  const isLoading = useChatStore((state) => state.isLoading);
  const chatMode = useChatStore((state) => state.chatMode);
  const activeQuote = useChatStore((state) => state.activeQuote);
  const activeQuotes = useChatStore((state) => state.activeQuotes);
  const attachedContext = useChatStore((state) => state.attachedContext);
  const sendMessage = useChatStore((state) => state.sendMessage);
  const enqueueMessage = useChatStore((state) => state.enqueueMessage);
  const abortPipeline = useChatStore((state) => state.abortPipeline);
  const setChatMode = useChatStore((state) => state.setChatMode);
  const setQuote = useChatStore((state) => state.setQuote);
  const clearQuotes = useChatStore((state) => state.clearQuotes);
  const addContextAttachment = useChatStore((state) => state.addContextAttachment);
  const removeContextAttachment = useChatStore((state) => state.removeContextAttachment);
  const clearContext = useChatStore((state) => state.clearContext);
  const draftRewindPrompt = useChatStore((state) => state.draftRewindPrompt);
  const clearDraftRewindPrompt = useChatStore((state) => state.clearDraftRewindPrompt);

  // Model registry store state
  const models = useModelRegistryStore((state) => state.models);
  const activeModel = useModelRegistryStore((state) => state.activeModel);
  const isSwapping = useModelRegistryStore((state) => state.isSwapping);
  const fetchModels = useModelRegistryStore((state) => state.fetchModels);
  const switchModel = useModelRegistryStore((state) => state.switchModel);

  // Workspace info
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const projectPath = useWorkspaceStore((state) => state.projectPath);
  const activeTab = openTabs.find((t) => t.id === activeTabId);

  const activeProjectName = useAppStore((state) => state.activeProjectName);
  const projectName =
    activeProjectName ||
    (projectPath ? projectPath.split(/[/\\]/).filter(Boolean).pop() : 'LocalGhost Project') ||
    'LocalGhost Project';

  // Load customizations and models on mount or when project changes
  useEffect(() => {
    useCustomizationsStore.getState().fetchCustomizations(projectPath || undefined);
    fetchModels();
  }, [projectPath, fetchModels]);

  // Restore rewound prompt text into the input canvas when user clicks "Откатить до этого шага"
  useEffect(() => {
    if (draftRewindPrompt) {
      canvasRef.current?.clear();
      canvasRef.current?.insertText(draftRewindPrompt);
      setInputText(draftRewindPrompt);
      clearDraftRewindPrompt();
      setTimeout(() => canvasRef.current?.focus(), 20);
    }
  }, [draftRewindPrompt, clearDraftRewindPrompt]);

  // Unified quotes list (supports both single activeQuote and multi-quotes activeQuotes)
  const quotesToRender = useMemo<QuoteReference[]>(() => {
    if (activeQuotes && activeQuotes.length > 0) return activeQuotes;
    if (activeQuote) return [activeQuote];
    return [];
  }, [activeQuotes, activeQuote]);

  const lastInsertedQuoteKeyRef = useRef<string | null>(null);

  // Insert quote into inline canvas when received from chatStore (Single Transaction, Zero Duplication)
  useEffect(() => {
    if (activeQuote) {
      const quoteKey = `${activeQuote.messageId || ''}:${activeQuote.snippetText.trim()}`;
      if (lastInsertedQuoteKeyRef.current === quoteKey) {
        return;
      }
      lastInsertedQuoteKeyRef.current = quoteKey;

      canvasRef.current?.insertQuote({
        id: activeQuote.messageId || `quote-${Date.now()}`,
        snippetText: activeQuote.snippetText,
        authorRole: activeQuote.authorRole,
      });
      setTimeout(() => {
        canvasRef.current?.focus();
      }, 30);
    }
  }, [activeQuote]);

  // Close popup menus on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (addContextRef.current && !addContextRef.current.contains(target)) {
        setShowAddContextMenu(false);
      }
      if (modelMenuRef.current && !modelMenuRef.current.contains(target)) {
        setShowModelMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const skillsAndRules = useCustomizationsStore((state) => state.registry?.skills_and_rules) || [];
  const customAgents = useCustomizationsStore((state) => state.registry?.custom_agents) || [];

  // `/` autocomplete lists Skills, Commands, and Subagents (Rules are invoked via `@rules:`)
  const slashItems = useMemo<CustomizationItem[]>(() => {
    const skillsOnly = skillsAndRules.filter((item) => item.kind !== 'rule');
    const agentsNormalized = customAgents.map((a) => ({
      ...a,
      command: a.command.startsWith('/') ? a.command : `/${a.name}`,
    }));
    const seen = new Set<string>();
    const merged: CustomizationItem[] = [];
    for (const item of [...skillsOnly, ...agentsNormalized]) {
      const key = item.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
    return merged;
  }, [skillsAndRules, customAgents]);

  const filteredSkills = useMemo(() => {
    if (!slashQuery.trim()) return slashItems.slice(0, 10);
    const q = slashQuery.toLowerCase();
    return slashItems
      .filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.command.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q),
      )
      .slice(0, 10);
  }, [slashItems, slashQuery]);

  const handleSelectSlash = (item: CustomizationItem) => {
    const normalizedCmd = item.command.startsWith('/') ? item.command : `/${item.name}`;
    const label = normalizedCmd.replace(/^\//, '');
    if (item.kind === 'rule') {
      canvasRef.current?.replaceTriggerWithText('/', `@rules:${label} `);
    } else {
      canvasRef.current?.replaceTriggerWithChip('/', {
        command: normalizedCmd,
        label,
        kind: item.kind === 'agent' ? 'agent' : 'skill',
      });
    }
    setShowSlashMenu(false);
    setSlashQuery('');
    setTimeout(() => {
      canvasRef.current?.focus();
    }, 10);
  };

  const handleCanvasKeyDownIntercept = (e: React.KeyboardEvent<HTMLDivElement>): boolean => {
    if (!showSlashMenu) return false;
    if (e.key === 'Escape') {
      e.preventDefault();
      setShowSlashMenu(false);
      return true;
    }
    if (filteredSkills.length === 0) return false;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedSlashIndex((prev) => (prev + 1) % filteredSkills.length);
      return true;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedSlashIndex((prev) => (prev - 1 + filteredSkills.length) % filteredSkills.length);
      return true;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const target = filteredSkills[selectedSlashIndex] ?? filteredSkills[0];
      if (target) {
        handleSelectSlash(target);
      }
      return true;
    }
    return false;
  };

  const handleModelSelect = (modelId: string) => {
    setShowModelMenu(false);
    if (isLoading) {
      void Promise.resolve(abortPipeline()).finally(() => {
        switchModel(modelId);
      });
    } else {
      switchModel(modelId);
    }
  };

  const buildFullPrompt = (): string => {
    const trimmed = inputText.trim();
    if (quotesToRender.length === 0) return trimmed;

    const seen = new Set<string>();
    const uniqueSnippets = quotesToRender
      .map((q) => q.snippetText.trim())
      .filter((s) => {
        if (!s || seen.has(s)) return false;
        seen.add(s);
        return true;
      });
    const quoteSnippets = uniqueSnippets.map((s) => `> [Цитата: ${s}]`).join(' ');

    if (!trimmed) return quoteSnippets;
    if (trimmed.includes('> [Цитата:')) return trimmed;
    return `${quoteSnippets} ${trimmed}`.trim();
  };

  const canSend = Boolean(
    inputText.trim() ||
      attachedContext.length > 0 ||
      canvasQuotes.length > 0 ||
      quotesToRender.length > 0,
  );

  const handleSend = (serialized?: string) => {
    const canvasPrompt =
      (typeof serialized === 'string' && serialized.trim() ? serialized.trim() : '') ||
      (canvasRef.current?.getSerializedPrompt() || '').trim();
    const textToSend = canvasPrompt || buildFullPrompt();
    if (
      !canSend &&
      !textToSend &&
      attachedContext.length === 0 &&
      canvasQuotes.length === 0 &&
      quotesToRender.length === 0
    )
      return;

    if (isLoading) {
      enqueueMessage(textToSend, mentions);
    } else {
      sendMessage(textToSend, mentions);
    }
    lastInsertedQuoteKeyRef.current = null;
    canvasRef.current?.clear();
    setInputText('');
    setQuote(null);
    clearQuotes();
    setCanvasQuotes([]);
    setMentions([]);
    setShowMentionsMenu(false);
    setShowSlashMenu(false);
  };

  const handlePasteImages = async (files: File[]) => {
    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      const mimeType = file.type || 'image/png';
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (!dataUrl) continue;

      const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
      const existingImages = useChatStore
        .getState()
        .attachedContext.filter((a) => a.type === 'image').length;
      const fileName =
        file.name && file.name !== 'image.png'
          ? file.name
          : `screenshot-${existingImages + 1}.${ext}`;

      let savedPath = dataUrl;
      try {
        savedPath = await invoke<string>('cmd_save_pasted_image', {
          base64Data: dataUrl,
          mimeType,
        });
      } catch {
        // Fallback in non-Tauri test environments
      }

      addContextAttachment({
        id: `img-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`,
        type: 'image',
        path: savedPath,
        name: fileName,
        previewDataUrl: dataUrl,
      });
    }
  };

  const handlePickFiles = async () => {
    setShowAddContextMenu(false);
    try {
      const selected = await invoke<string[] | string | null>('cmd_dialog_pick_files');
      if (selected) {
        const filePaths = Array.isArray(selected) ? selected : [selected];
        for (const f of filePaths) {
          const name = f.split(/[/\\]/).pop() || f;
          addContextAttachment({
            id: `file-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            type: 'file',
            path: f,
            name,
          });
        }
      }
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
    } catch (err) {
      console.warn('Failed to pick folder:', err);
    }
  };

  const handleSelectMention = (type: 'active_file' | 'folder' | 'rules' | 'code' | string) => {
    if (type === 'rules') {
      canvasRef.current?.replaceTriggerWithText('@', '@rules:');
    } else if (type === 'active_file' && activeTab) {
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
    canvasRef.current?.focus();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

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
      {/* 1. Functional Project Switcher & Git Manager TopBar */}
      <ChatTopBar projectPath={projectPath} projectName={projectName} />

      {/* Queued Messages Tray */}
      <QueuedMessagesTray />

      {/* 2. Unified Monolithic Agentic Window (Screenshot 4 Reference - Zero Inner Borders) */}
      <div className="agentic-input-capsule relative rounded-2xl border border-[#1E293B] bg-[#0E141C] p-3 shadow-xl focus-within:border-[#5BF0B8]/60 focus-within:ring-1 focus-within:ring-[#5BF0B8]/30 transition-all flex flex-col gap-2.5 overflow-visible min-w-0">
        {/* Mentions autocomplete menu */}
        {showMentionsMenu && (
          <div
            role="menu"
            aria-label="Быстрый контекст"
            className="absolute bottom-full left-0 mb-1.5 w-60 max-w-[240px] rounded-xl border border-[#1E293B] bg-[#141B24] p-1.5 shadow-2xl z-50 text-xs flex flex-col gap-1 backdrop-blur-md"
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
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleSelectMention('rules')}
              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#9B77F5] cursor-pointer transition-colors"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#9B77F5]" />
              <span>Правила проекта (@rules:)</span>
            </button>

            {activeTab && (
              <button
                type="button"
                onClick={() => handleSelectMention('code')}
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#F6AD55] cursor-pointer transition-colors"
              >
                <Code2 className="h-3.5 w-3.5 text-[#F6AD55]" />
                <span>Фрагмент кода из {activeTab.fileName}</span>
              </button>
            )}
          </div>
        )}

        {/* Slash Command Autocomplete Popover */}
        {showSlashMenu && (
          <SlashCommandAutocomplete
            items={filteredSkills}
            query={slashQuery}
            selectedIndex={selectedSlashIndex}
            onSelect={handleSelectSlash}
            onClose={() => setShowSlashMenu(false)}
          />
        )}

        {/* 3. Top Context Shelf: Files & Context Tray */}
        {(attachedContext.length > 0 || canvasQuotes.length > 0 || quotesToRender.length > 0) && (
          <div
            data-testid="context-attachments-tray"
            className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-[#1E293B]/60"
          >
            {attachedContext.length > 0 && (
              <ContextPillsBar
                attachments={attachedContext}
                onRemove={removeContextAttachment}
                onClearAll={clearContext}
              />
            )}
          </div>
        )}

        {/* 4. Center Unified Text Canvas with Inline Quotes & Tooltip (Screenshot 4 Reference) */}
        <div
          data-testid="prompt-canvas"
          role="presentation"
          className="w-full flex-1 min-h-[44px] flex items-center cursor-text"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              canvasRef.current?.focus();
            }
          }}
          onKeyDown={(e) => {
            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
              canvasRef.current?.focus();
            }
          }}
        >
          <InlineQuoteCanvas
            id="chat-prompt-textarea"
            ref={canvasRef}
            placeholder={
              canvasQuotes.length > 0 || quotesToRender.length > 0
                ? 'Задайте вопрос к цитате или опишите задачу...'
                : chatMode === 'chat'
                  ? 'Поговорите с локальной AI-моделью (введите @ для контекста)...'
                  : chatMode === 'pipeline'
                    ? 'Опишите задачу для автономного конвейера «Кодер + Ревьюер» (введите @ для контекста, / для команд)...'
                    : 'Спросите что угодно или опишите задачу для кода (введите @ для контекста, / для команд)...'
            }
            ariaLabel="Текст запроса"
            onSend={(prompt) => handleSend(prompt)}
            onPasteImages={(files) => {
              void handlePasteImages(files);
            }}
            onChange={(text) => {
              setInputText(text);
              const lastWord = text.split(/\s+/).pop() || '';
              if (lastWord.startsWith('/')) {
                setSlashQuery(lastWord.slice(1));
                setShowSlashMenu(true);
                setSelectedSlashIndex(0);
              } else {
                setShowSlashMenu(false);
              }
              if (lastWord.startsWith('@')) {
                setShowMentionsMenu(true);
              } else if (!text.includes('@')) {
                setShowMentionsMenu(false);
              }
            }}
            onQuotesChange={setCanvasQuotes}
            onSlashTrigger={(q) => {
              setSlashQuery(q);
              setShowSlashMenu(true);
              setSelectedSlashIndex(0);
            }}
            onMentionTrigger={() => {
              setShowMentionsMenu(true);
            }}
            onCloseMenu={() => {
              setShowSlashMenu(false);
              setShowMentionsMenu(false);
            }}
            onKeyDownIntercept={handleCanvasKeyDownIntercept}
          />
        </div>

        {/* 5. Bottom Action Toolbar — always single compact row; model selector truncates/expands dynamically */}
        <div className="flex flex-nowrap items-center justify-between gap-1.5 pt-1 border-t border-[#1E293B]/40 text-[11px] min-w-0">
          {/* Left Controls: Add Context + Model Selector */}
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {/* [+] Add Context Dropdown */}
            <div className="relative shrink-0" ref={addContextRef}>
              <button
                type="button"
                onClick={() => setShowAddContextMenu((prev) => !prev)}
                aria-label="Добавить контекст"
                title="Прикрепить файл, папку или правила"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#1E293B] bg-[#141B24] text-[#94A3B8] hover:border-[#5BF0B8]/40 hover:text-[#5BF0B8] transition-colors cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              {showAddContextMenu && (
                <div
                  role="menu"
                  aria-label="Меню добавления контекста"
                  className="absolute bottom-full left-0 mb-1.5 w-48 max-w-[200px] rounded-xl border border-[#1E293B] bg-[#141B24] p-1.5 shadow-2xl z-50 text-xs flex flex-col gap-1 backdrop-blur-md"
                >
                  <div className="px-2 py-1 text-[10px] font-semibold text-[#94A3B8] uppercase tracking-wider">
                    Добавить контекст
                  </div>
                  <button
                    type="button"
                    onClick={handlePickFiles}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-[#38BDF8]" />
                    <span>Файлы с диска...</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePickFolder}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
                  >
                    <Folder className="h-3.5 w-3.5 text-[#5BF0B8]" />
                    <span>Папку с диска...</span>
                  </button>
                  {activeTab && (
                    <button
                      type="button"
                      onClick={() => handleSelectMention('active_file')}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors"
                    >
                      <FileCode className="h-3.5 w-3.5 text-[#9B77F5]" />
                      <span className="truncate">Текущий: {activeTab.fileName}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Quick Model Selector Pill — smoothly truncates in compact width & expands with sidebar */}
            <div className="relative flex-1 min-w-0 max-w-full" ref={modelMenuRef}>
              <button
                type="button"
                onClick={() => setShowModelMenu((prev) => !prev)}
                disabled={isSwapping}
                aria-label="Выбрать модель агента"
                title={`Активная модель: ${activeModel?.modelName || 'Не выбрана'}`}
                className="flex h-7 max-w-full items-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#141B24] px-2 text-[11px] text-[#CBD5E1] hover:border-[#5BF0B8]/40 hover:text-white transition-colors cursor-pointer min-w-0"
              >
                <Cpu className="h-3 w-3 text-[#5BF0B8] shrink-0" />
                <span className="truncate">{activeModel?.modelName || 'Выбор модели...'}</span>
                <ChevronDown className="h-3 w-3 text-[#64748B] shrink-0" />
              </button>

              {showModelMenu && (
                <div
                  role="menu"
                  aria-label="Список моделей"
                  className="absolute bottom-full left-0 mb-1.5 w-56 max-w-[220px] max-h-60 overflow-y-auto rounded-xl border border-[#1E293B] bg-[#141B24] p-1.5 shadow-2xl z-50 text-xs flex flex-col gap-1 backdrop-blur-md"
                >
                  <div className="px-2 py-1 text-[10px] font-semibold text-[#94A3B8] uppercase tracking-wider border-b border-[#1E293B] pb-1 mb-0.5">
                    Локальные модели
                  </div>
                  {models.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleModelSelect(m.id)}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                        m.id === activeModel?.id
                          ? 'bg-[#1E293B] text-[#5BF0B8] font-medium'
                          : 'text-[#E2E8F0] hover:bg-[#1E293B]/60 hover:text-white'
                      }`}
                    >
                      <span className="truncate">{m.modelName}</span>
                      <span className="text-[10px] text-[#64748B] font-mono shrink-0 ml-2">
                        {m.quantization || 'GGUF'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Controls: Mode Toggle + Submit/Abort button */}
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {/* 3-Mode Switcher Badge: Turbo / Чат / Код + Ревью */}
            <button
              type="button"
              onClick={() => {
                const nextMode =
                  chatMode === 'auto' ? 'chat' : chatMode === 'chat' ? 'pipeline' : 'auto';
                setChatMode(nextMode);
              }}
              aria-label={
                chatMode === 'auto'
                  ? 'Режим: Turbo (Авто — сам создаёт и редактирует файлы)'
                  : chatMode === 'chat'
                    ? 'Режим: Чат (Только диалог с локальной моделью)'
                    : 'Режим: Парный конвейер (Кодер + Ревьюер)'
              }
              title={
                chatMode === 'auto'
                  ? 'Режим Turbo: общается и сам создаёт/редактирует файлы в проекте (нажмите для смены)'
                  : chatMode === 'chat'
                    ? 'Режим чата: только живой диалог без изменения файлов на диске (нажмите для смены)'
                    : 'Режим: Парный конвейер «Кодер + Ревьюер» с Diff и тестами (нажмите для смены)'
              }
              className={`flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-all cursor-pointer shrink-0 ${
                chatMode === 'pipeline'
                  ? 'bg-[#123B2E] text-[#5BF0B8] border border-[#5BF0B8]/40 hover:bg-[#184E3D]'
                  : chatMode === 'auto'
                    ? 'bg-[#1B1834] text-[#C4B5FD] border border-[#9B77F5]/40 hover:bg-[#242048]'
                    : 'bg-[#1E293B] text-[#94A3B8] border border-transparent hover:text-white'
              }`}
            >
              {chatMode === 'auto' ? (
                <Zap className="h-3 w-3 shrink-0" />
              ) : chatMode === 'chat' ? (
                <MessageSquare className="h-3 w-3 shrink-0" />
              ) : (
                <Users className="h-3 w-3 shrink-0" />
              )}
              <span className="truncate max-w-[120px]">
                {chatMode === 'auto' ? 'Turbo' : chatMode === 'chat' ? 'Чат' : 'Код + Ревью'}
              </span>
            </button>

            {/* Send or Abort Button */}
            {isLoading ? (
              <>
                {canSend && (
                  <button
                    type="button"
                    onClick={() => handleSend()}
                    aria-label="Добавить сообщение в очередь"
                    title="Добавить в очередь (Enter)"
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#9B77F5] text-[#0E141C] hover:bg-[#8B63F0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]/70 transition-colors cursor-pointer shadow-md font-bold shrink-0"
                  >
                    <ArrowUp className="h-4 w-4 stroke-[2.5]" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={abortPipeline}
                  aria-label="Остановить генерацию"
                  title="Остановить конвейер"
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EF4444] text-[#F8FAFC] hover:bg-[#DC2626] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5BF0B8]/70 transition-colors cursor-pointer shadow-md shrink-0"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleSend()}
                disabled={isLoading}
                aria-label="Отправить задачу агенту"
                title="Отправить задачу (Enter)"
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#5BF0B8] text-[#0E141C] hover:bg-[#4AE3A8] transition-colors cursor-pointer shadow-md disabled:opacity-40 disabled:cursor-not-allowed font-bold shrink-0"
              >
                <ArrowUp className="h-4 w-4 stroke-[2.5]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
