import { invoke } from '@tauri-apps/api/core';
import { Check, ChevronDown, Folder, FolderOpen } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { RecentProjectDto } from '../../core/ipc/types';
import { useAppStore } from '../../stores/appStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

interface ProjectSwitcherDropdownProps {
  projectName: string;
  projectPath: string | null;
  recentProjects: RecentProjectDto[];
  onPickFolder: () => void;
  onSelectProject: (p: RecentProjectDto) => void;
}

const ProjectSwitcherDropdown: React.FC<ProjectSwitcherDropdownProps> = ({
  projectName,
  projectPath,
  recentProjects,
  onPickFolder,
  onSelectProject,
}) => (
  <div
    role="menu"
    aria-label="Меню выбора проекта"
    className="absolute bottom-full left-0 right-0 mb-2 max-h-80 overflow-y-auto rounded-xl border border-[#1E293B] bg-[#141B24] p-2 shadow-2xl z-50 text-xs flex flex-col gap-1 backdrop-blur-md"
  >
    <div className="px-2 py-1 text-[10px] font-semibold text-[#94A3B8] uppercase tracking-wider flex items-center justify-between border-b border-[#1E293B] pb-1 mb-0.5">
      <span>Рабочий проект</span>
      <span className="text-[9px] text-[#5BF0B8] font-mono truncate max-w-[120px]">
        {projectName}
      </span>
    </div>
    <button
      type="button"
      onClick={onPickFolder}
      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#E2E8F0] hover:bg-[#1E293B] hover:text-[#5BF0B8] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8]"
    >
      <FolderOpen className="h-4 w-4 text-[#38BDF8]" />
      <div className="flex flex-col">
        <span className="font-medium">Открыть папку с диска...</span>
        <span className="text-[10px] text-[#64748B]">Выбрать другой локальный проект</span>
      </div>
    </button>
    {recentProjects.length > 0 && (
      <>
        <div className="px-2 pt-2 pb-1 text-[10px] font-semibold text-[#64748B] uppercase tracking-wider border-t border-[#1E293B]">
          Недавние проекты
        </div>
        {recentProjects.map((p) => {
          const isCurrent = p.path === projectPath;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectProject(p)}
              className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
                isCurrent
                  ? 'bg-[#123B2E] text-[#5BF0B8] font-medium'
                  : 'text-[#CBD5E1] hover:bg-[#1E293B] hover:text-[#E2E8F0]'
              }`}
            >
              <div className="flex flex-col truncate pr-2">
                <span className="truncate">{p.name}</span>
                <span className="text-[10px] text-[#64748B] font-mono truncate">{p.path}</span>
              </div>
              {isCurrent && <Check className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />}
            </button>
          );
        })}
      </>
    )}
  </div>
);

export interface ProjectSwitcherMenuProps {
  projectPath: string | null;
  projectName: string;
}

export const ProjectSwitcherMenu: React.FC<ProjectSwitcherMenuProps> = ({
  projectPath,
  projectName,
}) => {
  const [showProjectMenu, setShowProjectMenu] = useState(false);
  const [recentProjects, setRecentProjects] = useState<RecentProjectDto[]>([]);
  const projectMenuRef = useRef<HTMLDivElement>(null);

  const setActiveProject = useAppStore((state) => state.setActiveProject);
  const setProjectPath = useWorkspaceStore((state) => state.setProjectPath);

  useEffect(() => {
    if (!showProjectMenu) return;
    invoke<RecentProjectDto[]>('cmd_welcome_get_recent_projects')
      .then((projects) => {
        if (Array.isArray(projects)) setRecentProjects(projects);
      })
      .catch((err) => {
        console.warn('Не удалось загрузить список недавних проектов:', err);
      });
  }, [showProjectMenu]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(e.target as Node)) {
        setShowProjectMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowProjectMenu(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handlePickNewProjectFolder = async () => {
    setShowProjectMenu(false);
    try {
      const folder = await invoke<string | null>('cmd_dialog_pick_folder');
      if (folder) {
        const name = folder.split(/[/\\]/).filter(Boolean).pop() || 'Проект';
        setActiveProject(name, folder, name);
        setProjectPath(folder);
        invoke('cmd_welcome_open_project_folder', { folderPath: folder }).catch(() => {});
      }
    } catch (err) {
      console.warn('Ошибка выбора папки проекта:', err);
    }
  };

  const handleSelectRecentProject = (p: RecentProjectDto) => {
    setShowProjectMenu(false);
    setActiveProject(p.id || p.name, p.path, p.name);
    setProjectPath(p.path);
  };

  return (
    <div className="shrink-0 min-w-0" ref={projectMenuRef}>
      <button
        type="button"
        onClick={() => setShowProjectMenu((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={showProjectMenu}
        aria-label="Выбрать или открыть проект"
        title={`Текущий проект: ${projectName}\nПуть: ${projectPath || 'не выбран'}`}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer min-w-0 max-w-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5BF0B8] ${
          showProjectMenu
            ? 'bg-[#1E293B] border border-[#5BF0B8] text-[#5BF0B8] shadow-sm'
            : 'bg-[#141B24] border border-[#2D3F58]/80 text-[#E2E8F0] hover:bg-[#1E293B] hover:border-[#5BF0B8]/60 active:scale-95'
        }`}
      >
        <Folder className="h-3.5 w-3.5 text-[#5BF0B8] shrink-0" />
        <span className="font-medium text-[#E2E8F0] max-w-[160px] truncate">{projectName}</span>
        <ChevronDown
          className={`h-3 w-3 text-[#64748B] shrink-0 transition-transform duration-200 ${
            showProjectMenu ? 'rotate-180 text-[#5BF0B8]' : ''
          }`}
        />
      </button>

      {showProjectMenu && (
        <ProjectSwitcherDropdown
          projectName={projectName}
          projectPath={projectPath}
          recentProjects={recentProjects}
          onPickFolder={handlePickNewProjectFolder}
          onSelectProject={handleSelectRecentProject}
        />
      )}
    </div>
  );
};
