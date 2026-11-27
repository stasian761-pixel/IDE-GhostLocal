import { AlertTriangle, Check, CheckCircle2, Download, FileCode, Loader2, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { type ParseCursorrulesResult, useRulesStore } from '../../stores/rulesStore';

interface CursorrulesImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
}

export const CursorrulesImportModal: React.FC<CursorrulesImportModalProps> = ({
  isOpen,
  onClose,
  projectId,
}) => {
  const parseCursorrules = useRulesStore((state) => state.parseCursorrules);
  const createRule = useRulesStore((state) => state.createRule);

  const [filePath, setFilePath] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [parseResult, setParseResult] = useState<ParseCursorrulesResult | null>(null);
  const [selectedRuleIndices, setSelectedRuleIndices] = useState<Set<number>>(new Set());
  const [isImporting, setIsImporting] = useState(false);
  const [importCount, setImportCount] = useState<number | null>(null);

  if (!isOpen) return null;

  const handleParse = async () => {
    setIsLoading(true);
    setParseResult(null);
    setSelectedRuleIndices(new Set());
    setImportCount(null);

    const result = await parseCursorrules(projectId, filePath.trim() ? filePath.trim() : undefined);
    setIsLoading(false);

    if (result) {
      setParseResult(result);
      // Select all by default
      const allIndices = new Set(result.importedRules.map((_, i) => i));
      setSelectedRuleIndices(allIndices);
    }
  };

  const toggleSelectRule = (index: number) => {
    const next = new Set(selectedRuleIndices);
    if (next.has(index)) {
      next.delete(index);
    } else {
      next.add(index);
    }
    setSelectedRuleIndices(next);
  };

  const handleImportSelected = async () => {
    if (!parseResult) return;
    setIsImporting(true);

    let count = 0;
    for (let i = 0; i < parseResult.importedRules.length; i++) {
      if (selectedRuleIndices.has(i)) {
        const rule = parseResult.importedRules[i];
        await createRule(projectId, rule);
        count++;
      }
    }

    setIsImporting(false);
    setImportCount(count);
    setTimeout(() => {
      onClose();
    }, 1500);
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="import-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 w-full h-full border-none m-0"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#1E293B] bg-[#0E141C] text-[#E2E8F0] shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141B24] px-4 py-3">
          <div className="flex items-center gap-2">
            <FileCode className="h-4 w-4 text-[#5BF0B8]" />
            <h2 id="import-modal-title" className="text-sm font-semibold tracking-wide">
              Импорт правил из .cursorrules
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно импорта"
            className="rounded p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#E2E8F0] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
          <p className="text-xs text-[#94A3B8]">
            LocalGhost автоматически распарсит заголовки, списки требований и приоритеты из
            существующего файла конфигурации правил проекта.
          </p>

          <div className="flex gap-2">
            <input
              type="text"
              value={filePath}
              onChange={(e) => setFilePath(e.target.value)}
              placeholder="Путь к файлу (по умолчанию: корень проекта .cursorrules)"
              aria-label="Путь к файлу .cursorrules"
              className="flex-1 rounded bg-[#141B24] border border-[#1E293B] px-3 py-1.5 text-xs text-[#E2E8F0] placeholder-[#64748B] focus:border-[#5BF0B8] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleParse}
              disabled={isLoading}
              aria-label="Распарсить файл правил"
              className="flex items-center gap-1.5 rounded bg-[#5BF0B8] px-3 py-1.5 text-xs font-semibold text-[#0E141C] hover:bg-[#5BF0B8]/90 focus-visible:ring-1 focus-visible:ring-[#5BF0B8] disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Чтение...</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span>Распарсить</span>
                </>
              )}
            </button>
          </div>

          {/* Warnings */}
          {parseResult?.syntaxWarnings && parseResult.syntaxWarnings.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
              <div>
                {parseResult.syntaxWarnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {/* Success summary */}
          {importCount !== null && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Успешно импортировано {importCount} правил! Закрытие окна...</span>
            </div>
          )}

          {/* Parsed list preview */}
          {parseResult && parseResult.importedRules.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                <span>Найдено правил: {parseResult.totalParsed}</span>
                <span className="text-[#5BF0B8]">
                  Выбрано: {selectedRuleIndices.size} из {parseResult.totalParsed}
                </span>
              </div>

              <div className="border border-[#1E293B] rounded-lg overflow-hidden divide-y divide-[#1E293B] max-h-64 overflow-y-auto">
                {parseResult.importedRules.map((rule, idx) => {
                  const isChecked = selectedRuleIndices.has(idx);
                  const ruleKey = rule.ruleCode || rule.title || `imported-rule-${idx}`;
                  return (
                    <label
                      key={ruleKey}
                      className={`flex items-start gap-3 p-2.5 cursor-pointer hover:bg-[#141B24] transition-colors ${
                        isChecked ? 'bg-[#141B24]/50' : 'opacity-60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectRule(idx)}
                        aria-label={`Выбрать правило ${rule.title}`}
                        className="mt-0.5 rounded border-[#334155] bg-[#0E141C] text-[#5BF0B8] focus:ring-[#5BF0B8]"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#E2E8F0] truncate">
                            {rule.title}
                          </span>
                          <span className="text-[10px] rounded px-1.5 py-0.2 bg-[#1E293B] text-[#94A3B8]">
                            {rule.category}
                          </span>
                          <span className="text-[10px] font-mono text-amber-400">
                            {rule.priority}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#94A3B8] line-clamp-2 mt-0.5">
                          {rule.instruction}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[#1E293B] bg-[#141B24] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Отмена импорта"
            className="rounded bg-[#1E293B] px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#2A374A] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={handleImportSelected}
            disabled={!parseResult || selectedRuleIndices.size === 0 || isImporting}
            aria-label="Импортировать выбранные правила"
            className="flex items-center gap-1.5 rounded bg-[#5BF0B8] px-3 py-1.5 text-xs font-semibold text-[#0E141C] hover:bg-[#5BF0B8]/90 focus-visible:ring-1 focus-visible:ring-[#5BF0B8] disabled:opacity-40"
          >
            {isImporting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Импорт в проект...</span>
              </>
            ) : (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>Импортировать ({selectedRuleIndices.size})</span>
              </>
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
};
