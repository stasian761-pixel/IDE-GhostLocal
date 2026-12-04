import {
  BookOpen,
  Bot,
  ChevronDown,
  ChevronRight,
  Filter,
  Layers,
  Plus,
  Search,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useCustomizationsStore } from '../../stores/customizationsStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { CreateSkillModal } from './CreateSkillModal';
import { CustomizationFileViewerModal } from './CustomizationFileViewerModal';

interface CustomizationsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CustomizationsModal: React.FC<CustomizationsModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'installed' | 'marketplace'>('installed');
  const [pluginsExpanded, setPluginsExpanded] = useState(true);
  const [skillsExpanded, setSkillsExpanded] = useState(true);
  const [agentsExpanded, setAgentsExpanded] = useState(true);
  const [mcpExpanded, setMcpExpanded] = useState(false);
  const [isCreateSkillOpen, setIsCreateSkillOpen] = useState(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);

  const registry = useCustomizationsStore((state) => state.registry);
  const fetchCustomizations = useCustomizationsStore((state) => state.fetchCustomizations);
  const readFileContent = useCustomizationsStore((state) => state.readFileContent);
  const searchQuery = useCustomizationsStore((state) => state.searchQuery);
  const setSearchQuery = useCustomizationsStore((state) => state.setSearchQuery);
  const scopeFilter = useCustomizationsStore((state) => state.scopeFilter);
  const setScopeFilter = useCustomizationsStore((state) => state.setScopeFilter);
  const projectPath = useWorkspaceStore((state) => state.projectPath);

  useEffect(() => {
    if (isOpen) {
      fetchCustomizations(projectPath || undefined);
    }
  }, [isOpen, projectPath, fetchCustomizations]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Filter skills and rules based on search and scope
  const filteredSkillsAndRules = useMemo(() => {
    if (!registry?.skills_and_rules) return [];
    const q = searchQuery.toLowerCase().trim();
    return registry.skills_and_rules.filter((item) => {
      const matchesScope = scopeFilter === 'all' || item.scope === scopeFilter;
      if (!matchesScope) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.command.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q)
      );
    });
  }, [registry, searchQuery, scopeFilter]);

  // Filter custom agents based on search
  const filteredAgents = useMemo(() => {
    if (!registry?.custom_agents) return [];
    const q = searchQuery.toLowerCase().trim();
    return registry.custom_agents.filter((item) => {
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q)
      );
    });
  }, [registry, searchQuery]);

  if (!isOpen) return null;

  const totalSkillsAndRulesCount = registry?.skills_and_rules.length ?? 0;
  const customAgentsCount = registry?.custom_agents.length ?? 0;

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="customizations-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 w-full h-full border-none m-0"
    >
      <div className="w-full max-w-4xl h-[88vh] rounded-2xl border border-[#1E293B] bg-[#0E141C] text-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Top Header Bar matching Antigravity Screenshot 1 */}
        <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-6 py-3.5">
          <h1 id="customizations-modal-title" className="text-base font-semibold text-[#E2E8F0]">
            Customizations
          </h1>

          <div className="flex items-center gap-4">
            {/* Segmented control: Marketplace / Installed */}
            <div className="flex items-center rounded-lg bg-[#0E141C] p-0.5 border border-[#1E293B] text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('marketplace')}
                className={`rounded-md px-3 py-1 font-medium transition-colors cursor-pointer ${
                  activeTab === 'marketplace'
                    ? 'bg-[#1E293B] text-[#5BF0B8] shadow-sm'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                Marketplace
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('installed')}
                className={`rounded-md px-3 py-1 font-medium transition-colors cursor-pointer ${
                  activeTab === 'installed'
                    ? 'bg-[#1E293B] text-[#5BF0B8] shadow-sm'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                Installed
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть окно"
              className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Search Bar matching Screenshot 1 */}
        <div className="border-b border-[#1E293B]/60 bg-[#0E141C] px-6 py-3">
          <div className="flex items-center rounded-xl border border-[#1E293B] bg-[#141B24] px-3 py-2 focus-within:border-[#5BF0B8] transition-colors">
            <Search className="h-4 w-4 text-[#64748B] shrink-0 mr-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customizations..."
              className="w-full bg-transparent text-xs text-[#E2E8F0] placeholder-[#64748B] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-[#64748B] hover:text-[#E2E8F0] p-0.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5 text-xs select-text">
          {activeTab === 'installed' ? (
            <>
              {/* Find in marketplace banner */}
              <div className="rounded-xl border border-[#1E293B] bg-[#141B24]/50 p-4 text-center">
                <p className="text-xs text-[#94A3B8] mb-2">
                  Find skills, agents, and more in the Marketplace.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('marketplace')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#0E141C] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] hover:border-[#5BF0B8]/40 hover:text-[#5BF0B8] transition-colors cursor-pointer shadow-sm"
                >
                  <Layers className="h-3.5 w-3.5 text-[#5BF0B8]" />
                  <span>Browse the Marketplace</span>
                </button>
              </div>

              {/* Section 1: Plugins with "+ Create" Button (Screenshot 2) */}
              <div className="rounded-xl border border-[#1E293B] bg-[#141B24]/30 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 bg-[#141B24]/80">
                  <button
                    type="button"
                    onClick={() => setPluginsExpanded(!pluginsExpanded)}
                    className="flex items-center gap-2 font-medium text-[#E2E8F0] hover:text-[#5BF0B8] transition-colors cursor-pointer"
                  >
                    {pluginsExpanded ? (
                      <ChevronDown className="h-4 w-4 text-[#64748B]" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#64748B]" />
                    )}
                    <span>Plugins</span>
                    <span className="text-[11px] text-[#64748B] font-mono">
                      {registry?.plugins_count ?? 0}
                    </span>
                  </button>

                  {/* Red highlighted "+ Create" button from Screenshot 2 */}
                  <button
                    type="button"
                    onClick={() => setIsCreateSkillOpen(true)}
                    className="flex items-center gap-1 rounded-lg border border-[#5BF0B8]/40 bg-[#5BF0B8]/10 px-3 py-1 text-xs font-semibold text-[#5BF0B8] hover:bg-[#5BF0B8] hover:text-[#0E141C] transition-all cursor-pointer shadow-sm"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>+ Create</span>
                  </button>
                </div>
              </div>

              {/* Section 2: Skills & Rules (Screenshot 1) */}
              <div className="rounded-xl border border-[#1E293B] bg-[#141B24]/30 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 bg-[#141B24]/80 border-b border-[#1E293B]/60">
                  <button
                    type="button"
                    onClick={() => setSkillsExpanded(!skillsExpanded)}
                    className="flex items-center gap-2 font-medium text-[#E2E8F0] hover:text-[#5BF0B8] transition-colors cursor-pointer"
                  >
                    {skillsExpanded ? (
                      <ChevronDown className="h-4 w-4 text-[#64748B]" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#64748B]" />
                    )}
                    <span>Skills & Rules</span>
                    <span className="rounded-full bg-[#1E293B] px-2 py-0.5 text-[10px] text-[#94A3B8] font-mono">
                      {totalSkillsAndRulesCount}
                    </span>
                  </button>

                  {/* Filter by scope menu */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setFilterMenuOpen(!filterMenuOpen)}
                      className="flex items-center gap-1.5 rounded px-2 py-1 text-[11px] text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1E293B] transition-colors cursor-pointer"
                    >
                      <Filter className="h-3 w-3" />
                      <span>{scopeFilter === 'all' ? 'All' : scopeFilter}</span>
                    </button>

                    {filterMenuOpen && (
                      <div className="absolute right-0 top-full mt-1 w-32 rounded-lg border border-[#1E293B] bg-[#141B24] p-1 shadow-xl z-30 flex flex-col gap-0.5">
                        {(['all', 'Built In', 'Workspace', 'Global'] as const).map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                              setScopeFilter(s);
                              setFilterMenuOpen(false);
                            }}
                            className={`rounded px-2 py-1 text-left text-xs transition-colors cursor-pointer ${
                              scopeFilter === s
                                ? 'bg-[#1E293B] text-[#5BF0B8]'
                                : 'text-[#94A3B8] hover:bg-[#1E293B]/50 hover:text-[#E2E8F0]'
                            }`}
                          >
                            {s === 'all' ? 'All' : s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {skillsExpanded && (
                  <div className="divide-y divide-[#1E293B]/50">
                    {filteredSkillsAndRules.length === 0 ? (
                      <div className="p-4 text-center text-xs text-[#64748B]">
                        Нет правил или навыков, соответствующих поиску.
                      </div>
                    ) : (
                      filteredSkillsAndRules.map((item) => (
                        <div
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => readFileContent(item.path)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              readFileContent(item.path);
                            }
                          }}
                          className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#1E293B]/40 transition-colors cursor-pointer group"
                        >
                          {/* Command / Name */}
                          <div className="w-56 shrink-0 flex items-center gap-2 overflow-hidden">
                            {item.kind === 'skill' ? (
                              <Terminal className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
                            ) : (
                              <BookOpen className="h-3.5 w-3.5 text-[#9B77F5] shrink-0" />
                            )}
                            <span className="font-mono text-xs text-[#E2E8F0] group-hover:text-[#5BF0B8] truncate">
                              {item.command}
                            </span>
                          </div>

                          {/* Scope Badge */}
                          <div className="shrink-0">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                                item.scope === 'Workspace'
                                  ? 'bg-[#0E2A20] text-[#5BF0B8] border border-[#5BF0B8]/30'
                                  : item.scope === 'Global'
                                    ? 'bg-[#261B40] text-[#9B77F5] border border-[#9B77F5]/30'
                                    : 'bg-[#1E293B] text-[#94A3B8]'
                              }`}
                            >
                              {item.scope}
                            </span>
                          </div>

                          {/* Description */}
                          <div className="flex-1 text-xs text-[#94A3B8] truncate">
                            {item.description}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Section 3: Custom Agents (Screenshot 1) */}
              <div className="rounded-xl border border-[#1E293B] bg-[#141B24]/30 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 bg-[#141B24]/80 border-b border-[#1E293B]/60">
                  <button
                    type="button"
                    onClick={() => setAgentsExpanded(!agentsExpanded)}
                    className="flex items-center gap-2 font-medium text-[#E2E8F0] hover:text-[#5BF0B8] transition-colors cursor-pointer"
                  >
                    {agentsExpanded ? (
                      <ChevronDown className="h-4 w-4 text-[#64748B]" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#64748B]" />
                    )}
                    <span>Custom Agents</span>
                    <span className="rounded-full bg-[#1E293B] px-2 py-0.5 text-[10px] text-[#94A3B8] font-mono">
                      {customAgentsCount}
                    </span>
                  </button>
                </div>

                {agentsExpanded && (
                  <div className="divide-y divide-[#1E293B]/50">
                    {filteredAgents.length === 0 ? (
                      <div className="p-4 text-center text-xs text-[#64748B]">
                        No custom agents yet.
                      </div>
                    ) : (
                      filteredAgents.map((agent) => (
                        <div
                          key={agent.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => readFileContent(agent.path)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              readFileContent(agent.path);
                            }
                          }}
                          className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#1E293B]/40 transition-colors cursor-pointer group"
                        >
                          <div className="w-56 shrink-0 flex items-center gap-2 overflow-hidden">
                            <Bot className="h-3.5 w-3.5 text-[#38BDF8] shrink-0" />
                            <span className="font-mono text-xs text-[#E2E8F0] group-hover:text-[#38BDF8] truncate">
                              {agent.name}
                            </span>
                          </div>

                          <div className="shrink-0">
                            <span className="rounded-md bg-[#1E293B] px-1.5 py-0.5 text-[10px] text-[#38BDF8] border border-[#38BDF8]/30">
                              Agent
                            </span>
                          </div>

                          <div className="flex-1 text-xs text-[#94A3B8] truncate">
                            {agent.description}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Section 4: MCP Servers (Screenshot 1) */}
              <div className="rounded-xl border border-[#1E293B] bg-[#141B24]/30 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setMcpExpanded(!mcpExpanded)}
                  className="flex items-center justify-between w-full px-4 py-2.5 bg-[#141B24]/80 text-left font-medium text-[#E2E8F0] hover:text-[#5BF0B8] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    {mcpExpanded ? (
                      <ChevronDown className="h-4 w-4 text-[#64748B]" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#64748B]" />
                    )}
                    <span>MCP Servers</span>
                    <span className="text-[11px] text-[#64748B] font-mono">0</span>
                  </div>
                </button>

                {mcpExpanded && (
                  <div className="p-4 text-center text-xs text-[#64748B]">
                    Локальные MCP серверы подключаются через stdio (Регламент-01 Air-Gapped Shield).
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Marketplace Tab matching Antigravity Catalog */
            <div className="space-y-4">
              <div className="rounded-xl border border-[#1E293B] bg-[#141B24]/60 p-4">
                <div className="flex items-center gap-2 text-[#5BF0B8] mb-1">
                  <Sparkles className="h-4 w-4" />
                  <span className="font-semibold text-sm">
                    Каталог навыков и плагинов LocalGhost
                  </span>
                </div>
                <p className="text-xs text-[#94A3B8]">
                  Все плагины и скиллы работают 100% Offline-First без передачи данных во внешнюю
                  сеть.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  {
                    id: 'mcp-debugger',
                    name: 'DAP Debugger',
                    desc: 'Debug Adapter Protocol для GDB, LLDB и Node.js с инспекцией Scope Ghost Values.',
                    badge: 'Installed',
                  },
                  {
                    id: 'git2-engine',
                    name: 'Git2 Native Engine',
                    desc: 'Атомарный стейджинг ханков, построение графа коммитов libgit2 и Pre-Commit Shield.',
                    badge: 'Installed',
                  },
                  {
                    id: 'tree-sitter-rag',
                    name: 'Tree-Sitter Semantic RAG',
                    desc: 'AST-разбор функций и классов, векторные эмбеддинги nomic-embed на CPU и KNN поиск.',
                    badge: 'Installed',
                  },
                  {
                    id: 'mutation-testing',
                    name: 'Mutation Testing',
                    desc: 'Стресс-тестирование автотестов мутациями кода (Zero Fake Tests, Score >= 80%).',
                    badge: 'Installed',
                  },
                ].map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[#1E293B] bg-[#141B24] p-3 flex flex-col justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#E2E8F0]">{item.name}</span>
                        <span className="rounded bg-[#0E2A20] px-1.5 py-0.5 text-[10px] text-[#5BF0B8] border border-[#5BF0B8]/30">
                          {item.badge}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Detail Markdown Viewer Modal (Screenshot 3) */}
      <CustomizationFileViewerModal />

      {/* Create Skill Form Modal (Screenshot 2) */}
      <CreateSkillModal isOpen={isCreateSkillOpen} onClose={() => setIsCreateSkillOpen(false)} />
    </dialog>
  );
};
