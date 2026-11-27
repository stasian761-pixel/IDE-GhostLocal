import { Code2, FileCode, FileJson, FileText, MessageSquare, Plus, X } from 'lucide-react';
import type React from 'react';
import type { EditorTab } from '../../core/ipc/types';
import { useWorkspaceStore } from '../../stores/workspaceStore';

interface EditorTabsBarProps {
  tabs: EditorTab[];
  activeTabId: string | null;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tab: EditorTab) => void;
  onCloseOtherTabs?: (tabId: string) => void;
  onCloseSavedTabs?: () => void;
}

export const getFileIcon = (fileName: string, tabType?: string) => {
  if (tabType === 'side-question') {
    return <MessageSquare className="h-3.5 w-3.5 text-[#9B77F5] shrink-0" />;
  }
  const ext = fileName.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'ts':
    case 'tsx':
    case 'js':
    case 'jsx':
      return <FileCode className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />;
    case 'rs':
      return <Code2 className="h-3.5 w-3.5 text-[#F6AD55] shrink-0" />;
    case 'json':
      return <FileJson className="h-3.5 w-3.5 text-[#38BDF8] shrink-0" />;
    case 'md':
      return <FileText className="h-3.5 w-3.5 text-[#9B77F5] shrink-0" />;
    default:
      return <FileText className="h-3.5 w-3.5 text-[#94A3B8] shrink-0" />;
  }
};

export const EditorTabsBar: React.FC<EditorTabsBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseSavedTabs,
}) => {
  if (tabs.length === 0) return null;

  return (
    <div
      role="tablist"
      aria-label="Открытые файлы"
      className="flex h-9 w-full items-center border-b border-[#1E293B] bg-[#0E141C] overflow-x-auto no-scrollbar select-none"
    >
      <div className="flex flex-1 items-center h-full">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              onClick={() => onSelectTab(tab.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectTab(tab.id);
                } else if (e.key === 'Delete' || (e.ctrlKey && e.key === 'w')) {
                  e.preventDefault();
                  onCloseTab(tab);
                }
              }}
              className={`group relative flex h-full items-center gap-2 border-r border-[#1E293B] px-3 text-xs transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
                isActive
                  ? 'bg-[#141B24] text-[#E2E8F0] border-t-2 border-t-[#5BF0B8]'
                  : 'bg-[#0E141C] text-[#94A3B8] hover:bg-[#141B24]/60 hover:text-[#E2E8F0]'
              }`}
            >
              {getFileIcon(tab.fileName, tab.tabType)}
              <span className="max-w-[140px] truncate font-mono text-[11px]">{tab.fileName}</span>

              {tab.tabType === 'side-question' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    useWorkspaceStore.getState().openSideQuestion();
                  }}
                  aria-label="Новый вопрос агенту"
                  title="Новый вопрос агенту"
                  className="flex h-3.5 w-3.5 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#5BF0B8] transition-colors"
                >
                  <Plus className="h-3 w-3" />
                </button>
              )}

              {/* Dirty Marker or Close Button */}
              <div className="flex items-center ml-1">
                {tab.isDirty && (
                  <span
                    title="Несохраненные изменения"
                    className="h-2 w-2 rounded-full bg-[#5BF0B8] group-hover:hidden"
                  />
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab);
                  }}
                  aria-label={`Закрыть вкладку ${tab.fileName}`}
                  className={`flex h-4 w-4 items-center justify-center rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-[#E2E8F0] ${
                    tab.isDirty ? 'hidden group-hover:flex' : 'opacity-0 group-hover:opacity-100'
                  } ${isActive ? 'opacity-100' : ''}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Tabs Extra Actions */}
      <div className="flex items-center gap-1 px-2 border-l border-[#1E293B] bg-[#0E141C]">
        {onCloseSavedTabs && (
          <button
            type="button"
            onClick={onCloseSavedTabs}
            aria-label="Закрыть сохраненные файлы"
            title="Закрыть сохраненные файлы"
            className="flex items-center rounded px-1.5 py-0.5 text-[10px] text-[#94A3B8] hover:bg-[#141B24] hover:text-[#E2E8F0] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            Закрыть сохраненные
          </button>
        )}
        {onCloseOtherTabs && activeTabId && (
          <button
            type="button"
            onClick={() => onCloseOtherTabs(activeTabId)}
            aria-label="Закрыть другие файлы"
            title="Закрыть другие файлы"
            className="flex items-center rounded px-1.5 py-0.5 text-[10px] text-[#94A3B8] hover:bg-[#141B24] hover:text-[#E2E8F0] focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
          >
            Закрыть другие
          </button>
        )}
      </div>
    </div>
  );
};
