import { Check, GitBranch, Globe, Plus, Search, Trash2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useGitStore } from '../../stores/gitStore';

interface BranchNavigationSidebarProps {
  projectPath?: string | null;
}

export const BranchNavigationSidebar: React.FC<BranchNavigationSidebarProps> = ({
  projectPath,
}) => {
  const branchesList = useGitStore((s) => s.branchesList);
  const checkoutRef = useGitStore((s) => s.checkoutRef);
  const createNewBranch = useGitStore((s) => s.createNewBranch);
  const deleteBranch = useGitStore((s) => s.deleteBranch);
  const isLoading = useGitStore((s) => s.isLoading);

  const [branchFilter, setBranchFilter] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const filteredBranches = branchesList.filter((b) =>
    b.name.toLowerCase().includes(branchFilter.toLowerCase()),
  );

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBranchName.trim()) {
      setCreateError('Имя ветки не может быть пустым');
      return;
    }
    const clean = newBranchName.trim().replace(/\s+/g, '-');
    const success = await createNewBranch(clean, null, projectPath);
    if (success) {
      await checkoutRef(clean, projectPath);
      setNewBranchName('');
      setIsCreating(false);
      setCreateError(null);
    }
  };

  return (
    <div className="w-64 border-r border-[#222f3e] bg-[#141b24] flex flex-col shrink-0 text-xs select-none">
      {/* Header and New Branch Button */}
      <div className="p-3 border-b border-[#222f3e] flex items-center justify-between">
        <span className="font-semibold text-[#94a3b8] uppercase tracking-wider text-[11px]">
          Ветки ({branchesList.length})
        </span>
        <button
          type="button"
          onClick={() => setIsCreating(!isCreating)}
          aria-label="Создать новую ветку"
          title="Создать новую ветку"
          className="p-1 hover:bg-[#1a2332] text-[#94a3b8] hover:text-[#5bf0b8] rounded transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* New Branch Form */}
      {isCreating && (
        <form
          onSubmit={handleCreateSubmit}
          className="p-2 border-b border-[#222f3e] bg-[#0e141c] space-y-1.5"
        >
          <input
            type="text"
            value={newBranchName}
            onChange={(e) => {
              setNewBranchName(e.target.value);
              setCreateError(null);
            }}
            placeholder="feature/new-branch..."
            aria-label="Имя новой ветки"
            className="w-full bg-[#141b24] border border-[#222f3e] rounded px-2 py-1 text-xs text-[#e2e8f0] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
          />
          {createError && <p className="text-[10px] text-[#f87171]">{createError}</p>}
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setIsCreating(false);
                setCreateError(null);
              }}
              className="px-2 py-0.5 text-[11px] text-[#94a3b8] hover:text-[#e2e8f0]"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="px-2.5 py-0.5 bg-[#5bf0b8] hover:bg-[#48d39f] text-[#0e141c] font-semibold rounded text-[11px] transition"
            >
              Создать
            </button>
          </div>
        </form>
      )}

      {/* Filter Input */}
      <div className="p-2 border-b border-[#222f3e]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#64748b] absolute left-2 top-2" />
          <input
            type="text"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            placeholder="Фильтр веток..."
            aria-label="Фильтр веток"
            className="w-full bg-[#0e141c] border border-[#222f3e] rounded pl-7 pr-2 py-1 text-xs text-[#e2e8f0] placeholder-[#64748b] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
          />
        </div>
      </div>

      {/* Branch List */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {filteredBranches.map((branch) => (
          <div
            key={branch.name}
            className={`w-full flex items-center justify-between px-2 py-1.5 rounded transition group ${
              branch.isCurrentHead
                ? 'bg-[#5bf0b8]/15 text-[#5bf0b8] font-medium'
                : 'text-[#e2e8f0] hover:bg-[#1a2332]'
            }`}
          >
            <button
              type="button"
              onClick={() => checkoutRef(branch.name, projectPath)}
              aria-label={`Переключиться на ветку ${branch.name}`}
              className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5bf0b8]"
            >
              {branch.isRemote ? (
                <Globe className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
              ) : (
                <GitBranch className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate text-xs" title={branch.name}>
                {branch.name}
              </span>
            </button>

            <div className="flex items-center gap-1 shrink-0 ml-1">
              {(branch.aheadCount > 0 || branch.behindCount > 0) && (
                <span className="text-[10px] text-[#94a3b8] font-mono">
                  {branch.aheadCount > 0 && `↑${branch.aheadCount}`}
                  {branch.behindCount > 0 && `↓${branch.behindCount}`}
                </span>
              )}
              {branch.isCurrentHead && <Check className="w-3.5 h-3.5 text-[#5bf0b8]" />}
              {!branch.isCurrentHead && !branch.isRemote && (
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    await deleteBranch(branch.name, projectPath);
                  }}
                  aria-label={`Удалить ветку ${branch.name}`}
                  title={`Удалить ветку ${branch.name}`}
                  className="opacity-0 group-hover:opacity-100 p-1 text-[#64748b] hover:text-[#f87171] rounded transition-opacity cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        ))}

        {filteredBranches.length === 0 && (
          <p className="text-center text-xs text-[#64748b] py-4">Ветки не найдены</p>
        )}
      </div>
    </div>
  );
};
