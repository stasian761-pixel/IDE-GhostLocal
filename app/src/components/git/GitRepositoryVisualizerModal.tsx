import { GitBranch, GitCommit, RefreshCw, Search, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo } from 'react';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { BranchNavigationSidebar } from './BranchNavigationSidebar';
import { CommitDetailPanel } from './CommitDetailPanel';
import { CommitGraphCanvas } from './CommitGraphCanvas';

export const GitRepositoryVisualizerModal: React.FC = () => {
  const projectPath = useWorkspaceStore((state) => state.projectPath);

  // Atomic selectors per Rules 06 & 13
  const isFullGraphModalOpen = useGitStore((s) => s.isFullGraphModalOpen);
  const setFullGraphModalOpen = useGitStore((s) => s.setFullGraphModalOpen);
  const graphNodes = useGitStore((s) => s.graphNodes);
  const selectedCommitSha = useGitStore((s) => s.selectedCommitSha);
  const isGraphLoading = useGitStore((s) => s.isGraphLoading);
  const graphSearchQuery = useGitStore((s) => s.graphSearchQuery);
  const setGraphSearchQuery = useGitStore((s) => s.setGraphSearchQuery);
  const loadCommitGraph = useGitStore((s) => s.loadCommitGraph);
  const loadBranches = useGitStore((s) => s.loadBranches);
  const selectCommit = useGitStore((s) => s.selectCommit);

  useEffect(() => {
    if (isFullGraphModalOpen) {
      loadBranches(projectPath);
      loadCommitGraph(projectPath);
    }
  }, [isFullGraphModalOpen, projectPath, loadBranches, loadCommitGraph]);

  // A11y Escape key to close modal (Rule 14)
  useEffect(() => {
    if (!isFullGraphModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFullGraphModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullGraphModalOpen, setFullGraphModalOpen]);

  const filteredNodes = useMemo(() => {
    if (!graphSearchQuery.trim()) return graphNodes;
    const q = graphSearchQuery.toLowerCase();
    return graphNodes.filter(
      (n) =>
        n.summary.toLowerCase().includes(q) ||
        n.shortSha.toLowerCase().includes(q) ||
        n.authorName.toLowerCase().includes(q) ||
        n.branchLabels.some((b) => b.toLowerCase().includes(q)),
    );
  }, [graphNodes, graphSearchQuery]);

  if (!isFullGraphModalOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Визуализатор истории Git"
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) setFullGraphModalOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setFullGraphModalOpen(false);
      }}
      className="fixed inset-0 bg-[#0e141c]/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-150 select-none"
    >
      <div className="bg-[#0e141c] border border-[#222f3e] rounded-xl shadow-2xl w-full max-w-7xl h-[88vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 py-2.5 bg-[#141b24] border-b border-[#222f3e] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-[#5bf0b8]" />
              <h2 className="font-semibold text-sm text-[#e2e8f0]">Визуализатор истории Git</h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#94a3b8]">
              <span className="px-2 py-0.5 rounded bg-[#1a2332] border border-[#222f3e]">
                {graphNodes.length} коммитов
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                loadBranches(projectPath);
                loadCommitGraph(projectPath);
              }}
              disabled={isGraphLoading}
              aria-label="Обновить граф коммитов"
              className="p-1.5 hover:bg-[#1a2332] text-[#94a3b8] hover:text-[#5bf0b8] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
            >
              <RefreshCw
                className={`w-4 h-4 ${isGraphLoading ? 'animate-spin text-[#5bf0b8]' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={() => setFullGraphModalOpen(false)}
              aria-label="Закрыть визуализатор (Esc)"
              className="p-1.5 hover:bg-[#1a2332] text-[#94a3b8] hover:text-[#e2e8f0] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3-Panel Main Layout */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left: Branches & References */}
          <BranchNavigationSidebar projectPath={projectPath} />

          {/* Center: Search & Commit History with Canvas Lane Graph */}
          <div className="flex-1 flex flex-col bg-[#0e141c] overflow-hidden">
            {/* Search Bar */}
            <div className="p-2.5 border-b border-[#222f3e] bg-[#141b24]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#64748b] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={graphSearchQuery}
                  onChange={(e) => setGraphSearchQuery(e.target.value)}
                  placeholder="Поиск по коммитам (сообщение, sha, автор, ветка)..."
                  aria-label="Поиск по истории коммитов"
                  className="w-full bg-[#0e141c] border border-[#222f3e] rounded pl-8 pr-3 py-1.5 text-xs text-[#e2e8f0] placeholder-[#64748b] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
                />
              </div>
            </div>

            {/* Commit Rows List */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#222f3e]/30">
              {filteredNodes.map((node) => {
                const isSelected = selectedCommitSha === node.sha;
                return (
                  <button
                    key={node.sha}
                    type="button"
                    onClick={() => selectCommit(node.sha, projectPath)}
                    aria-label={`Выбрать коммит ${node.shortSha}`}
                    className={`w-full flex items-center px-3 py-1 text-left text-xs transition group focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8] ${
                      isSelected ? 'bg-[#1a2332] border-l-2 border-[#5bf0b8]' : 'hover:bg-[#141b24]'
                    }`}
                  >
                    {/* Visual Lane Graph Column */}
                    <div className="mr-3 shrink-0 flex items-center">
                      <CommitGraphCanvas
                        laneIndex={node.laneIndex}
                        passesThrough={node.passesThrough}
                        isHead={node.isHead}
                        rowHeight={32}
                      />
                    </div>

                    {/* Commit SHA */}
                    <span className="font-mono text-[11px] text-[#5bf0b8] w-16 shrink-0">
                      {node.shortSha}
                    </span>

                    {/* Branch and Tag Badges */}
                    <div className="flex items-center gap-1 mr-2 shrink-0">
                      {node.branchLabels.map((branch) => (
                        <span
                          key={branch}
                          className="px-1.5 py-0.5 rounded text-[10px] bg-[#9b77f5]/20 text-[#9b77f5] border border-[#9b77f5]/40 font-mono"
                        >
                          {branch}
                        </span>
                      ))}
                      {node.tagLabels.map((tag) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0.5 rounded text-[10px] bg-[#f59e0b]/20 text-[#f59e0b] border border-[#f59e0b]/40 font-mono"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>

                    {/* Message Summary */}
                    <span className="truncate flex-1 text-[#e2e8f0] mr-3 font-medium">
                      {node.summary}
                    </span>

                    {/* Author & Date */}
                    <div className="flex items-center gap-3 shrink-0 text-[#94a3b8] text-[11px]">
                      <span className="truncate max-w-[120px]">{node.authorName}</span>
                      <span className="font-mono text-[10px] text-[#64748b]">
                        {new Date(node.authorTimestamp * 1000).toLocaleDateString('ru-RU')}
                      </span>
                    </div>
                  </button>
                );
              })}

              {filteredNodes.length === 0 && (
                <div className="flex flex-col items-center justify-center h-48 text-[#64748b] text-xs">
                  <GitCommit className="w-8 h-8 mb-2 opacity-40" />
                  <p>Коммиты не найдены</p>
                </div>
              )}
            </div>
          </div>

          {/* Right: Selected Commit Details Inspector */}
          <CommitDetailPanel projectPath={projectPath} />
        </div>
      </div>
    </div>
  );
};
