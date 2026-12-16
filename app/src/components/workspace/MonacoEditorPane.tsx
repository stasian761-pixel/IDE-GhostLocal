import Editor, { type OnMount } from '@monaco-editor/react';
import { FileCode } from 'lucide-react';
import type * as monaco from 'monaco-editor';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { JsonObject } from '../../core/ipc/settingsTypes';
import type { InlineTargetRange } from '../../core/ipc/types';
import { MONACO_THEME_MAP, applyMonacoTheme } from '../../features/settings/monacoThemePresets';
import { useAppStore } from '../../stores/appStore';
import { useDebuggerStore } from '../../stores/debuggerStore';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { useInlineAgentStore } from '../../stores/inlineAgentStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { InlineAgentOverlay } from '../inline/InlineAgentOverlay';
import {
  MONACO_UNICODE_HIGHLIGHT_OPTIONS,
  ensureLocalghostTheme,
  getLanguageFromPath,
} from './monacoConfig';

type MonacoWordWrap = 'off' | 'on' | 'wordWrapColumn' | 'bounded';

function hasExplicitWordWrapSetting(source: JsonObject | null | undefined): boolean {
  if (!source) return false;
  const editorSection = source.editor;
  if (typeof editorSection !== 'object' || editorSection === null || Array.isArray(editorSection)) {
    return false;
  }
  return (editorSection as JsonObject).wordWrap !== undefined;
}

function resolveEditorWordWrap(
  configuredWordWrap: string | undefined,
  hasExplicitSetting: boolean,
): MonacoWordWrap {
  if (
    configuredWordWrap === 'on' ||
    configuredWordWrap === 'wordWrapColumn' ||
    configuredWordWrap === 'bounded'
  ) {
    return configuredWordWrap;
  }
  if (configuredWordWrap === 'off' && hasExplicitSetting) {
    return 'off';
  }
  return 'on';
}

