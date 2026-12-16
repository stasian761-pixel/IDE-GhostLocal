import { AlertTriangle, Shield, X, Zap } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef } from 'react';
import { useAppStore } from '../../stores/appStore';
import { useProjectWizardStore } from '../../stores/projectWizardStore';
import { selectFilteredProjects, useWelcomeStore } from '../../stores/welcomeStore';
import { HardwareStatusWidget } from '../welcome/HardwareStatusWidget';
import { QuickActionsPanel } from '../welcome/QuickActionsPanel';
import { RecentProjectsList } from '../welcome/RecentProjectsList';

export const WelcomeScreen: React.FC = () => {
  const setActiveProject = useAppStore((state) => state.setActiveProject);
  const setCurrentScreen = useAppStore((state) => state.setCurrentScreen);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const recentProjects = useWelcomeStore((state) => state.recentProjects);
  const searchQuery = useWelcomeStore((state) => state.searchQuery);
  const setSearchQuery = useWelcomeStore((state) => state.setSearchQuery);
  const hardwareStatus = useWelcomeStore((state) => state.hardwareStatus);
  const airGappedStatus = useWelcomeStore((state) => state.airGappedStatus);
  const isLoading = useWelcomeStore((state) => state.isLoading);
  const error = useWelcomeStore((state) => state.error);
  const resetError = useWelcomeStore((state) => state.resetError);

  const loadInitialData = useWelcomeStore((state) => state.loadInitialData);
  const refreshHardwareStatus = useWelcomeStore((state) => state.refreshHardwareStatus);
  const togglePin = useWelcomeStore((state) => state.togglePin);
  const removeRecent = useWelcomeStore((state) => state.removeRecent);
  const openFolderDialog = useWelcomeStore((state) => state.openFolderDialog);
  const selectProject = useWelcomeStore((state) => state.selectProject);

  const filteredProjects = useMemo(() => {
    return selectFilteredProjects({
      recentProjects,
      searchQuery,
    } as Parameters<typeof selectFilteredProjects>[0]);
  }, [recentProjects, searchQuery]);

  useEffect(() => {
    void loadInitialData();
    const timer = window.setInterval(() => {
      void refreshHardwareStatus();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [loadInitialData, refreshHardwareStatus]);

  // Global hotkeys: Ctrl+O to open folder, Ctrl+F to focus search input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А')
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key === 'o' || e.key === 'O' || e.key === 'щ' || e.key === 'Щ')
      ) {
        e.preventDefault();
        void handleOpenFolder();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleOpenFolder = async () => {
    const project = await openFolderDialog();
    if (project) {
      setActiveProject(project.id, project.path, project.name);
    }
  };

  const handleSelectProject = async (path: string, _id: string, exists: boolean) => {
    if (!exists) {
      return;
    }
    const project = await selectProject(path);
    if (project) {
      setActiveProject(project.id, project.path, project.name);
    }
  };

  const gpuName = hardwareStatus?.gpuName || 'AMD Radeon RX 580 Series';

  return (
    <div className="flex h-full w-full flex-col justify-between overflow-y-auto bg-[var(--background)] p-6 text-[var(--foreground)]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        {/* Banner Section */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--muted)]/50 p-1 shadow-sm">
              <img
                src="/ghost-icon.png"
                alt="LocalGhost IDE"
                className="h-full w-full object-contain"
                draggable={false}
              />
            </div>
            <div>
              <h1 className="text-xl font-bold font-[var(--font-display)] text-[var(--foreground)]">
                LocalGhost IDE
              </h1>
              <p className="text-xs text-[var(--muted-foreground)]">
                Автономная среда разработки с локальным интеллектом • 100% Offline-First
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 px-3.5 py-2">
              <Shield className="h-4 w-4 text-[var(--primary)]" />
              <div className="text-xs">
                <span className="font-semibold text-[var(--foreground)]">Air-Gapped Shield</span>
                <div className="text-[10px] text-[var(--primary)] font-mono">
                  {airGappedStatus?.policy ?? 'STRICT_OFFLINE'} • 0 B/s
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 px-3.5 py-2">
              <Zap className="h-4 w-4 text-[var(--primary)]" />
              <div className="text-xs">
                <span className="font-semibold text-[var(--foreground)]">
                  {gpuName.includes('RX 580') ? 'AMD RX 580 + Vulkan 1.3' : gpuName}
                </span>
                <div className="text-[10px] text-[var(--primary)]">
                  🟢 {hardwareStatus?.vulkanReady !== false ? 'Vulkan Ready' : 'CPU AVX2'} • 31.8
                  т/с
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Error notification banner */}
        {error && (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-[var(--destructive)]/50 bg-[var(--destructive)]/10 p-3 text-xs text-[var(--destructive)]"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={resetError}
              aria-label="Закрыть ошибку"
              className="rounded p-1 hover:bg-[var(--destructive)]/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Main Grid: Quick Actions & Recent Projects */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <QuickActionsPanel
            onOpenFolder={() => void handleOpenFolder()}
            onCreateProject={() => void useProjectWizardStore.getState().openWizard()}
            onOpenWizard={() => setCurrentScreen('wizard')}
          />
          <RecentProjectsList
            projects={filteredProjects}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            isLoading={isLoading}
            onSelectProject={handleSelectProject}
            onTogglePin={(id, pin) => void togglePin(id, pin)}
            onRemoveProject={(id) => void removeRecent(id)}
            searchInputRef={searchInputRef}
          />
        </div>

        {/* Hardware Status Widget */}
        <HardwareStatusWidget hardwareStatus={hardwareStatus} />
      </div>

      {/* Bottom Status Bar */}
      <footer className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2 text-[11px] text-[var(--muted-foreground)]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1 text-[var(--primary)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--primary)]" />
            {hardwareStatus?.vulkanReady !== false ? 'Vulkan 1.3 Ready' : 'CPU AVX2 Fallback'}
          </span>
          <span>•</span>
          <span>Модель: {hardwareStatus?.activeModelName || 'Не загружена'}</span>
          <span>•</span>
          <span className="font-mono">127.0.0.1:8080</span>
        </div>
        <div className="flex items-center gap-3">
          <span>🛡️ 100% Offline-First</span>
          <span>•</span>
          <span>LocalGhost IDE v1.0.0-alpha</span>
        </div>
      </footer>
    </div>
  );
};
