import { DiffEditor, type DiffOnMount } from '@monaco-editor/react';
import { CheckSquare, ChevronDown, ChevronUp, Layers, Square } from 'lucide-react';
import type * as monaco from 'monaco-editor';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { MONACO_THEME_MAP, applyMonacoTheme } from '../../features/settings/monacoThemePresets';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  MONACO_UNICODE_HIGHLIGHT_OPTIONS,
  ensureLocalghostTheme,
  getLanguageFromPath,
} from '../workspace/monacoConfig';
import { DiffHeaderToolbar } from './DiffHeaderToolbar';

export const SplitDiffContainer: React.FC = () => {
  const isOpen = useDiffViewerStore((state) => state.isOpen);
  const files = useDiffViewerStore((state) => state.files);
  const activeFileIndex = useDiffViewerStore((state) => state.activeFileIndex);
  const renderSideBySide = useDiffViewerStore((state) => state.renderSideBySide);
  const sessionVersion = useDiffViewerStore((state) => state.sessionVersion);
  const error = useDiffViewerStore((state) => state.error);

  const toggleHunk = useDiffViewerStore((state) => state.toggleHunk);
  const acceptAllHunksForActiveFile = useDiffViewerStore(
    (state) => state.acceptAllHunksForActiveFile,
  );
  const rejectAllHunksForActiveFile = useDiffViewerStore(
    (state) => state.rejectAllHunksForActiveFile,
  );
  const applyCurrentFile = useDiffViewerStore((state) => state.applyCurrentFile);
  const closeDiff = useDiffViewerStore((state) => state.closeDiff);

  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const [showHunkBar, setShowHunkBar] = useState(true);
  const themeId = useSettingsStore(
    (state) => state.effectiveSettings?.appearance?.themeId ?? 'dark-default',
  );
  const customColors = useSettingsStore(
    (state) => state.effectiveSettings?.appearance?.customColors ?? null,
  );
  const monacoThemeName = MONACO_THEME_MAP[themeId] ?? 'localghost-dark';

  const currentFile = files[activeFileIndex];

  // Window-level hotkeys: Ctrl+Enter (Apply), Esc (Cancel/Close)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDiff();
      } else if (e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        applyCurrentFile();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeDiff, applyCurrentFile]);

  // Debounced ResizeObserver (Регламент 11)
  useEffect(() => {
    if (!containerRef.current || typeof ResizeObserver === 'undefined') return;

    let animFrameId: number | null = null;
    const observer = new ResizeObserver(() => {
      if (animFrameId) cancelAnimationFrame(animFrameId);
      animFrameId = requestAnimationFrame(() => {
        editorRef.current?.layout();
      });
    });

    observer.observe(containerRef.current);
    return () => {
      if (animFrameId) cancelAnimationFrame(animFrameId);
      observer.disconnect();
    };
  }, []);

  // Clean disposal on unmount (Регламент 11)
  useEffect(() => {
    return () => {
      if (editorRef.current) {
        editorRef.current.dispose();
        editorRef.current = null;
      }
    };
  }, []);

  if (!isOpen || !currentFile) return null;

  const language = getLanguageFromPath(currentFile.filePath);
  const hunks = currentFile.calculation?.hunks ?? [];

  const handleDiffMount: DiffOnMount = (editor, monacoInstance) => {
    if (editorRef.current && editorRef.current !== editor) {
      try {
        editorRef.current.dispose();
      } catch {
        // Editor may already be disposed by @monaco-editor/react unmount
      }
    }
    editorRef.current = editor;
    ensureLocalghostTheme(monacoInstance);
    editor.layout();
    requestAnimationFrame(() => {
      editor.layout();
    });

    // Bind Ctrl+Enter inside Monaco
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.Enter, () => {
      applyCurrentFile();
    });

    // Bind Esc inside Monaco
    editor.addCommand(monacoInstance.KeyCode.Escape, () => {
      closeDiff();
    });
  };

  return (
    <section
      ref={containerRef}
      aria-label="Двухпанельный инспектор различий (Split Diff)"
      className="flex h-full w-full flex-col bg-[#0E141C] text-[#E2E8F0] overflow-hidden relative"
    >
      {/* Top Header Controls */}
      <DiffHeaderToolbar />

      {/* Error banner if patch fails */}
      {error && (
        <div className="flex items-center justify-between bg-[#4A1D24] px-3 py-1.5 text-xs text-[#F87171] border-b border-[#F87171]/30">
          <span>Ошибка применения диффа: {error}</span>
          <button
            type="button"
            onClick={() => useDiffViewerStore.setState({ error: null })}
            className="hover:underline font-medium"
          >
            Закрыть
          </button>
        </div>
      )}

      {/* Monaco DiffEditor */}
      <div className="flex-1 overflow-hidden relative">
        <DiffEditor
          key={`${currentFile.filePath}-${renderSideBySide}-${sessionVersion}`}
          height="100%"
          width="100%"
          theme={monacoThemeName}
          language={language}
          original={currentFile.originalContent}
          modified={currentFile.modifiedContent}
          keepCurrentOriginalModel={false}
          keepCurrentModifiedModel={false}
          onMount={handleDiffMount}
          beforeMount={(monacoInstance) => {
            ensureLocalghostTheme(monacoInstance);
            applyMonacoTheme(themeId, customColors, monacoInstance);
          }}
          options={{
            readOnly: false,
            originalEditable: false,
            renderSideBySide,
            enableSplitViewResizing: true,
            renderIndicators: true,
            smoothScrolling: true,
            fontSize: 13,
            fontFamily: 'JetBrains Mono, Menlo, Monaco, Consolas, monospace',
            fontLigatures: true,
            minimap: { enabled: true, maxColumn: 80 },
            automaticLayout: true,
            scrollBeyondLastLine: false,
            cursorBlinking: 'smooth',
            lineNumbers: 'on',
            unicodeHighlight: MONACO_UNICODE_HIGHLIGHT_OPTIONS,
          }}
        />
      </div>

      {/* Selective Cherry-Pick Hunk Inspector Bar */}
      {hunks.length > 0 && (
        <div className="border-t border-[#1E293B] bg-[#141B24] text-xs">
          <div className="flex h-8 items-center justify-between px-3">
            <div className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 text-[#5BF0B8]" />
              <span className="font-medium text-[#E2E8F0]">
                Выборочные чанки ({currentFile.acceptedHunkIds.length}/{hunks.length})
              </span>
              <div className="flex items-center gap-2 ml-3">
                <button
                  type="button"
                  onClick={acceptAllHunksForActiveFile}
                  className="text-[11px] text-[#5BF0B8] hover:underline"
                >
                  Выбрать все
                </button>
                <span className="text-[#64748B]">•</span>
                <button
                  type="button"
                  onClick={rejectAllHunksForActiveFile}
                  className="text-[11px] text-[#94A3B8] hover:text-[#F87171] hover:underline"
                >
                  Снять все
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowHunkBar((prev) => !prev)}
              aria-label={showHunkBar ? 'Свернуть список чанков' : 'Развернуть список чанков'}
              className="flex items-center gap-1 text-[#94A3B8] hover:text-[#E2E8F0]"
            >
              <span className="text-[11px]">{showHunkBar ? 'Свернуть' : 'Развернуть'}</span>
              {showHunkBar ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {showHunkBar && (
            <div className="flex items-center gap-2 overflow-x-auto px-3 pb-2 pt-0.5">
              {hunks.map((hunk, index) => {
                const isAccepted = currentFile.acceptedHunkIds.includes(hunk.id);
                return (
                  <button
                    key={hunk.id}
                    type="button"
                    onClick={() => toggleHunk(hunk.id)}
                    aria-pressed={isAccepted}
                    className={`flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[11px] transition-colors ${
                      isAccepted
                        ? 'bg-[#123B2E] text-[#5BF0B8] border border-[#5BF0B8]/40'
                        : 'bg-[#0E141C] text-[#94A3B8] border border-[#1E293B] hover:border-[#334155]'
                    }`}
                  >
                    {isAccepted ? (
                      <CheckSquare className="h-3.5 w-3.5 text-[#5BF0B8]" />
                    ) : (
                      <Square className="h-3.5 w-3.5 text-[#64748B]" />
                    )}
                    <span>
                      Чанк {index + 1} (L{hunk.oldStart}→L{hunk.newStart})
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
