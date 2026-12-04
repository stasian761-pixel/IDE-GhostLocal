import { Brain, Check, Copy, FileCode, Loader2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useGitStore } from '../../stores/gitStore';

interface CommitDetailPanelProps {
  projectPath?: string | null;
}

export const CommitDetailPanel: React.FC<CommitDetailPanelProps> = ({ projectPath }) => {
  const selectedDetails = useGitStore((s) => s.selectedCommitDetails);
  const aiExplanation = useGitStore((s) => s.aiExplanation);
  const isExplaining = useGitStore((s) => s.isExplaining);
  const explainCommitWithAi = useGitStore((s) => s.explainCommitWithAi);

  const [copied, setCopied] = useState(false);

  if (!selectedDetails) {
    return (
      <div className="w-80 border-l border-[#222f3e] bg-[#141b24] p-4 flex flex-col items-center justify-center text-center text-[#64748b] shrink-0 text-xs select-none">
        <FileCode className="w-10 h-10 mb-2 opacity-40" />
        <p className="text-sm font-medium text-[#94a3b8] mb-1">Детали коммита</p>
        <p className="text-xs text-[#64748b]">Выберите ревизию в графе для просмотра изменений</p>
      </div>
    );
  }

  const handleCopySha = () => {
    navigator.clipboard.writeText(selectedDetails.sha);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleExplain = () => {
    explainCommitWithAi(selectedDetails.sha, projectPath);
  };

  const dateStr = new Date(selectedDetails.timestamp * 1000).toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="w-80 border-l border-[#222f3e] bg-[#141b24] flex flex-col shrink-0 text-xs overflow-hidden select-none">
      {/* Commit Meta Header */}
      <div className="p-3 border-b border-[#222f3e] space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-xs text-[#5bf0b8] font-bold">
            {selectedDetails.sha.slice(0, 7)}
          </span>
          <button
            type="button"
            onClick={handleCopySha}
            aria-label="Скопировать полный SHA"
            className="flex items-center gap-1 text-[11px] text-[#94a3b8] hover:text-[#e2e8f0] px-1.5 py-0.5 rounded hover:bg-[#1a2332]"
          >
            {copied ? <Check className="w-3 h-3 text-[#5bf0b8]" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Скопировано' : 'SHA'}</span>
          </button>
        </div>

        <div className="text-[11px] text-[#94a3b8] space-y-0.5">
          <p className="truncate text-[#e2e8f0] font-medium">{selectedDetails.author}</p>
          <p className="text-[10px] text-[#64748b]">{dateStr}</p>
        </div>
      </div>

      {/* Message and AI summary */}
      <div className="p-3 border-b border-[#222f3e] space-y-2.5 max-h-56 overflow-y-auto">
        <p className="font-mono text-xs text-[#e2e8f0] whitespace-pre-wrap leading-relaxed">
          {selectedDetails.message}
        </p>

        {/* AI Explanation Action */}
        <div className="pt-1">
          {isExplaining ? (
            <div className="flex items-center gap-2 p-2 rounded bg-[#9b77f5]/10 border border-[#9b77f5]/30 text-[#9b77f5] text-[11px]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Qwen 2.5 Coder анализирует коммит...</span>
            </div>
          ) : aiExplanation ? (
            <div className="p-2.5 rounded bg-[#9b77f5]/10 border border-[#9b77f5]/30 text-[#e2e8f0] text-[11px] leading-relaxed space-y-1">
              <div className="flex items-center gap-1.5 text-[#9b77f5] font-semibold text-[10px] uppercase tracking-wider">
                <Brain className="w-3.5 h-3.5" />
                <span>AI Анализ</span>
              </div>
              <p className="whitespace-pre-wrap">{aiExplanation}</p>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleExplain}
              aria-label="Получить AI объяснение коммита"
              className="w-full py-1.5 px-2 bg-[#9b77f5]/20 hover:bg-[#9b77f5]/30 text-[#9b77f5] border border-[#9b77f5]/40 rounded text-[11px] font-medium transition flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#9b77f5]"
            >
              <Brain className="w-3.5 h-3.5" />
              <span>AI Объяснение коммита</span>
            </button>
          )}
        </div>
      </div>

      {/* Changed Files List Header */}
      <div className="px-3 py-2 border-b border-[#222f3e] flex items-center justify-between text-[11px]">
        <span className="font-semibold text-[#94a3b8] uppercase tracking-wider">
          Файлы ({selectedDetails.files.length})
        </span>
        <span className="font-mono text-[10px] text-[#94a3b8]">
          <span className="text-[#5bf0b8]">+{selectedDetails.stats[0]}</span>{' '}
          <span className="text-[#f87171]">-{selectedDetails.stats[1]}</span>
        </span>
      </div>

      {/* Changed Files Scrollable List */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {selectedDetails.files.map((file) => (
          <div
            key={file.path}
            className="flex items-center justify-between px-2 py-1 rounded hover:bg-[#1a2332] text-xs transition"
          >
            <span className="truncate text-[#e2e8f0] font-mono text-[11px]" title={file.path}>
              {file.path}
            </span>
            <span
              className={`text-[10px] font-mono px-1 rounded uppercase ${
                file.status === 'added'
                  ? 'text-[#5bf0b8]'
                  : file.status === 'deleted'
                    ? 'text-[#f87171]'
                    : 'text-[#f59e0b]'
              }`}
            >
              {file.status[0]}
            </span>
          </div>
        ))}

        {selectedDetails.files.length === 0 && (
          <p className="text-center text-xs text-[#64748b] py-4">Нет изменений в файлах</p>
        )}
      </div>
    </div>
  );
};
