import Editor, { type OnMount } from '@monaco-editor/react';
import { FileCode } from 'lucide-react';
import type * as monaco from 'monaco-editor';
import type React from 'react';
import { useEffect, useRef } from 'react';
import type { InlineTargetRange } from '../../core/ipc/types';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { useInlineAgentStore } from '../../stores/inlineAgentStore';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { InlineAgentOverlay } from '../inline/InlineAgentOverlay';
import { ensureLocalghostTheme, getLanguageFromPath } from './monacoConfig';

export const MonacoEditorPane: React.FC = () => {
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const updateTabContent = useWorkspaceStore((state) => state.updateTabContent);
  const saveActiveFile = useWorkspaceStore((state) => state.saveActiveFile);

  const openOverlay = useInlineAgentStore((state) => state.openOverlay);
  const targetRange = useInlineAgentStore((state) => state.targetRange);
  const openDiff = useDiffViewerStore((state) => state.openDiff);

  const activeTab = openTabs.find((t) => t.id === activeTabId);
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);

  // ResizeObserver with requestAnimationFrame debouncing (Регламент 11)
  useEffect(() => {
    if (!containerRef.current) return;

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

  // Synchronize store content with editor instance (e.g. after rollback or external update)
  const tabContent = activeTab?.content;
  useEffect(() => {
    if (editorRef.current && tabContent !== undefined) {
      const currentVal = editorRef.current.getValue();
      if (currentVal !== tabContent) {
        editorRef.current.setValue(tabContent);
      }
    }
  }, [tabContent]);

  const handleTriggerInlineAgent = () => {
    if (!editorRef.current) return;
    const selection = editorRef.current.getSelection();
    const model = editorRef.current.getModel();
    const selectedText = model && selection ? model.getValueInRange(selection) : '';
    const range: InlineTargetRange = selection
      ? {
          startLineNumber: selection.startLineNumber,
          startColumn: selection.startColumn,
          endLineNumber: selection.endLineNumber,
          endColumn: selection.endColumn,
        }
      : {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: 1,
        };
    openOverlay(range, selectedText);
  };

  const handleApplyCode = (newCode: string) => {
    if (!editorRef.current || !targetRange) {
      if (activeTab) {
        updateTabContent(activeTab.id, newCode);
      }
      return;
    }

    editorRef.current.executeEdits('inline-agent', [
      {
        range: {
          startLineNumber: targetRange.startLineNumber,
          startColumn: targetRange.startColumn,
          endLineNumber: targetRange.endLineNumber,
          endColumn: targetRange.endColumn,
        },
        text: newCode,
        forceMoveMarkers: true,
      },
    ]);

    const updated = editorRef.current.getValue();
    if (activeTab) {
      updateTabContent(activeTab.id, updated);
    }
  };

  const handleSendToDiff = (_original: string, modified: string) => {
    if (!activeTab) return;
    let fullOriginal = activeTab.content;
    let fullModified = modified;

    if (editorRef.current && targetRange) {
      const model = editorRef.current.getModel();
      if (model) {
        fullOriginal = model.getValue();
        const startOffset = model.getOffsetAt({
          lineNumber: targetRange.startLineNumber,
          column: targetRange.startColumn,
        });
        const endOffset = model.getOffsetAt({
          lineNumber: targetRange.endLineNumber,
          column: targetRange.endColumn,
        });
        fullModified =
          fullOriginal.slice(0, startOffset) + modified + fullOriginal.slice(endOffset);
      }
    }

    openDiff(
      [
        {
          filePath: activeTab.filePath,
          originalContent: fullOriginal,
          modifiedContent: fullModified,
        },
      ],
      {
        triggerSource: 'inline_ctrl_k',
        promptSummary: 'Генерация инлайн-ассистента',
      },
    );
  };

  // Window-level Ctrl+S & Ctrl+K hotkeys
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === 's' || e.key === 'ы' || e.key === 'Ы')) {
        e.preventDefault();
        saveActiveFile();
      } else if (e.ctrlKey && (e.key === 'k' || e.key === 'K' || e.key === 'л' || e.key === 'Л')) {
        e.preventDefault();
        handleTriggerInlineAgent();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  });

  // Clean disposal on unmount (Регламент 11)
  useEffect(() => {
    return () => {
      if (editorRef.current) {
        editorRef.current.dispose();
        editorRef.current = null;
      }
    };
  }, []);

  const handleEditorMount: OnMount = (editor, monacoInstance) => {
    editorRef.current = editor;
    ensureLocalghostTheme(monacoInstance);
    editor.layout();
    requestAnimationFrame(() => {
      editor.layout();
    });

    // Bind Ctrl+S command inside Monaco
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyS, () => {
      saveActiveFile();
    });

    // Bind Ctrl+K command inside Monaco
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyK, () => {
      handleTriggerInlineAgent();
    });

    // Track cursor position for status bar (TASK-019)
    editor.onDidChangeCursorPosition((e) => {
      useTelemetryStore.getState().setCursorPosition(e.position.lineNumber, e.position.column);
    });
  };

  if (!activeTab) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-[#0E141C] p-8 text-center select-none">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#141B24] border border-[#1E293B] text-[#5BF0B8] shadow-lg">
          <FileCode className="h-8 w-8" />
        </div>
        <h2 className="mt-4 text-base font-semibold text-[#E2E8F0]">
          Рабочая область Monaco Editor Core
        </h2>
        <p className="mt-1 max-w-md text-xs text-[#94A3B8]">
          Выберите файл в проводнике слева или воспользуйтесь сочетаниями клавиш.
        </p>
        <div className="mt-5 flex items-center gap-2 text-xs">
          <kbd className="rounded border border-[#1E293B] bg-[#141B24] px-2 py-0.5 font-mono text-[10px] text-[#94A3B8]">
            Ctrl+P
          </kbd>
          <span className="text-[#94A3B8]">Быстрый переход</span>
          <span className="text-[#1E293B]">•</span>
          <kbd className="rounded border border-[#1E293B] bg-[#141B24] px-2 py-0.5 font-mono text-[10px] text-[#94A3B8]">
            Ctrl+K
          </kbd>
          <span className="text-[#94A3B8]">Инлайн AI-ассистент</span>
          <span className="text-[#1E293B]">•</span>
          <kbd className="rounded border border-[#1E293B] bg-[#141B24] px-2 py-0.5 font-mono text-[10px] text-[#94A3B8]">
            Ctrl+~
          </kbd>
          <span className="text-[#94A3B8]">Терминал ConPTY</span>
          <span className="text-[#1E293B]">•</span>
          <kbd className="rounded border border-[#1E293B] bg-[#141B24] px-2 py-0.5 font-mono text-[10px] text-[#94A3B8]">
            Ctrl+B
          </kbd>
          <span className="text-[#94A3B8]">Скрыть проводник</span>
        </div>
      </div>
    );
  }

  const language = getLanguageFromPath(activeTab.filePath);

  return (
    <div ref={containerRef} className="h-full w-full bg-[#0E141C] overflow-hidden relative">
      <InlineAgentOverlay onApplyCode={handleApplyCode} onSendToDiff={handleSendToDiff} />
      <Editor
        key={activeTab.id}
        height="100%"
        width="100%"
        theme="localghost-dark"
        language={language}
        value={activeTab.content}
        onChange={(val) => {
          updateTabContent(activeTab.id, val ?? '');
        }}
        onMount={handleEditorMount}
        beforeMount={ensureLocalghostTheme}
        options={{
          fontSize: 13,
          fontFamily: 'JetBrains Mono, Menlo, Monaco, Consolas, monospace',
          fontLigatures: true,
          tabSize: 2,
          lineNumbers: 'on',
          renderLineHighlight: 'line',
          minimap: { enabled: true, maxColumn: 80 },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          automaticLayout: true,
          wordWrap: 'off',
        }}
      />
    </div>
  );
};
