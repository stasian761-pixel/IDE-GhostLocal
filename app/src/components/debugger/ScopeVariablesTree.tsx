import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';
import type React from 'react';
import { memo, useCallback, useState } from 'react';
import type { DapVariable } from '../../core/ipc/types';
import { useDebuggerStore } from '../../stores/debuggerStore';

interface ScopeVariablesTreeProps {
  projectId: string;
}

interface VariableRowProps {
  projectId: string;
  variable: DapVariable;
  depth: number;
}

const VariableRow: React.FC<VariableRowProps> = memo(({ projectId, variable, depth }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const loadVariables = useDebuggerStore((s) => s.loadVariables);
  const childVars = useDebuggerStore((s) =>
    variable.variablesReference > 0 ? s.variablesByRef[variable.variablesReference] : undefined,
  );

  const handleToggle = useCallback(async () => {
    if (variable.variablesReference <= 0) return;
    if (!isExpanded && !childVars) {
      await loadVariables(projectId, variable.variablesReference);
    }
    setIsExpanded((prev) => !prev);
  }, [isExpanded, childVars, variable.variablesReference, projectId, loadVariables]);

  const handleCopy = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      navigator.clipboard?.writeText(variable.value);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 1500);
    },
    [variable.value],
  );

  const hasChildren = variable.variablesReference > 0;
  const isNumber = variable.varType === 'number';
  const isString = variable.varType === 'string';
  const isBool = variable.varType === 'boolean';

  return (
    <div className="flex flex-col">
      <div
        role="treeitem"
        tabIndex={hasChildren ? 0 : undefined}
        aria-expanded={hasChildren ? isExpanded : undefined}
        onClick={handleToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleToggle();
          }
        }}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        className={`flex items-center justify-between py-1 px-1.5 rounded hover:bg-[#1E293B]/60 text-xs font-mono transition-colors group ${
          hasChildren ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {hasChildren ? (
            <span className="text-[#8A9EB5] group-hover:text-[#5BF0B8]">
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </span>
          ) : (
            <span className="w-3.5 h-3.5" />
          )}
          <span
            className="text-[#E3EDF7] font-semibold truncate max-w-[110px]"
            title={variable.name}
          >
            {variable.name}:
          </span>
          <span
            className={`truncate max-w-[130px] ${
              isNumber
                ? 'text-[#9B77F5]'
                : isString
                  ? 'text-[#5BF0B8]'
                  : isBool
                    ? 'text-[#FACC15]'
                    : 'text-[#8A9EB5]'
            }`}
            title={variable.value}
          >
            {variable.value}
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Скопировать значение ${variable.name}`}
          className="opacity-0 group-hover:opacity-100 p-1 text-[#8A9EB5] hover:text-[#5BF0B8] rounded transition-opacity"
        >
          {isCopied ? <Check className="w-3 h-3 text-[#5BF0B8]" /> : <Copy className="w-3 h-3" />}
        </button>
      </div>

      {hasChildren && isExpanded && childVars && (
        <div role="group" className="flex flex-col">
          {childVars.map((child) => (
            <VariableRow
              key={`${variable.name}-${child.name}`}
              projectId={projectId}
              variable={child}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
});

VariableRow.displayName = 'VariableRow';

export const ScopeVariablesTree: React.FC<ScopeVariablesTreeProps> = ({ projectId }) => {
  const scopes = useDebuggerStore((s) => s.scopes);
  const variablesByRef = useDebuggerStore((s) => s.variablesByRef);
  const [activeScopeIndex, setActiveScopeIndex] = useState(0);

  if (scopes.length === 0) {
    return (
      <div className="p-3 text-center text-xs text-[#8A9EB5] bg-[#161F2E]/30 border border-dashed border-[#2D3F58] rounded-lg">
        Переменные недоступны (нет активной паузы).
      </div>
    );
  }

  const currentScope = scopes[activeScopeIndex] || scopes[0];
  const vars = variablesByRef[currentScope.variablesReference] || [];

  return (
    <div className="flex flex-col gap-2">
      {/* Scope Selector Tabs */}
      <div className="flex items-center gap-1 border-b border-[#2D3F58]/60 pb-1">
        {scopes.map((scope, idx) => (
          <button
            key={scope.name}
            type="button"
            onClick={() => setActiveScopeIndex(idx)}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
              activeScopeIndex === idx
                ? 'bg-[#5BF0B8]/20 text-[#5BF0B8] border border-[#5BF0B8]/40'
                : 'text-[#8A9EB5] hover:text-[#E3EDF7] hover:bg-[#1E293B]/40'
            }`}
          >
            {scope.name}
          </button>
        ))}
      </div>

      {/* Variables List */}
      <div
        role="tree"
        aria-label="Дерево переменных"
        className="flex flex-col max-h-[220px] overflow-y-auto pr-1"
      >
        {vars.length === 0 ? (
          <div className="p-2 text-xs text-[#8A9EB5] italic">Скоуп пуст</div>
        ) : (
          vars.map((v) => <VariableRow key={v.name} projectId={projectId} variable={v} depth={0} />)
        )}
      </div>
    </div>
  );
};
