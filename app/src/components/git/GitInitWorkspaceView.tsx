import { FolderGit2, Github, RefreshCw, Sparkles, UploadCloud } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { type InitAndPublishOptions, useGitStore } from '../../stores/gitStore';

interface GitInitFeedbackProps {
  error: string | null;
  lastActionMessage: string | null;
}

const GitInitFeedback: React.FC<GitInitFeedbackProps> = ({ error, lastActionMessage }) => (
  <>
    {error && (
      <div className="mb-3 p-2 rounded-lg bg-rose-950/60 border border-rose-500/40 text-xs text-rose-300 max-w-[280px] break-words">
        {error}
      </div>
    )}
    {lastActionMessage && (
      <div className="mb-3 p-2 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-300 max-w-[280px] break-words">
        {lastActionMessage}
      </div>
    )}
  </>
);

interface GitGithubQuickPublishBoxProps {
  githubUrl: string;
  onGithubUrlChange: (url: string) => void;
  isBusy: boolean;
  onPublish: () => void;
}

const GitGithubQuickPublishBox: React.FC<GitGithubQuickPublishBoxProps> = ({
  githubUrl,
  onGithubUrlChange,
  isBusy,
  onPublish,
}) => {
  const isDisabled = isBusy || !githubUrl.trim();
  return (
    <div className="mt-4 w-full max-w-[300px] p-3 rounded-lg bg-[#141b24] border border-[#222f3e] text-left space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-medium text-[#e2e8f0]">
        <Github className="w-3.5 h-3.5 text-[#9b77f5]" />
        <span>Или сразу перенести в GitHub</span>
      </div>
      <input
        type="url"
        value={githubUrl}
        onChange={(e) => onGithubUrlChange(e.target.value)}
        aria-label="URL репозитория GitHub для переноса"
        placeholder="https://github.com/user/project.git"
        disabled={isBusy}
        className="w-full px-2.5 py-1.5 bg-[#0e141c] border border-[#222f3e] rounded text-xs text-[#e2e8f0] placeholder:text-[#64748b] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] disabled:opacity-50"
      />
      <button
        type="button"
        onClick={onPublish}
        disabled={isDisabled}
        aria-label="Инициализировать и перенести в GitHub"
        className="w-full px-3 py-2 bg-[#9b77f5] hover:bg-[#8b5cf6] active:scale-95 text-[#0e141c] text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5bf0b8] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        <UploadCloud className="w-3.5 h-3.5" />
        <span>Инициализировать и перенести в GitHub</span>
      </button>
      <p className="text-[11px] text-[#94a3b8] leading-snug">
        Создаст Git, первый коммит (со сканом секретов) и откроет шлюз отправки на GitHub.
      </p>
    </div>
  );
};

interface GitInitWorkspaceViewProps {
  effectiveProjectPath: string | null;
}

export const GitInitWorkspaceView: React.FC<GitInitWorkspaceViewProps> = ({
  effectiveProjectPath,
}) => {
  const isLoading = useGitStore((s) => s.isLoading);
  const error = useGitStore((s) => s.error);
  const lastActionMessage = useGitStore((s) => s.lastActionMessage);
  const loadRepoStatus = useGitStore((s) => s.loadRepoStatus);
  const initRepository = useGitStore((s) => s.initRepository);
  const initAndPublishToGithub = useGitStore((s) => s.initAndPublishToGithub);

  const [isInitializing, setIsInitializing] = useState(false);
  const [initTemplate, setInitTemplate] = useState<'node' | 'rust' | 'python'>('node');
  const [githubUrl, setGithubUrl] = useState('');

  const handleInitRepo = async () => {
    if (isInitializing) return;
    setIsInitializing(true);
    try {
      await initRepository(initTemplate, effectiveProjectPath);
      await loadRepoStatus(effectiveProjectPath);
    } finally {
      setIsInitializing(false);
    }
  };

  const handleInitAndPublish = async () => {
    if (isInitializing || !githubUrl.trim()) return;
    setIsInitializing(true);
    try {
      const options: InitAndPublishOptions = {
        template: initTemplate,
        remoteUrl: githubUrl,
        projectPath: effectiveProjectPath,
      };
      await initAndPublishToGithub(options);
    } finally {
      setIsInitializing(false);
    }
  };

  const isBusy = isLoading || isInitializing;

  return (
    <div className="flex flex-col h-full bg-[#0e141c] text-[#e2e8f0] p-4 select-none overflow-y-auto">
      <div className="flex items-center gap-2 mb-4 pb-2 border-b border-[#222f3e]">
        <FolderGit2 className="w-5 h-5 text-[#9b77f5]" />
        <h2 className="text-sm font-semibold tracking-wide">Контроль версий</h2>
      </div>
      <div className="flex-1 flex flex-col items-center justify-center text-center p-2">
        <FolderGit2 className="w-10 h-10 text-[#64748b] mb-2 opacity-60" />
        <h3 className="text-sm font-medium text-[#e2e8f0] mb-1">Git-репозиторий не обнаружен</h3>
        <p className="text-xs text-[#94a3b8] mb-3 max-w-[260px]">
          Папка проекта еще не отслеживается Git. Инициализируйте репозиторий для безопасного
          контроля версий.
        </p>
        <GitInitFeedback error={error} lastActionMessage={lastActionMessage} />
        <div className="flex items-center gap-2 mb-3">
          <span className="text-xs text-[#94a3b8]">Шаблон .gitignore:</span>
          <select
            value={initTemplate}
            onChange={(e) => setInitTemplate(e.target.value as 'node' | 'rust' | 'python')}
            aria-label="Выбор шаблона gitignore"
            className="bg-[#1a2332] border border-[#222f3e] rounded px-2 py-1 text-xs text-[#e2e8f0] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
          >
            <option value="node">Node / TS</option>
            <option value="rust">Rust / Cargo</option>
            <option value="python">Python</option>
          </select>
        </div>
        <button
          type="button"
          onClick={handleInitRepo}
          disabled={isBusy}
          aria-label="Инициализировать Git-репозиторий"
          className="px-4 py-2.5 bg-[#5bf0b8] hover:bg-[#48d39f] active:scale-95 text-[#0E141C] text-xs font-semibold rounded-lg shadow-lg hover:shadow-[#5bf0b8]/20 transition-all flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2E8F0] disabled:opacity-50 cursor-pointer"
        >
          {isBusy ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
          <span>{isBusy ? 'Инициализация...' : 'Инициализировать Git-репозиторий'}</span>
        </button>
        <GitGithubQuickPublishBox
          githubUrl={githubUrl}
          onGithubUrlChange={setGithubUrl}
          isBusy={isBusy}
          onPublish={handleInitAndPublish}
        />
        <button
          type="button"
          onClick={() => loadRepoStatus(effectiveProjectPath)}
          disabled={isLoading}
          className="mt-3 text-[11px] text-[#94a3b8] hover:text-[#e2e8f0] flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] rounded px-1.5 py-0.5 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Проверить статус</span>
        </button>
      </div>
    </div>
  );
};