export const MonacoEditorPane: React.FC = () => {
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const updateTabContent = useWorkspaceStore((state) => state.updateTabContent);
  const saveActiveFile = useWorkspaceStore((state) => state.saveActiveFile);

  const openOverlay = useInlineAgentStore((state) => state.openOverlay);
  const targetRange = useInlineAgentStore((state) => state.targetRange);
  const openDiff = useDiffViewerStore((state) => state.openDiff);

  const activeProjectId = useAppStore((state) => state.activeProjectId);
  const breakpoints = useDebuggerStore((state) => state.breakpoints);
  const ghostValues = useDebuggerStore((state) => state.ghostValues);
  const sessionStatus = useDebuggerStore((state) => state.sessionStatus);
  const toggleBreakpoint = useDebuggerStore((state) => state.toggleBreakpoint);
  const themeId = useSettingsStore(
    (state) => state.effectiveSettings?.appearance?.themeId ?? 'dark-default',
  );
  const customColors = useSettingsStore(
    (state) => state.effectiveSettings?.appearance?.customColors ?? null,
  );
  const configuredWordWrap = useSettingsStore((state) => state.effectiveSettings?.editor?.wordWrap);
  const hasExplicitWordWrap = useSettingsStore(
    (state) =>
      hasExplicitWordWrapSetting(state.workspace) || hasExplicitWordWrapSetting(state.userGlobal),
  );
  const monacoThemeName = MONACO_THEME_MAP[themeId] ?? 'localghost-dark';
  const resolvedWordWrap = resolveEditorWordWrap(configuredWordWrap, hasExplicitWordWrap);

  const [hoveredGutterLine, setHoveredGutterLine] = useState<number | null>(null);

  const activeTab = openTabs.find((t) => t.id === activeTabId);
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof monaco | null>(null);
  const decorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  const activeProjectIdRef = useRef(activeProjectId);
  activeProjectIdRef.current = activeProjectId;

  // ResizeObserver with requestAnimationFrame debouncing (Регламент 11)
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

  const hotkeysRef = useRef({ saveActiveFile, handleTriggerInlineAgent });
  hotkeysRef.current = { saveActiveFile, handleTriggerInlineAgent };

  // Window-level Ctrl+S & Ctrl+K hotkeys (subscribed once on mount)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === 's' || e.key === 'ы' || e.key === 'Ы')) {
        e.preventDefault();
        hotkeysRef.current.saveActiveFile();
      } else if (e.ctrlKey && (e.key === 'k' || e.key === 'K' || e.key === 'л' || e.key === 'Л')) {
        e.preventDefault();
        hotkeysRef.current.handleTriggerInlineAgent();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Clean disposal on unmount (Регламент 11)
  useEffect(() => {
    return () => {
      if (editorRef.current) {
        editorRef.current.getModel()?.dispose();
        editorRef.current.dispose();
        editorRef.current = null;
      }
    };
  }, []);

  // Synchronize debugger breakpoints and ghost values with Monaco decorations
  useEffect(() => {
    if (!editorRef.current || !monacoRef.current || !activeTab) return;
    const m = monacoRef.current;

    const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();
    const activePathNorm = norm(activeTab.filePath);

    const fileBreakpoints = breakpoints.filter((b) => {
      const bNorm = norm(b.filePath);
      return (
        bNorm === activePathNorm || activePathNorm.endsWith(bNorm) || bNorm.endsWith(activePathNorm)
      );
    });

    const bpDecorations: monaco.editor.IModelDeltaDecoration[] = fileBreakpoints.map((bp) => ({
      range: new m.Range(bp.lineNumber, 1, bp.lineNumber, 1),
      options: {
        isWholeLine: false,
        glyphMarginClassName: 'debug-breakpoint-glyph',
        glyphMarginHoverMessage: { value: `Точка останова: строка ${bp.lineNumber}` },
      },
    }));

    const gvDecorations: monaco.editor.IModelDeltaDecoration[] = ghostValues.map((gv) => ({
      range: new m.Range(gv.lineNumber, 1, gv.lineNumber, 1),
      options: {
        isWholeLine: false,
        after: {
          content: `   ${gv.displayText}`,
          inlineClassName: 'debug-ghost-value-inline',
        },
      },
    }));

    const isPausedHere =
      sessionStatus.state.startsWith('paused') &&
      Boolean(sessionStatus.currentLine) &&
      (!sessionStatus.currentFile ||
        norm(sessionStatus.currentFile) === activePathNorm ||
        activePathNorm.endsWith(norm(sessionStatus.currentFile)) ||
        norm(sessionStatus.currentFile).endsWith(activePathNorm));

    const execDecorations: monaco.editor.IModelDeltaDecoration[] =
      isPausedHere && sessionStatus.currentLine
        ? [
            {
              range: new m.Range(sessionStatus.currentLine, 1, sessionStatus.currentLine, 1),
              options: {
                isWholeLine: true,
                className: 'debug-current-execution-line',
                glyphMarginClassName: 'debug-execution-glyph',
                glyphMarginHoverMessage: {
                  value: `Текущая инструкция выполнения: строка ${sessionStatus.currentLine}`,
                },
              },
            },
          ]
        : [];

    const hintDecorations: monaco.editor.IModelDeltaDecoration[] =
      hoveredGutterLine && !fileBreakpoints.some((b) => b.lineNumber === hoveredGutterLine)
        ? [
            {
              range: new m.Range(hoveredGutterLine, 1, hoveredGutterLine, 1),
              options: {
                isWholeLine: false,
                glyphMarginClassName: 'debug-breakpoint-glyph-hint',
                glyphMarginHoverMessage: { value: 'Поставить точку останова' },
              },
            },
          ]
        : [];

    const allDecorations = [
      ...bpDecorations,
      ...hintDecorations,
      ...gvDecorations,
      ...execDecorations,
    ];

    if (!decorationsRef.current) {
      decorationsRef.current = editorRef.current.createDecorationsCollection(allDecorations);
    } else {
      decorationsRef.current.set(allDecorations);
    }
  }, [breakpoints, ghostValues, sessionStatus, activeTab, hoveredGutterLine]);

  const handleEditorMount: OnMount = (editor, monacoInstance) => {
    editorRef.current = editor;
    monacoRef.current = monacoInstance;
    decorationsRef.current = null;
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

    // Toggle debugger breakpoint on gutter (glyph margin / line numbers / line decorations) click
    editor.onMouseDown((e) => {
      const isGlyph = e.target.type === monacoInstance.editor.MouseTargetType.GUTTER_GLYPH_MARGIN;
      const isLineNum = e.target.type === monacoInstance.editor.MouseTargetType.GUTTER_LINE_NUMBERS;
      const isLineDec =
        e.target.type === monacoInstance.editor.MouseTargetType.GUTTER_LINE_DECORATIONS;
      if (isGlyph || isLineNum || isLineDec) {
        const line = e.target.position?.lineNumber ?? e.target.range?.startLineNumber;
        if (line && activeTabRef.current) {
          const pId = activeProjectIdRef.current || 'default';
          void toggleBreakpoint(pId, activeTabRef.current.filePath, line);
        }
      }
    });

    // Track hover over gutter for breakpoint hint
    editor.onMouseMove((e) => {
      const isGlyph = e.target.type === monacoInstance.editor.MouseTargetType.GUTTER_GLYPH_MARGIN;
      const isLineNum = e.target.type === monacoInstance.editor.MouseTargetType.GUTTER_LINE_NUMBERS;
      const isLineDec =
        e.target.type === monacoInstance.editor.MouseTargetType.GUTTER_LINE_DECORATIONS;
      if (isGlyph || isLineNum || isLineDec) {
        const line = e.target.position?.lineNumber ?? e.target.range?.startLineNumber;
        setHoveredGutterLine(line ?? null);
      } else {
        setHoveredGutterLine(null);
      }
    });

    editor.onMouseLeave(() => {
      setHoveredGutterLine(null);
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
        theme={monacoThemeName}
        language={language}
        value={activeTab.content}
        onChange={(val) => {
          updateTabContent(activeTab.id, val ?? '');
        }}
        onMount={handleEditorMount}
        beforeMount={(monacoInstance) => {
          ensureLocalghostTheme(monacoInstance);
          applyMonacoTheme(themeId, customColors, monacoInstance);
        }}
        options={{
          fontSize: 13,
          fontFamily: 'JetBrains Mono, Menlo, Monaco, Consolas, monospace',
          fontLigatures: true,
          tabSize: 2,
          lineNumbers: 'on',
          glyphMargin: true,
          renderLineHighlight: 'line',
          minimap: { enabled: true, maxColumn: 80 },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          automaticLayout: true,
          wordWrap: resolvedWordWrap,
          unicodeHighlight: MONACO_UNICODE_HIGHLIGHT_OPTIONS,
        }}
      />
    </div>
  );
};
