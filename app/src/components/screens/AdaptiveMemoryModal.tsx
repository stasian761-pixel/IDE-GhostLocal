import {
  AlertTriangle,
  BookOpen,
  Brain,
  Cpu,
  Database,
  History,
  Sliders,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useRagInspectorStore } from '../../stores/ragInspectorStore';
import { useRulesStore } from '../../stores/rulesStore';
import { EpisodicMemoryChronicleTab } from '../memory/EpisodicMemoryChronicleTab';
import { RagInspectorTab } from '../memory/RagInspectorTab';
import { RulesManagerContainer } from '../memory/RulesManagerContainer';
import { VectorIndexStatusTab } from '../memory/VectorIndexStatusTab';

export type AdaptiveMemoryTabType = 'rules' | 'vector' | 'rag' | 'chronicle';

interface AdaptiveMemoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  initialTab?: AdaptiveMemoryTabType;
}

export const AdaptiveMemoryModal: React.FC<AdaptiveMemoryModalProps> = ({
  isOpen,
  onClose,
  projectId,
  initialTab = 'rules',
}) => {
  const [activeTab, setActiveTab] = useState<AdaptiveMemoryTabType>(initialTab);
  const rulesCount = useRulesStore((state) => state.rules.length);
  const ruleConflicts = useRagInspectorStore((state) => state.ruleConflicts);
  const unresolvedConflictsCount = ruleConflicts.filter((c) => !c.resolved).length;

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="adaptive-memory-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 w-full h-full border-none m-0"
    >
      <div className="w-full max-w-6xl h-[90vh] rounded-xl border border-[#1E293B] bg-[#0E141C] text-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <Brain className="h-5 w-5 text-[#9B77F5]" />
            <h1 id="adaptive-memory-title" className="text-sm font-semibold tracking-wide">
              БАЗА ЗНАНИЙ И АДАПТИВНАЯ ПАМЯТЬ{' '}
              <span className="text-[#5BF0B8] text-xs font-mono ml-2">
                (Active Adaptive Memory)
              </span>
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[11px] text-[#94A3B8] font-mono">
              Проект: <span className="text-[#E2E8F0]">{projectId}</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть экран базы знаний"
              className="rounded p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tab Switcher Bar */}
        <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141B24]/60 px-4 text-xs">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('rules')}
              aria-label="Вкладка: Правила и привычки"
              className={`flex items-center gap-2 px-3 py-2 border-b-2 font-medium transition-all ${
                activeTab === 'rules'
                  ? 'border-[#5BF0B8] text-[#5BF0B8] bg-[#0E141C]/40'
                  : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1E293B]/40'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Правила и привычки (@rules)</span>
              {rulesCount > 0 && (
                <span className="rounded-full bg-[#1E293B] px-1.5 py-0.2 text-[10px] text-[#5BF0B8]">
                  {rulesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('vector')}
              aria-label="Вкладка: Векторный AST-индекс"
              className={`flex items-center gap-2 px-3 py-2 border-b-2 font-medium transition-all ${
                activeTab === 'vector'
                  ? 'border-[#5BF0B8] text-[#5BF0B8] bg-[#0E141C]/40'
                  : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1E293B]/40'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              <span>Векторный AST-индекс</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('rag')}
              aria-label="Вкладка: RAG-инспектор и токены"
              className={`flex items-center gap-2 px-3 py-2 border-b-2 font-medium transition-all ${
                activeTab === 'rag'
                  ? 'border-[#5BF0B8] text-[#5BF0B8] bg-[#0E141C]/40'
                  : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1E293B]/40'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>RAG-инспектор и токены</span>
              {unresolvedConflictsCount > 0 && (
                <span className="flex items-center gap-0.5 rounded-full bg-[#F59E0B] px-1.5 py-0.2 text-[10px] font-bold text-[#0E141C]">
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {unresolvedConflictsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('chronicle')}
              aria-label="Вкладка: Журнал автообучения"
              className={`flex items-center gap-2 px-3 py-2 border-b-2 font-medium transition-all ${
                activeTab === 'chronicle'
                  ? 'border-[#5BF0B8] text-[#5BF0B8] bg-[#0E141C]/40'
                  : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#1E293B]/40'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Журнал автообучения</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
            <span className="flex items-center gap-1">
              <Cpu className="h-3 w-3 text-[#5BF0B8]" />
              <span>Xeon AVX2: nomic-embed 768d (0 MB VRAM)</span>
            </span>
          </div>
        </div>

        {/* Tab Content Pane */}
        <div className="flex-1 overflow-hidden">
          {activeTab === 'rules' && <RulesManagerContainer projectId={projectId} />}
          {activeTab === 'vector' && <VectorIndexStatusTab projectId={projectId} />}
          {activeTab === 'rag' && <RagInspectorTab projectId={projectId} />}
          {activeTab === 'chronicle' && <EpisodicMemoryChronicleTab projectId={projectId} />}
        </div>
      </div>
    </dialog>
  );
};
