import { invoke } from '@tauri-apps/api/core';
import {
  AlertTriangle,
  CheckCircle2,
  FolderUp,
  Loader2,
  Puzzle,
  RotateCcw,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { PluginManagerSection } from '../../core/ipc/mcpSupervisorTypes';
import type { ExtensionPackageMetadata, PluginCategoryFilter } from '../../core/ipc/pluginTypes';
import { useMcpSupervisorStore } from '../../stores/mcpSupervisorStore';
import { selectFilteredExtensions, usePluginStore } from '../../stores/pluginStore';
import { AiSkillsManagerTab } from './AiSkillsManagerTab';
import { McpToolsInspector } from './McpToolsInspector';
import { PluginDetailPanel } from './PluginDetailPanel';
import { ProcessSupervisorCard } from './ProcessSupervisorCard';
import { ShieldAuditReportCard } from './ShieldAuditReportCard';

const MODAL_SECTIONS: { id: PluginManagerSection; label: string }[] = [
  { id: 'extensions', label: 'Расширения (VSIX)' },
  { id: 'aiSkills', label: 'AI-Навыки' },
  { id: 'mcpTools', label: 'MCP (Stdio)' },
  { id: 'supervisor', label: 'Супервизор LSP/DAP' },
];

const PLUGIN_CATEGORIES: { id: PluginCategoryFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'installed', label: 'Установленные' },
  { id: 'ai-skills', label: 'AI-Навыки' },
  { id: 'lsp', label: 'LSP-серверы' },
  { id: 'themes', label: 'Темы' },
  { id: 'tools', label: 'Утилиты' },
  { id: 'disabled', label: 'Отключенные' },
];

interface FileWithPath extends File {
  path?: string;
}

function isUndoShortcut(e: KeyboardEvent): boolean {
  const key = e.key.toLowerCase();
  return (e.ctrlKey || e.metaKey) && e.altKey && (e.code === 'KeyZ' || key === 'z' || key === 'я');
}

const PluginStatusBanners: React.FC<{
  error: string | null;
  statusMessage: string | null;
  onClearError: () => void;
}> = ({ error, statusMessage, onClearError }) => (
  <>
    {error && (
      <div
        role="alert"
        className="flex items-center justify-between gap-2 border-b border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-5 py-2.5 text-xs text-[var(--destructive)]"
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={onClearError}
          aria-label="Скрыть сообщение об ошибке"
          className="rounded p-1 hover:bg-[var(--destructive)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--destructive)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    )}
    {statusMessage && !error && (
      <div
        role="status"
        className="flex items-center gap-2 border-b border-[var(--primary)]/30 bg-[var(--primary)]/10 px-5 py-2 text-xs text-[var(--foreground)]"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary)]" />
        <span>{statusMessage}</span>
      </div>
    )}
  </>
);

const ModalSectionTabs: React.FC<{
  activeSection: PluginManagerSection;
  onSelectSection: (section: PluginManagerSection) => void;
}> = ({ activeSection, onSelectSection }) => (
  <nav
    role="tablist"
    aria-label="Разделы менеджера расширений"
    className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--card)]/70 px-5 py-2"
  >
    {MODAL_SECTIONS.map((section) => {
      const selected = activeSection === section.id;
      return (
        <button
          key={section.id}
          type="button"
          role="tab"
          aria-selected={selected}
          onClick={() => onSelectSection(section.id)}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
            selected
              ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
              : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]'
          }`}
        >
          {section.label}
        </button>
      );
    })}
  </nav>
);

const PluginSidebarList: React.FC<{
  extensions: ExtensionPackageMetadata[];
  selectedExtensionId: string | null;
  isLoading: boolean;
  onSelect: (id: string) => void;
}> = ({ extensions, selectedExtensionId, isLoading, onSelect }) => {
  if (isLoading) {
    return (
      <div
        role="status"
        className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-xs text-[var(--muted-foreground)]"
      >
        <Loader2 className="h-5 w-5 animate-spin text-[var(--primary)]" />
        <span>Загрузка реестра расширений...</span>
      </div>
    );
  }

  if (extensions.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[var(--muted-foreground)]">
        <Puzzle className="mb-2 h-6 w-6 opacity-60" />
        <p className="font-medium text-[var(--foreground)]">Расширения не найдены</p>
        <p className="mt-1">Измените фильтр или импортируйте локальный пакет .vsix.</p>
      </div>
    );
  }

  return (
    <ul className="flex-1 space-y-1.5 overflow-y-auto p-3" aria-label="Список расширений">
      {extensions.map((ext) => {
        const isSelected = ext.id === selectedExtensionId;
        return (
          <li key={ext.id}>
            <button
              type="button"
              onClick={() => onSelect(ext.id)}
              aria-current={isSelected ? 'true' : undefined}
              className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                isSelected
                  ? 'border-[var(--primary)]/60 bg-[var(--primary)]/10'
                  : 'border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)]/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-[var(--foreground)]">
                  {ext.displayName}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    ext.isEnabled
                      ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                      : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
                  }`}
                >
                  {ext.isEnabled ? 'Вкл' : 'Выкл'}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-[var(--muted-foreground)]">
                <span className="truncate">
                  {ext.author} • v{ext.version}
                </span>
                {ext.isShieldVerified && (
                  <ShieldCheck
                    aria-label="Проверено Air-Gapped Shield"
                    className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]"
                  />
                )}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
};

