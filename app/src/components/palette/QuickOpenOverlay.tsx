import { Code2, Command, File, FileCode, Hash, Search, Sliders, Zap } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { useQuickOpenStore } from '../../stores/quickOpenStore';

interface QuickOpenOverlayProps {
  projectId: string;
  activeFilePath?: string;
  activeFileContent?: string;
  onOpenFile?: (path: string) => void;
  onJumpToLine?: (line: number, column?: number) => void;
  onExecuteCommand?: (commandId: string) => void;
}

export const QuickOpenOverlay: React.FC<QuickOpenOverlayProps> = ({
  projectId,
  activeFilePath = '',
  activeFileContent = '',
  onOpenFile,
  onJumpToLine,
  onExecuteCommand,
}) => {
  const {
    isOpen,
    query,
    mode,
    selectedIndex,
    fileResults,
    commandResults,
    symbolResults,
    checkpointResults,
    ragResults,
    isLoading,
    close,
    setQuery,
    setSelectedIndex,
    recordFileOpened,
  } = useQuickOpenStore();

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const openContextRef = useRef({
    projectId,
    query,
    activeFileContent,
    activeFilePath,
    setQuery,
  });
  openContextRef.current = {
    projectId,
    query,
    activeFileContent,
    activeFilePath,
    setQuery,
  };

  // Focus and select input once when modal opens (do not re-run on query changes)
  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 30);
      const ctx = openContextRef.current;
      ctx.setQuery(ctx.projectId, ctx.query, ctx.activeFileContent, ctx.activeFilePath);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // Handle active items list count
  let currentItemsCount = 0;
  if (mode === 'files') currentItemsCount = (fileResults ?? []).length;
  else if (mode === 'commands' || mode === 'slash')
    currentItemsCount = (commandResults ?? []).length;
  else if (mode === 'symbols') currentItemsCount = (symbolResults ?? []).length;
  else if (mode === 'checkpoints') currentItemsCount = (checkpointResults ?? []).length;
  else if (mode === 'rag') currentItemsCount = (ragResults ?? []).length;

  const handleSelectAndExecute = (index: number) => {
    if (mode === 'files') {
      const match = fileResults[index];
      if (match) {
        recordFileOpened(match.relative_path);
        let openPath = match.relative_path;
        const isAbsolute = openPath.startsWith('/') || /^[a-zA-Z]:[/\\]/.test(openPath);
        if (!isAbsolute && projectId && (projectId.includes('/') || projectId.includes('\\'))) {
          const cleanProject = projectId.replace(/[/\\]+$/, '');
          const cleanRelative = openPath.replace(/^[/\\]+/, '');
          const sep = cleanProject.includes('\\') ? '\\' : '/';
          openPath = `${cleanProject}${sep}${cleanRelative}`;
        }
        onOpenFile?.(openPath);
        close();
      }
    } else if (mode === 'commands' || mode === 'slash') {
      const cmd = commandResults[index];
      if (cmd) {
        onExecuteCommand?.(cmd.id);
        close();
      }
    } else if (mode === 'symbols') {
      const sym = symbolResults[index];
      if (sym) {
        onJumpToLine?.(sym.line_number, 1);
        close();
      }
    } else if (mode === 'checkpoints') {
      const chk = checkpointResults[index];
      if (chk) {
        onExecuteCommand?.(`checkpoint.view:${chk.id}`);
        close();
      }
    } else if (mode === 'rag') {
      const chunk = ragResults[index];
      if (chunk) {
        onOpenFile?.(chunk.relative_path);
        onJumpToLine?.(chunk.start_line, 1);
        close();
      }
    } else if (mode === 'line') {
      const clean = query.trimStart().replace(':', '').trim();
      const parts = clean.split(':');
      const line = Number.parseInt(parts[0], 10);
      const col = parts[1] ? Number.parseInt(parts[1], 10) : 1;
      if (!Number.isNaN(line) && line > 0) {
        onJumpToLine?.(line, col);
        close();
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentItemsCount > 0) {
        setSelectedIndex((selectedIndex + 1) % currentItemsCount);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentItemsCount > 0) {
        setSelectedIndex((selectedIndex - 1 + currentItemsCount) % currentItemsCount);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleSelectAndExecute(selectedIndex);
    }
  };

  if (!isOpen) return null;

  return (
    <dialog
      open
      aria-modal="true"
      aria-label="Быстрый поиск файлов и командная палитра"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-xs pt-16 w-full h-full border-none m-0"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={handleKeyDown}
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#1E293B] bg-[#141B24] text-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden animate-in fade-in-0 zoom-in-95 duration-100">
        {/* Input Bar */}
        <div className="flex items-center border-b border-[#1E293B] px-3.5 py-2.5 bg-[#0E141C]">
          <div className="mr-2.5 text-[#64748B]">
            {mode === 'files' && <Search className="h-4 w-4 text-[#5BF0B8]" />}
            {mode === 'commands' && <Command className="h-4 w-4 text-[#5BF0B8]" />}
            {mode === 'slash' && <Zap className="h-4 w-4 text-[#9B77F5]" />}
            {mode === 'symbols' && <Code2 className="h-4 w-4 text-[#38BDF8]" />}
            {mode === 'checkpoints' && <Hash className="h-4 w-4 text-[#F59E0B]" />}
            {mode === 'rag' && <Sliders className="h-4 w-4 text-[#5BF0B8]" />}
            {mode === 'line' && <span className="font-mono text-sm text-[#5BF0B8]">:</span>}
          </div>

          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(projectId, e.target.value, activeFileContent, activeFilePath)}
            placeholder={
              mode === 'commands'
                ? 'Выполнить команду IDE...'
                : mode === 'slash'
                  ? 'Вызов слэш-команды (/coder, /reviewer, /orchestrator)...'
                  : mode === 'symbols'
                    ? 'Переход к символу AST в текущем файле...'
                    : mode === 'checkpoints'
                      ? 'Поиск по чекпоинтам машины времени...'
                      : mode === 'rag'
                        ? 'Семантический поиск по кодовой базе...'
                        : mode === 'line'
                          ? 'Перейти к строке (например :42 или :42:10)...'
                          : 'Поиск файла по имени (префиксы: > команды, @ символы, : строка, ? RAG)...'
            }
            className="flex-1 bg-transparent text-sm text-[#E2E8F0] placeholder-[#64748B] focus:outline-none"
          />

          <div className="flex items-center gap-1 text-[11px] text-[#64748B]">
            {isLoading ? (
              <span className="text-[#5BF0B8] animate-pulse">поиск...</span>
            ) : (
              <kbd className="rounded border border-[#334155] bg-[#1E293B] px-1.5 py-0.5 text-[10px] text-[#94A3B8]">
                Esc
              </kbd>
            )}
          </div>
        </div>

        {/* Results Container */}
        <div ref={listRef} className="max-h-80 overflow-y-auto p-1.5 space-y-0.5">
          {mode === 'files' &&
            ((fileResults ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                {query ? 'Файлы не найдены' : 'Начните ввод или выберите недавний файл'}
              </div>
            ) : (
              (fileResults ?? []).map((item, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={item.relative_path}
                    type="button"
                    onClick={() => handleSelectAndExecute(idx)}
                    onDoubleClick={() => handleSelectAndExecute(idx)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    aria-selected={isSelected}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#1E293B] text-[#E2E8F0]'
                        : 'text-[#94A3B8] hover:bg-[#1E293B]/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <File className="h-4 w-4 shrink-0 text-[#5BF0B8]" />
                      <span className="font-medium text-[#E2E8F0]">{item.file_name}</span>
                      <span className="font-mono text-[11px] text-[#64748B] truncate">
                        {item.relative_path}
                      </span>
                    </div>
                    {item.is_mru && (
                      <span className="rounded bg-[#0E141C] px-1.5 py-0.5 text-[10px] text-[#5BF0B8]">
                        Недавний
                      </span>
                    )}
                  </button>
                );
              })
            ))}

          {(mode === 'commands' || mode === 'slash') &&
            ((commandResults ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">Команды не найдены</div>
            ) : (
              (commandResults ?? []).map((cmd, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => handleSelectAndExecute(idx)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    aria-selected={isSelected}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#1E293B] text-[#E2E8F0]'
                        : 'text-[#94A3B8] hover:bg-[#1E293B]/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Zap className="h-4 w-4 shrink-0 text-[#9B77F5]" />
                      <span className="font-medium text-[#E2E8F0]">{cmd.title}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {cmd.shortcut && (
                        <kbd className="rounded border border-[#334155] bg-[#0E141C] px-1.5 py-0.5 font-mono text-[10px] text-[#94A3B8]">
                          {cmd.shortcut}
                        </kbd>
                      )}
                      <span className="rounded bg-[#0E141C] px-1.5 py-0.5 text-[10px] text-[#64748B]">
                        {cmd.category}
                      </span>
                    </div>
                  </button>
                );
              })
            ))}

          {mode === 'symbols' &&
            ((symbolResults ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">Символы AST не найдены</div>
            ) : (
              (symbolResults ?? []).map((sym, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={`${sym.name}-${sym.line_number}`}
                    type="button"
                    onClick={() => handleSelectAndExecute(idx)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    aria-selected={isSelected}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#1E293B] text-[#E2E8F0]'
                        : 'text-[#94A3B8] hover:bg-[#1E293B]/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Code2 className="h-4 w-4 shrink-0 text-[#38BDF8]" />
                      <span className="font-medium text-[#E2E8F0]">{sym.name}</span>
                      {sym.detail && (
                        <span className="font-mono text-[11px] text-[#64748B] truncate">
                          {sym.detail}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-[#5BF0B8]">
                      строка {sym.line_number}
                    </span>
                  </button>
                );
              })
            ))}

          {mode === 'checkpoints' &&
            ((checkpointResults ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">Чекпоинты не найдены</div>
            ) : (
              (checkpointResults ?? []).map((chk, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={chk.id}
                    type="button"
                    onClick={() => handleSelectAndExecute(idx)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    aria-selected={isSelected}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#1E293B] text-[#E2E8F0]'
                        : 'text-[#94A3B8] hover:bg-[#1E293B]/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Hash className="h-4 w-4 shrink-0 text-[#F59E0B]" />
                      <span className="font-mono text-[11px] text-[#F59E0B]">{chk.id}</span>
                      <span className="font-medium text-[#E2E8F0]">{chk.title}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-[#64748B]">{chk.file_count} файлов</span>
                      {chk.is_pinned && (
                        <span className="rounded bg-[#F59E0B]/15 px-1 py-0.5 text-[10px] text-[#F59E0B]">
                          📌
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            ))}

          {mode === 'rag' &&
            ((ragResults ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                Введите семантический поисковый запрос...
              </div>
            ) : (
              (ragResults ?? []).map((chunk, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={chunk.chunk_id}
                    type="button"
                    onClick={() => handleSelectAndExecute(idx)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    aria-selected={isSelected}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#1E293B] text-[#E2E8F0]'
                        : 'text-[#94A3B8] hover:bg-[#1E293B]/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <FileCode className="h-4 w-4 shrink-0 text-[#5BF0B8]" />
                      <span className="font-mono text-[11px] text-[#5BF0B8]">
                        {chunk.relative_path}:{chunk.start_line}
                      </span>
                      {chunk.identifier_name && (
                        <span className="text-[#E2E8F0] font-medium truncate">
                          {chunk.identifier_name}
                        </span>
                      )}
                    </div>
                    <span className="rounded bg-[#5BF0B8]/15 px-1.5 py-0.5 font-bold text-[10px] text-[#5BF0B8]">
                      {Math.round(chunk.cosine_similarity * 100)}%
                    </span>
                  </button>
                );
              })
            ))}

          {mode === 'line' && (
            <div className="p-4 text-xs text-[#94A3B8]">
              Нажмите <kbd className="rounded bg-[#0E141C] px-1.5 py-0.5 text-[#E2E8F0]">Enter</kbd>{' '}
              для перехода к строке{' '}
              <span className="font-mono font-bold text-[#5BF0B8]">
                {query.trimStart().replace(':', '') || '1'}
              </span>
            </div>
          )}
        </div>

        {/* Footer shortcuts helper */}
        <div className="flex items-center justify-between border-t border-[#1E293B] bg-[#0E141C] px-3.5 py-1.5 text-[11px] text-[#64748B]">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded bg-[#1E293B] px-1 text-[10px] text-[#94A3B8]">↑↓</kbd> выбор
            </span>
            <span>
              <kbd className="rounded bg-[#1E293B] px-1 text-[10px] text-[#94A3B8]">↵</kbd> открыть
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[10px]">
            <span>&gt; команды</span>
            <span>/ слэш</span>
            <span>@ символы</span>
            <span>: строка</span>
            <span># снимки</span>
            <span>? RAG</span>
          </div>
        </div>
      </div>
    </dialog>
  );
};
