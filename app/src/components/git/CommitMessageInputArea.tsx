import { Check, Lightbulb, Loader2, Sparkles, Square } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useGitStore } from '../../stores/gitStore';

interface CommitMessageInputAreaProps {
  projectPath?: string | null;
}

function getCounterTone(headerLength: number, isHeaderValid: boolean): string {
  if (headerLength === 0) return 'text-[#64748b]';
  return isHeaderValid ? 'text-[#5bf0b8]' : 'text-[#f59e0b]';
}

export const CommitMessageInputArea: React.FC<CommitMessageInputAreaProps> = ({ projectPath }) => {
  // Atomic selectors per Rules 06 & 13
  const commitMessage = useGitStore((s) => s.commitMessage);
  const commitHint = useGitStore((s) => s.commitHint);
  const isGeneratingCommit = useGitStore((s) => s.isGeneratingCommit);
  const stagedFiles = useGitStore((s) => s.stagedFiles);
  const unstagedFiles = useGitStore((s) => s.unstagedFiles);
  const untrackedFiles = useGitStore((s) => s.untrackedFiles);
  const repoState = useGitStore((s) => s.repoState);
  const isLoading = useGitStore((s) => s.isLoading);
  const setCommitMessage = useGitStore((s) => s.setCommitMessage);
  const setCommitHint = useGitStore((s) => s.setCommitHint);
  const stagePaths = useGitStore((s) => s.stagePaths);
  const generateAiCommitMessage = useGitStore((s) => s.generateAiCommitMessage);
  const cancelAiCommitGeneration = useGitStore((s) => s.cancelAiCommitGeneration);
  const commitChanges = useGitStore((s) => s.commitChanges);

  const [isAmend, setIsAmend] = useState(false);
  const [showHint, setShowHint] = useState(false);

  const firstLine = commitMessage.split('\n')[0] || '';
  const headerLength = firstLine.length;
  const isHeaderValid = headerLength > 0 && headerLength <= 72;

  const hasUnstagedOrUntracked = unstagedFiles.length > 0 || untrackedFiles.length > 0;
  const hasAnyChanges = stagedFiles.length > 0 || hasUnstagedOrUntracked;
  const canAmend = repoState ? Boolean(repoState.headCommitSha) : true;
  const effectiveAmend = isAmend && canAmend;

  const canCommit =
    (hasAnyChanges || effectiveAmend) &&
    commitMessage.trim().length > 0 &&
    !isLoading &&
    !isGeneratingCommit;

  const canGenerate =
    (stagedFiles.length > 0 || effectiveAmend) && !isLoading && !isGeneratingCommit;

  // Global hotkeys: Ctrl+Alt+C for AI Commit, Esc for Cancel (Rule 14)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === 'c' || e.key === 'с')) {
        e.preventDefault();
        if (canGenerate) {
          generateAiCommitMessage(projectPath, commitHint);
        }
      } else if (e.key === 'Escape' && isGeneratingCommit) {
        e.preventDefault();
        cancelAiCommitGeneration();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    canGenerate,
    isGeneratingCommit,
    generateAiCommitMessage,
    cancelAiCommitGeneration,
    projectPath,
    commitHint,
  ]);

  const handleCommitSubmit = async () => {
    if (!canCommit) return;
    if (!effectiveAmend && stagedFiles.length === 0 && hasUnstagedOrUntracked) {
      const pathsToStage = [
        ...unstagedFiles.map((f) => f.path),
        ...untrackedFiles.map((f) => f.path),
      ];
      const staged = await stagePaths(pathsToStage, projectPath);
      if (!staged) return;
    }
    await commitChanges(commitMessage, effectiveAmend, projectPath);
    setIsAmend(false);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleCommitSubmit();
    }
  };

  return (
    <div className="border-t border-[#222f3e] p-3 bg-[#141b24] space-y-2.5 shrink-0 select-none">
      {/* Header Bar: Label and 72-char indicator */}
      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-1.5 font-semibold text-[#94a3b8] uppercase tracking-wider">
          <span>Коммит изменений</span>
          {effectiveAmend && (
            <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#9b77f5]/20 text-[#9b77f5] font-normal lowercase">
              amend
            </span>
          )}
        </div>
        <div
          data-testid="commit-header-counter"
          className={`font-mono text-[11px] ${getCounterTone(headerLength, isHeaderValid)}`}
          title={
            headerLength > 72
              ? 'Заголовок превышает 72 символа по стандарту Conventional Commits'
              : 'Длина заголовка первой строки'
          }
        >
          {headerLength} / 72
        </div>
      </div>

      {/* Message Textarea */}
      <div className="relative">
        <textarea
          value={commitMessage}
          onChange={(e) => setCommitMessage(e.target.value)}
          onKeyDown={handleTextareaKeyDown}
          placeholder="Сообщение коммита (Ctrl+Enter для отправки)..."
          rows={3}
          aria-label="Сообщение коммита"
          disabled={isLoading || isGeneratingCommit}
          className="w-full bg-[#0e141c] border border-[#222f3e] rounded p-2 text-xs text-[#e2e8f0] placeholder-[#64748b] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] resize-none font-mono leading-relaxed"
        />
        {isGeneratingCommit && (
          <div className="absolute inset-0 bg-[#0e141c]/70 backdrop-blur-xs rounded flex items-center justify-center gap-2 text-xs text-[#5bf0b8]">
            <Loader2 className="w-4 h-4 animate-spin text-[#5bf0b8]" />
            <span>Qwen 2.5 Coder анализирует diff...</span>
          </div>
        )}
      </div>

      {/* Expandable Hint Field */}
      {showHint && (
        <div className="animate-in fade-in duration-100">
          <input
            type="text"
            value={commitHint}
            onChange={(e) => setCommitHint(e.target.value)}
            placeholder="Контекст или задача (например, #SCR-09 login fix)..."
            aria-label="Подсказка контекста для AI коммита"
            disabled={isLoading || isGeneratingCommit}
            className="w-full bg-[#0e141c] border border-[#222f3e] rounded px-2 py-1 text-xs text-[#e2e8f0] placeholder-[#64748b] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
          />
        </div>
      )}

      {/* Action Controls & Commit Button (Responsive two-tier layout) */}
      <div className="space-y-2 pt-1">
        {/* Secondary controls row */}
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0">
            {isGeneratingCommit ? (
              <button
                type="button"
                onClick={() => cancelAiCommitGeneration()}
                aria-label="Прервать генерацию коммита"
                className="px-2 py-1 bg-[#f87171]/20 hover:bg-[#f87171]/30 text-[#f87171] border border-[#f87171]/40 rounded text-xs transition flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f87171] cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Стоп (Esc)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => generateAiCommitMessage(projectPath, commitHint)}
                disabled={!canGenerate}
                aria-label="Сгенерировать AI коммит"
                title="Сгенерировать сообщение через Qwen 2.5 Coder (Ctrl+Alt+C)"
                className="px-2.5 py-1 bg-[#9b77f5]/20 hover:bg-[#9b77f5]/30 text-[#9b77f5] border border-[#9b77f5]/40 rounded text-xs transition flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#9b77f5] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Commit</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowHint(!showHint)}
              aria-label="Переключить поле подсказки"
              title="Добавить контекстную подсказку к промпту"
              className={`p-1 rounded text-xs transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] cursor-pointer ${
                showHint || commitHint.trim().length > 0
                  ? 'bg-[#5bf0b8]/20 text-[#5bf0b8]'
                  : 'text-[#94a3b8] hover:bg-[#1a2332]'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
            </button>
          </div>

          <label
            title={
              canAmend
                ? 'Объединить с предыдущим коммитом (amend)'
                : 'Amend доступен только после создания первого коммита'
            }
            className="flex items-center gap-1.5 text-[11px] text-[#94a3b8] cursor-pointer select-none shrink-0"
          >
            <input
              type="checkbox"
              checked={effectiveAmend}
              onChange={(e) => setIsAmend(e.target.checked)}
              disabled={isLoading || isGeneratingCommit || !canAmend}
              aria-label="Объединить с предыдущим коммитом (amend)"
              className="rounded bg-[#0e141c] border-[#222f3e] text-[#5bf0b8] focus-visible:ring-1 focus-visible:ring-[#5bf0b8] disabled:opacity-40 disabled:cursor-not-allowed"
            />
            <span>Amend</span>
          </label>
        </div>

        {/* Primary Commit Button: Full-width to prevent clipping on narrow sidebars */}
        <button
          type="button"
          onClick={handleCommitSubmit}
          disabled={!canCommit}
          aria-label="Зафиксировать коммит"
          title={
            stagedFiles.length === 0 && hasUnstagedOrUntracked && !effectiveAmend
              ? 'Зафиксировать все изменения (автоматически подготовит файлы) (Ctrl+Enter)'
              : 'Зафиксировать коммит (Ctrl+Enter)'
          }
          className="w-full py-1.5 px-3 bg-[#5bf0b8] hover:bg-[#48d39f] active:scale-[0.99] text-[#0e141c] font-semibold rounded text-xs transition flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2e8f0] disabled:opacity-40 disabled:cursor-not-allowed shadow-xs cursor-pointer"
        >
          {isLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          )}
          <span>Коммит</span>
        </button>
      </div>
    </div>
  );
};