const PluginDropZone: React.FC<{
  isAuditing: boolean;
  onDropFile: (filePath: string) => void;
  onPickClick: () => void;
}> = ({ isAuditing, onDropFile, onPickClick }) => {
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const droppedFile = e.dataTransfer.files?.[0] as FileWithPath | undefined;
    const filePath = droppedFile?.path || e.dataTransfer.getData('text/plain').trim();
    if (filePath) {
      onDropFile(filePath);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={`m-3 rounded-xl border border-dashed p-3 text-center transition-colors ${
        isDragOver
          ? 'border-[var(--primary)] bg-[var(--primary)]/10'
          : 'border-[var(--border)] bg-[var(--card)]/50'
      }`}
    >
      <Upload className="mx-auto mb-1.5 h-4 w-4 text-[var(--primary)]" />
      <p className="text-[11px] font-medium text-[var(--foreground)]">
        Перетащите .vsix сюда для аудита Shield
      </p>
      <button
        type="button"
        disabled={isAuditing}
        onClick={onPickClick}
        className="mt-2 inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-[11px] text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
      >
        <FolderUp className="h-3 w-3" />
        <span>Выбрать .vsix файл</span>
      </button>
    </div>
  );
};

const PluginManagerContent: React.FC = () => {
  const [activeSection, setActiveSection] = useState<PluginManagerSection>('extensions');
  const {
    extensions,
    checkpoints,
    activeCategory,
    searchQuery,
    selectedExtensionId,
    auditPreview,
    isLoading,
    isAuditing,
    isInstalling,
    isRollingBack,
    error,
    statusMessage,
  } = usePluginStore(
    useShallow((s) => ({
      extensions: s.extensions,
      checkpoints: s.checkpoints,
      activeCategory: s.activeCategory,
      searchQuery: s.searchQuery,
      selectedExtensionId: s.selectedExtensionId,
      auditPreview: s.auditPreview,
      isLoading: s.isLoading,
      isAuditing: s.isAuditing,
      isInstalling: s.isInstalling,
      isRollingBack: s.isRollingBack,
      error: s.error,
      statusMessage: s.statusMessage,
    })),
  );

  const { supervisorError, supervisorStatus } = useMcpSupervisorStore(
    useShallow((s) => ({
      supervisorError: s.error,
      supervisorStatus: s.statusMessage,
    })),
  );

  const closePluginManager = usePluginStore((s) => s.closePluginManager);
  const setActiveCategory = usePluginStore((s) => s.setActiveCategory);
  const setSearchQuery = usePluginStore((s) => s.setSearchQuery);
  const selectExtension = usePluginStore((s) => s.selectExtension);
  const startVsixAudit = usePluginStore((s) => s.startVsixAudit);
  const cancelVsixAudit = usePluginStore((s) => s.cancelVsixAudit);
  const confirmInstallVsix = usePluginStore((s) => s.confirmInstallVsix);
  const toggleExtension = usePluginStore((s) => s.toggleExtension);
  const uninstallExtension = usePluginStore((s) => s.uninstallExtension);
  const rollbackCheckpoint = usePluginStore((s) => s.rollbackCheckpoint);
  const rollbackLastCheckpoint = usePluginStore((s) => s.rollbackLastCheckpoint);
  const clearError = usePluginStore((s) => s.clearError);

  const loadSkills = useMcpSupervisorStore((s) => s.loadSkills);
  const loadMcpServers = useMcpSupervisorStore((s) => s.loadMcpServers);
  const loadProcesses = useMcpSupervisorStore((s) => s.loadProcesses);
  const clearSupervisorError = useMcpSupervisorStore((s) => s.clearError);

  const filteredExtensions = useMemo(
    () => selectFilteredExtensions(extensions, activeCategory, searchQuery),
    [extensions, activeCategory, searchQuery],
  );

  const selectedExtension = useMemo(
    () => extensions.find((ext) => ext.id === selectedExtensionId) ?? null,
    [extensions, selectedExtensionId],
  );

  const handleSelectSection = useCallback(
    (section: PluginManagerSection) => {
      setActiveSection(section);
      if (section === 'aiSkills') {
        void loadSkills();
      } else if (section === 'mcpTools') {
        void loadMcpServers();
      } else if (section === 'supervisor') {
        void loadProcesses();
      }
    },
    [loadMcpServers, loadProcesses, loadSkills],
  );

  const handlePickVsix = useCallback(async () => {
    try {
      const files = await invoke<string[]>('cmd_dialog_pick_files');
      if (!files || files.length === 0) {
        return;
      }
      const vsixFile = files.find((file) => file.toLowerCase().endsWith('.vsix')) ?? files[0];
      await startVsixAudit(vsixFile);
    } catch (err) {
      usePluginStore.setState({
        error: `Не удалось открыть диалог выбора файла: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
    }
  }, [startVsixAudit]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isUndoShortcut(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        void rollbackLastCheckpoint();
        return;
      }
      if (e.key === 'Escape') {
        if (e.defaultPrevented) {
          return;
        }
        e.preventDefault();
        closePluginManager();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [closePluginManager, rollbackLastCheckpoint]);

  const activeError = activeSection === 'extensions' ? error : supervisorError;
  const activeStatus = activeSection === 'extensions' ? statusMessage : supervisorStatus;
  const handleClearActiveError = activeSection === 'extensions' ? clearError : clearSupervisorError;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="plugin-manager-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--background)] shadow-2xl">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary)]/15 text-[var(--primary)]">
              <Puzzle className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="plugin-manager-title"
                className="text-sm font-semibold text-[var(--foreground)]"
              >
                Менеджер расширений (VSIX &amp; Shield)
              </h2>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                100% оффлайн-импорт .vsix • Аудит Air-Gapped Shield • Снимки Sentinel
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Поиск расширений"
                placeholder="Поиск расширений..."
                className="h-8 w-52 rounded-lg border border-[var(--input)] bg-[var(--background)] pr-3 pl-8 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              />
            </div>

            <button
              type="button"
              disabled={isAuditing || isInstalling}
              onClick={() => void handlePickVsix()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
            >
              <FolderUp className="h-3.5 w-3.5" />
              <span>Установить .vsix с диска</span>
            </button>

            {checkpoints.length > 0 && (
              <button
                type="button"
                disabled={isRollingBack}
                onClick={() => void rollbackLastCheckpoint()}
                aria-label="Откатить шаг (Ctrl+Alt+Z)"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Откатить шаг (Ctrl+Alt+Z)</span>
              </button>
            )}

            <button
              type="button"
              onClick={closePluginManager}
              aria-label="Закрыть менеджер расширений"
              className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <ModalSectionTabs activeSection={activeSection} onSelectSection={handleSelectSection} />

        <PluginStatusBanners
          error={activeError}
          statusMessage={activeStatus}
          onClearError={handleClearActiveError}
        />

        {activeSection === 'aiSkills' ? (
          <div className="flex-1 overflow-hidden">
            <AiSkillsManagerTab />
          </div>
        ) : activeSection === 'mcpTools' ? (
          <div className="flex-1 overflow-hidden">
            <McpToolsInspector />
          </div>
        ) : activeSection === 'supervisor' ? (
          <div className="flex-1 overflow-hidden">
            <ProcessSupervisorCard />
          </div>
        ) : (
          /* Two-Pane Body */
          <div className="flex flex-1 overflow-hidden">
            {/* Left Pane: Categories + Extensions List + Drag & Drop */}
            <aside className="flex w-80 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--card)]/30">
              <nav
                role="tablist"
                aria-label="Категории расширений"
                className="flex flex-wrap gap-1 border-b border-[var(--border)] p-2.5"
              >
                {PLUGIN_CATEGORIES.map((category) => {
                  const selected = activeCategory === category.id;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveCategory(category.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                        selected
                          ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                          : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]'
                      }`}
                    >
                      {category.label}
                    </button>
                  );
                })}
              </nav>

              <PluginSidebarList
                extensions={filteredExtensions}
                selectedExtensionId={selectedExtensionId}
                isLoading={isLoading}
                onSelect={selectExtension}
              />

              <PluginDropZone
                isAuditing={isAuditing}
                onDropFile={(path) => void startVsixAudit(path)}
                onPickClick={() => void handlePickVsix()}
              />
            </aside>

            {/* Right Pane: Audit Report or Extension Details */}
            <section className="flex-1 overflow-hidden p-5">
              {isAuditing ? (
                <div
                  role="status"
                  className="flex h-full flex-col items-center justify-center gap-3 text-xs text-[var(--muted-foreground)]"
                >
                  <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
                  <p className="font-medium text-[var(--foreground)]">
                    Выполняется аудит Air-Gapped Shield...
                  </p>
                  <p>Проверяем манифест, сетевые сокеты и нативные модули в памяти.</p>
                </div>
              ) : auditPreview ? (
                <ShieldAuditReportCard
                  auditResult={auditPreview}
                  isInstalling={isInstalling}
                  onInstall={(createCheckpoint) => void confirmInstallVsix(createCheckpoint)}
                  onCancel={cancelVsixAudit}
                />
              ) : (
                <PluginDetailPanel
                  extension={selectedExtension}
                  checkpoints={checkpoints}
                  isRollingBack={isRollingBack}
                  onToggleEnabled={(id, enabled) => void toggleExtension(id, enabled)}
                  onUninstall={(id) => void uninstallExtension(id, true)}
                  onRollbackCheckpoint={(cpId) => void rollbackCheckpoint(cpId)}
                />
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

export const PluginManagerModal: React.FC = () => {
  const isOpen = usePluginStore((s) => s.isOpen);
  if (!isOpen) {
    return null;
  }
  return <PluginManagerContent />;
};
