import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker?worker';
import cssWorker from 'monaco-editor/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/language/html/html.worker?worker';
import jsonWorker from 'monaco-editor/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

// Configure Monaco Environment for offline Web Workers in Vite
if (typeof window !== 'undefined') {
  (window as unknown as { monaco: typeof monaco }).monaco = monaco;
  window.MonacoEnvironment = {
    getWorker(_: unknown, label: string) {
      if (label === 'json') {
        return new jsonWorker();
      }
      if (label === 'css' || label === 'scss' || label === 'less') {
        return new cssWorker();
      }
      if (label === 'html' || label === 'handlebars' || label === 'razor') {
        return new htmlWorker();
      }
      if (label === 'typescript' || label === 'javascript') {
        return new tsWorker();
      }
      return new editorWorker();
    },
  };
}

// Configure offline-only local Monaco loader bundle (Air-Gapped Shield / Регламент 01)
loader.config({ monaco });

let themeDefined = false;

export function ensureLocalghostTheme(m: typeof monaco) {
  if (themeDefined) return;
  m.editor.defineTheme('localghost-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '64748B', fontStyle: 'italic' },
      { token: 'keyword', foreground: '9B77F5', fontStyle: 'bold' },
      { token: 'string', foreground: '5BF0B8' },
      { token: 'number', foreground: 'F6AD55' },
      { token: 'type', foreground: '38BDF8' },
      { token: 'function', foreground: '60A5FA' },
      { token: 'variable', foreground: 'E2E8F0' },
    ],
    colors: {
      'editor.background': '#0E141C',
      'editor.foreground': '#E2E8F0',
      'editorCursor.foreground': '#5BF0B8',
      'editor.lineHighlightBackground': '#141B2480',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#5BF0B8',
      'editor.selectionBackground': '#9B77F540',
      'editorWidget.background': '#141B24',
      'editorWidget.border': '#1E293B',
      'editorSuggestWidget.background': '#141B24',
      'editorSuggestWidget.border': '#1E293B',
      'editorSuggestWidget.selectedBackground': '#1E293B',
      'scrollbarSlider.background': '#1E293B80',
      'scrollbarSlider.hoverBackground': '#283548',
      'scrollbarSlider.activeBackground': '#334155',
      'diffEditor.insertedTextBackground': '#123b2e80',
      'diffEditor.removedTextBackground': '#4a1d2480',
      'diffEditor.insertedLineBackground': '#123b2e40',
      'diffEditor.removedLineBackground': '#4a1d2440',
      'diffEditor.diagonalFill': '#141B24',
      'diffEditorGutter.insertedLineBackground': '#5BF0B830',
      'diffEditorGutter.removedLineBackground': '#F8717130',
      'diffEditorOverview.insertedForeground': '#5BF0B880',
      'diffEditorOverview.removedForeground': '#F8717180',
    },
  });
  themeDefined = true;
}

export function getLanguageFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'ts':
    case 'tsx':
      return 'typescript';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'rs':
      return 'rust';
    case 'json':
      return 'json';
    case 'md':
    case 'markdown':
      return 'markdown';
    case 'html':
    case 'htm':
      return 'html';
    case 'css':
    case 'scss':
      return 'css';
    case 'toml':
      return 'toml';
    case 'yaml':
    case 'yml':
      return 'yaml';
    case 'sql':
      return 'sql';
    case 'py':
      return 'python';
    case 'sh':
    case 'bash':
      return 'shell';
    default:
      return 'plaintext';
  }
}
