import { invoke } from '@tauri-apps/api/core';
import {
  AlertCircle,
  CheckCircle2,
  FolderOpen,
  GitBranch,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import type React from 'react';
import { useEffect } from 'react';
import type { ProjectInitFlags, ValidatePathResponse } from '../../core/ipc/projectWizardTypes';
import { PathCollisionAlert } from './PathCollisionAlert';

const ERROR_DESCRIPTIONS: Record<string, string> = {
  RESERVED_WIN32_NAME:
    'Зарезервированное системное имя Windows (CON, PRN, AUX, NUL, COM1..9, LPT1..9).',
  FORBIDDEN_SYSTEM_PATH: 'Запрещено создавать проекты внутри системных каталогов ОС.',
  INVALID_CHARS: 'Имя проекта содержит недопустимые символы файловой системы.',
  INVALID_PARENT_PATH: 'Родительская папка не существует или недоступна.',
  ACCESS_DENIED: 'Недостаточно прав для записи в выбранный каталог.',
  ALREADY_EXISTS_NOT_EMPTY: 'Целевой каталог уже существует и содержит файлы.',
};

const INIT_FLAG_OPTIONS: ReadonlyArray<{
  key: keyof ProjectInitFlags;
  title: string;
  description: string;
}> = [
  {
    key: 'initGit',
    title: 'Git init (ветка main)',
    description: 'Инициализация репозитория libgit2 и первый чистый коммит.',
  },
  {
    key: 'createInitialCheckpoint',
    title: 'Чекпоинт CP-000',
    description: 'Эталонный Zstd-снимок проекта для мгновенного отката.',
  },
  {
    key: 'initAdaptiveMemory',
    title: 'Адаптивная память + RAG',
    description: 'База .localghost/project.db и первичный индекс на CPU (0 МБ VRAM).',
  },
  {
    key: 'configureVitest',
    title: 'Тесты (Vitest / Cargo / pytest)',
    description: 'Включить базовый smoke-тест по инварианту Zero Untested Code.',
  },
];

function getValidationErrorText(errorCode: string | null): string {
  if (!errorCode) {
    return 'Указанный путь не прошёл проверку безопасности.';
  }
  const description = ERROR_DESCRIPTIONS[errorCode] ?? 'Путь не прошёл проверку безопасности.';
  return `${errorCode}: ${description}`;
}

export interface ProjectConfiguratorStepProps {
  projectName: string;
  parentPath: string;
  validation: ValidatePathResponse | null;
  isValidating: boolean;
  flags: ProjectInitFlags;
  onChangeProjectName: (name: string) => void;
  onChangeParentPath: (path: string) => void;
  onValidatePath: () => Promise<ValidatePathResponse | null>;
  onApplySuggestedName: () => Promise<void>;
  onToggleFlag: (flag: keyof ProjectInitFlags) => void;
}

const ValidationStatusView: React.FC<{
  validation: ValidatePathResponse | null;
  isValidating: boolean;
  onApplySuggestedName: () => void;
}> = ({ validation, isValidating, onApplySuggestedName }) => {
  if (isValidating) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--muted-foreground)]"
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--primary)]" />
        <span>Проверка пути и прав доступа...</span>
      </div>
    );
  }

  if (!validation) {
    return null;
  }

  if (validation.isCollision) {
    return (
      <PathCollisionAlert validation={validation} onApplySuggestedName={onApplySuggestedName} />
    );
  }

  if (validation.isValid) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-lg border border-[var(--primary)]/40 bg-[var(--primary)]/10 px-3 py-2 text-xs text-[var(--primary)]"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>
          Папка свободна:{' '}
          <span className="font-mono text-[var(--foreground)]">{validation.fullPath}</span>
        </span>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-[var(--destructive)]/50 bg-[var(--destructive)]/10 px-3 py-2.5 text-xs text-[var(--destructive)]"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{getValidationErrorText(validation.errorCode)}</span>
    </div>
  );
};

export const ProjectConfiguratorStep: React.FC<ProjectConfiguratorStepProps> = ({
  projectName,
  parentPath,
  validation,
  isValidating,
  flags,
  onChangeProjectName,
  onChangeParentPath,
  onValidatePath,
  onApplySuggestedName,
  onToggleFlag,
}) => {
  useEffect(() => {
    if (!projectName.trim() || !parentPath.trim()) {
      return;
    }
    const timer = setTimeout(() => {
      void onValidatePath();
    }, 180);
    return () => clearTimeout(timer);
  }, [projectName, parentPath, onValidatePath]);

  const handlePickFolder = async () => {
    try {
      const folder = await invoke<string | null>('cmd_dialog_pick_folder');
      if (folder) {
        onChangeParentPath(folder);
      }
    } catch {
      // Ignore canceled/unavailable dialog in preview
    }
  };

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto pr-1">
      <div>
        <h3 className="text-sm font-semibold text-[var(--foreground)]">
          Конфигурация проекта и расположение на диске
        </h3>
        <p className="text-xs text-[var(--muted-foreground)]">
          Защита Win32 от зарезервированных имён, системных каталогов и случайной перезаписи.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4">
        <div className="space-y-1.5">
          <label
            htmlFor="wizard-project-name"
            className="block text-xs font-medium text-[var(--foreground)]"
          >
            Имя проекта
          </label>
          <input
            id="wizard-project-name"
            type="text"
            value={projectName}
            onChange={(e) => onChangeProjectName(e.target.value)}
            placeholder="my-offline-app"
            className="h-9 w-full rounded-lg border border-[var(--input)] bg-[var(--background)] px-3 text-xs font-mono text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="wizard-parent-path"
            className="block text-xs font-medium text-[var(--foreground)]"
          >
            Родительская папка
          </label>
          <div className="flex gap-2">
            <input
              id="wizard-parent-path"
              type="text"
              value={parentPath}
              onChange={(e) => onChangeParentPath(e.target.value)}
              placeholder="C:\\Projects"
              className="h-9 flex-1 rounded-lg border border-[var(--input)] bg-[var(--background)] px-3 text-xs font-mono text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            />
            <button
              type="button"
              onClick={() => void handlePickFolder()}
              aria-label="Выбрать родительскую папку"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[var(--primary)]" />
              <span>Обзор...</span>
            </button>
          </div>
        </div>
      </div>

      <ValidationStatusView
        validation={validation}
        isValidating={isValidating}
        onApplySuggestedName={() => void onApplySuggestedName()}
      />

      <div className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
          <ShieldCheck className="h-4 w-4 text-[var(--primary)]" />
          <span>Интеграции Road Map 3.0</span>
          <GitBranch className="ml-auto h-3.5 w-3.5 text-[var(--muted-foreground)]" />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {INIT_FLAG_OPTIONS.map((opt) => (
            <label
              key={opt.key}
              className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)]/60 p-2.5 cursor-pointer hover:border-[var(--primary)]/50"
            >
              <input
                type="checkbox"
                checked={flags[opt.key]}
                onChange={() => onToggleFlag(opt.key)}
                className="mt-0.5 h-4 w-4 rounded accent-[var(--primary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              />
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-[var(--foreground)]">{opt.title}</div>
                <div className="text-[10px] text-[var(--muted-foreground)]">{opt.description}</div>
              </div>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
};
