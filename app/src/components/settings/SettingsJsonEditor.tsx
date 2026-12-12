import '@/components/workspace/monacoConfig';
import type { SettingsScope, ThemeId } from '@/core/ipc/settingsTypes';
import { MONACO_THEME_MAP } from '@/features/settings/monacoThemePresets';
import Editor, { type OnMount, type OnValidate } from '@monaco-editor/react';
import { AlertCircle, Save } from 'lucide-react';
import type * as monacoEditor from 'monaco-editor';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';

interface SettingsJsonEditorProps {
  initialJson: string;
  jsonSchema: string | null;
  scope: SettingsScope;
  themeId: ThemeId;
  isSaving: boolean;
  onSave: (jsonText: string) => Promise<boolean>;
}

const SETTINGS_SCHEMA_URI = 'inmemory://localghost/settings.schema.json';
const SETTINGS_MODEL_PATH = 'inmemory://localghost/settings.json';

interface MonacoJsonDefaultsLike {
  setDiagnosticsOptions: (options: {
    validate: boolean;
    allowComments: boolean;
    schemas: Array<{
      uri: string;
      fileMatch: string[];
      schema: Record<string, unknown>;
    }>;
  }) => void;
}

interface MonacoWithJsonDefaults {
  json?: { jsonDefaults?: MonacoJsonDefaultsLike };
  languages?: { json?: { jsonDefaults?: MonacoJsonDefaultsLike } };
}

function registerJsonSchema(monaco: typeof monacoEditor, jsonSchema: string | null): void {
  if (!jsonSchema) return;
  try {
    const parsedSchema: unknown = JSON.parse(jsonSchema);
    const monacoWithJson = monaco as unknown as MonacoWithJsonDefaults;
    const jsonDefaults =
      monacoWithJson.json?.jsonDefaults ?? monacoWithJson.languages?.json?.jsonDefaults;
    jsonDefaults?.setDiagnosticsOptions({
      validate: true,
      allowComments: false,
      schemas: [
        {
          uri: SETTINGS_SCHEMA_URI,
          fileMatch: ['*settings.json'],
          schema: parsedSchema as Record<string, unknown>,
        },
      ],
    });
  } catch {
    // Ignore malformed schema payload
  }
}

export const SettingsJsonEditor: React.FC<SettingsJsonEditorProps> = ({
  initialJson,
  jsonSchema,
  scope,
  themeId,
  isSaving,
  onSave,
}) => {
  const [draft, setDraft] = useState(initialJson);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof monacoEditor | null>(null);

  useEffect(() => {
    setDraft(initialJson);
  }, [initialJson]);

  useEffect(() => {
    if (monacoRef.current) {
      registerJsonSchema(monacoRef.current, jsonSchema);
    }
  }, [jsonSchema]);

  useEffect(() => {
    return () => {
      const editor = editorRef.current;
      if (editor) {
        const model = editor.getModel();
        editor.dispose();
        model?.dispose();
        editorRef.current = null;
      }
    };
  }, []);

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    registerJsonSchema(monaco, jsonSchema);
  };

  const handleValidate: OnValidate = (markers) => {
    const errors = markers
      .filter((marker) => marker.severity >= 8)
      .map((marker) => `Строка ${marker.startLineNumber}: ${marker.message}`);
    setValidationErrors(errors);
  };

  const hasErrors = validationErrors.length > 0;

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs">
        <span className="text-[var(--muted-foreground)]">
          Редактирование <span className="font-mono text-[var(--foreground)]">settings.json</span> (
          {scope === 'workspace' ? 'Рабочая область' : 'Пользователь'})
        </span>
        <button
          type="button"
          disabled={hasErrors || isSaving}
          onClick={() => void onSave(draft)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] transition-opacity disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <Save className="h-3.5 w-3.5" />
          <span>{isSaving ? 'Сохранение...' : 'Сохранить JSON'}</span>
        </button>
      </div>

      {hasErrors && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-xs text-[var(--destructive)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{validationErrors[0]}</span>
        </div>
      )}

      <div className="min-h-[380px] flex-1 overflow-hidden rounded-xl border border-[var(--border)]">
        <Editor
          height="100%"
          defaultLanguage="json"
          path={SETTINGS_MODEL_PATH}
          value={draft}
          theme={MONACO_THEME_MAP[themeId] ?? 'localghost-dark'}
          onChange={(val) => setDraft(val ?? '')}
          onMount={handleMount}
          onValidate={handleValidate}
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            tabSize: 2,
            automaticLayout: true,
            formatOnPaste: true,
            scrollBeyondLastLine: false,
            unicodeHighlight: {
              ambiguousCharacters: false,
              invisibleCharacters: false,
              nonBasicASCII: false,
            },
          }}
        />
      </div>
    </div>
  );
};
