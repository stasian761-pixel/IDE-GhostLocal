import { Loader2 } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useRulesStore } from '../../stores/rulesStore';
import { CursorrulesImportModal } from './CursorrulesImportModal';
import { NaturalLanguageRuleModal } from './NaturalLanguageRuleModal';
import { RuleEditorCard } from './RuleEditorCard';
import { RulesSidebarList } from './RulesSidebarList';

interface RulesManagerContainerProps {
  projectId: string;
}

export const RulesManagerContainer: React.FC<RulesManagerContainerProps> = ({ projectId }) => {
  const rules = useRulesStore((state) => state.rules);
  const selectedRuleId = useRulesStore((state) => state.selectedRuleId);
  const fetchRules = useRulesStore((state) => state.fetchRules);
  const exportRulesJson = useRulesStore((state) => state.exportRulesJson);
  const isLoading = useRulesStore((state) => state.isLoading);

  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isNaturalModalOpen, setIsNaturalModalOpen] = useState(false);

  useEffect(() => {
    if (projectId) {
      fetchRules(projectId);
    }
  }, [projectId, fetchRules]);

  const selectedRule = rules.find((r) => r.id === selectedRuleId) || null;

  const handleExport = async () => {
    const path = await exportRulesJson(projectId);
    if (path) {
      toast.success(`Правила сохранены в ${path}`);
    } else {
      toast.error('Ошибка экспорта правил');
    }
  };

  if (isLoading && rules.length === 0) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0E141C] text-[#94A3B8]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-[#5BF0B8]" />
          <p className="text-xs">Загрузка базы правил...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#0E141C]">
      {/* Left List Pane (380px) */}
      <div className="w-96 shrink-0 h-full">
        <RulesSidebarList
          onNewRule={() => setIsNaturalModalOpen(true)}
          onImportClick={() => setIsImportModalOpen(true)}
          onExportClick={handleExport}
        />
      </div>

      {/* Right Detail / Editor Pane */}
      <div className="flex-1 h-full overflow-hidden">
        <RuleEditorCard
          rule={selectedRule}
          onDeleteSuccess={() => {
            toast.info('Правило удалено');
          }}
        />
      </div>

      {/* Human-First Natural Language Rule Modal */}
      <NaturalLanguageRuleModal
        isOpen={isNaturalModalOpen}
        onClose={() => {
          setIsNaturalModalOpen(false);
          fetchRules(projectId);
        }}
        projectId={projectId}
      />

      {/* Import .cursorrules Modal */}
      <CursorrulesImportModal
        isOpen={isImportModalOpen}
        onClose={() => {
          setIsImportModalOpen(false);
          fetchRules(projectId);
        }}
        projectId={projectId}
      />
    </div>
  );
};
