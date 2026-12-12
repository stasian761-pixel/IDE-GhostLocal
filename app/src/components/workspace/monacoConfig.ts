import type { CustomThemeColors, ThemeId } from '@/core/ipc/settingsTypes';
import {
  MONACO_THEME_MAP,
  applyMonacoTheme as applyMonacoThemeBase,
  registerStaticMonacoThemes,
} from '@/features/settings/monacoThemePresets';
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
  registerStaticMonacoThemes(m.editor);
  themeDefined = true;
}

export function applyMonacoTheme(themeId: ThemeId, customColors?: CustomThemeColors | null): void {
  ensureLocalghostTheme(monaco);
  applyMonacoThemeBase(themeId, customColors, monaco);
}

export const MONACO_UNICODE_HIGHLIGHT_OPTIONS: monaco.editor.IUnicodeHighlightOptions = {
  ambiguousCharacters: false,
  invisibleCharacters: false,
  nonBasicASCII: false,
};

export { MONACO_THEME_MAP };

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
