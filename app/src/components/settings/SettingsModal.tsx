import type { SettingsCategory } from '@/core/ipc/settingsTypes';
import { useAppStore } from '@/stores/appStore';
import { type SettingsState, useSettingsStore } from '@/stores/settingsStore';
import { AlertTriangle, SearchX, ShieldAlert, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AdvancedSettingsSection } from './AdvancedSettingsSection';
import { AiHardwareSettingsSection } from './AiHardwareSettingsSection';
import { AppearanceSettingsSection } from './AppearanceSettingsSection';
import { EditorSettingsSection } from './EditorSettingsSection';
import { KeybindingsSection } from './KeybindingsSection';
import { SettingsJsonEditor } from './SettingsJsonEditor';
import { SettingsModalHeader } from './SettingsModalHeader';
import {
  SETTINGS_CATEGORIES,
  countOverridesForCategory,
  getMatchingCategories,
} from './settingsCatalog';

const LoadingSkeleton: React.FC = () => (
  <div className="space-y-3" aria-busy="true" aria-label="Загрузка настроек">
    {[1, 2, 3, 4].map((idx) => (
      <div
        key={idx}
        className="h-16 animate-pulse rounded-lg border border-[var(--border)] bg-[var(--muted)]/50"
      />
    ))}
  </div>
);

const EmptySearchState: React.FC<{ query: string; onReset: () => void }> = ({ query, onReset }) => (
  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)]/60 py-12 text-center">
    <SearchX className="h-8 w-8 text-[var(--muted-foreground)]" />
    <p className="text-sm font-medium text-[var(--foreground)]">
      По запросу «{query}» ничего не найдено
    </p>
    <button
      type="button"
      onClick={onReset}
      className="rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
    >
      Сбросить поиск
    </button>
  </div>
);

const SettingsBanners: React.FC<{
  recoveredFromCorruption: boolean;
  corruptedBackupPath: string | null;
  error: string | null;
  onDismissRecovery: () => void;
}> = ({ recoveredFromCorruption, corruptedBackupPath, error, onDismissRecovery }) => (
  <>
    {recoveredFromCorruption && (
      <div
        role="status"
        className="flex items-center justify-between gap-2 border-b border-[var(--accent)]/40 bg-[var(--accent)]/15 px-5 py-2.5 text-xs text-[var(--foreground)]"
      >
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <span>
            Обнаружен повреждённый файл настроек. Конфигурация восстановлена по умолчанию
            {corruptedBackupPath ? ` (резервная копия: ${corruptedBackupPath})` : ''}.
          </span>
        </div>
        <button
          type="button"
          onClick={onDismissRecovery}
          aria-label="Скрыть уведомление о восстановлении"
          className="rounded p-1 hover:bg-[var(--muted)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    )}
    {error && (
      <div
        role="alert"
        className="flex items-center gap-2 border-b border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-5 py-2.5 text-xs text-[var(--destructive)]"
      >
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>{error}</span>
      </div>
    )}
  </>
);

const SettingsSidebarNav: React.FC<{
  activeCategory: SettingsCategory;
  overriddenKeys: string[];
  onSelect: (category: SettingsCategory) => void;
}> = ({ activeCategory, overriddenKeys, onSelect }) => (
  <nav
    aria-label="Разделы настроек"
    className="flex w-52 shrink-0 flex-col gap-1 border-r border-[var(--border)] bg-[var(--card)]/60 p-3"
  >
    {SETTINGS_CATEGORIES.map((category) => {
      const overrides = countOverridesForCategory(overriddenKeys, category.id);
      const isActive = activeCategory === category.id;
      return (
        <button
          key={category.id}
          type="button"
          onClick={() => onSelect(category.id)}
          aria-current={isActive ? 'page' : undefined}
          className={`flex items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
            isActive
              ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
              : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]'
          }`}
        >
          <span>{category.label}</span>
          {overrides > 0 && (
            <span className="rounded-full bg-[var(--accent)]/20 px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)]">
              {overrides}
            </span>
          )}
        </button>
      );
    })}
  </nav>
);

type SettingsModalSlice = Pick<
  SettingsState,
  | 'scope'
  | 'activeCategory'
  | 'searchQuery'
  | 'effectiveSettings'
  | 'userGlobal'
  | 'workspace'
  | 'overriddenKeys'
  | 'keybindings'
  | 'conflicts'
  | 'monospaceFonts'
  | 'jsonSchema'
  | 'isLoading'
  | 'isSaving'
  | 'saveSuccess'
  | 'error'
  | 'recoveredFromCorruption'
  | 'corruptedBackupPath'
  | 'rawJsonMode'
  | 'closeSettings'
  | 'setScope'
  | 'setActiveCategory'
  | 'setSearchQuery'
  | 'setRawJsonMode'
  | 'loadSettings'
  | 'updateSettingValue'
  | 'saveRawJson'
  | 'resetSettingKey'
  | 'loadKeybindings'
  | 'saveKeybinding'
  | 'loadMonospaceFonts'
  | 'loadJsonSchema'
  | 'dismissRecoveryBanner'
>;

const CategorySectionRenderer: React.FC<{
  category: SettingsCategory;
  slice: SettingsModalSlice;
  activeProjectPath: string | null;
}> = ({ category, slice, activeProjectPath }) => {
  const canReset = Boolean(activeProjectPath);
  const handleUpdate = (path: string, value: unknown) => {
    void slice.updateSettingValue(path, value, activeProjectPath);
  };
  const handleReset = (path: string) => {
    if (activeProjectPath) void slice.resetSettingKey(path, activeProjectPath);
  };

  switch (category) {
    case 'appearance':
      return (
        <AppearanceSettingsSection
          appearance={slice.effectiveSettings.appearance}
          overriddenKeys={slice.overriddenKeys}
          canReset={canReset}
          searchQuery={slice.searchQuery}
          onUpdate={handleUpdate}
          onReset={handleReset}
        />
      );
    case 'editor':
      return (
        <EditorSettingsSection
          editor={slice.effectiveSettings.editor}
          monospaceFonts={slice.monospaceFonts}
          overriddenKeys={slice.overriddenKeys}
          canReset={canReset}
          searchQuery={slice.searchQuery}
          onUpdate={handleUpdate}
          onReset={handleReset}
        />
      );
    case 'ai':
      return (
        <AiHardwareSettingsSection
          ai={slice.effectiveSettings.ai}
          overriddenKeys={slice.overriddenKeys}
          canReset={canReset}
          searchQuery={slice.searchQuery}
          onUpdate={handleUpdate}
          onReset={handleReset}
        />
      );
    case 'keybindings':
      return (
        <KeybindingsSection
          keybindings={slice.keybindings}
          conflicts={slice.conflicts}
          searchQuery={slice.searchQuery}
          onSaveKeybinding={slice.saveKeybinding}
        />
      );
    case 'advanced':
      return (
        <AdvancedSettingsSection
          scope={slice.scope}
          workspacePath={activeProjectPath}
          overriddenCount={slice.overriddenKeys.length}
          onOpenJson={() => slice.setRawJsonMode(true)}
          onReload={() => void slice.loadSettings(activeProjectPath)}
        />
      );
  }
};

function useSettingsModalLifecycle(
  slice: SettingsModalSlice,
  dialogRef: React.RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => {
      previousFocus?.focus();
    };
  }, [dialogRef]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        slice.closeSettings();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slice.closeSettings]);

  useEffect(() => {
    const hasSearch = slice.searchQuery.trim().length > 0;
    if ((slice.activeCategory === 'editor' || hasSearch) && slice.monospaceFonts.length === 0) {
      void slice.loadMonospaceFonts();
    }
    if ((slice.activeCategory === 'keybindings' || hasSearch) && slice.keybindings.length === 0) {
      void slice.loadKeybindings();
    }
    if (slice.rawJsonMode && !slice.jsonSchema) {
      void slice.loadJsonSchema();
    }
  }, [
    slice.activeCategory,
    slice.searchQuery,
    slice.rawJsonMode,
    slice.monospaceFonts.length,
    slice.keybindings.length,
    slice.jsonSchema,
    slice.loadMonospaceFonts,
    slice.loadKeybindings,
    slice.loadJsonSchema,
  ]);
}

function selectSettingsModalSlice(s: SettingsState): SettingsModalSlice {
  return {
    scope: s.scope,
    activeCategory: s.activeCategory,
    searchQuery: s.searchQuery,
    effectiveSettings: s.effectiveSettings,
    userGlobal: s.userGlobal,
    workspace: s.workspace,
    overriddenKeys: s.overriddenKeys,
    keybindings: s.keybindings,
    conflicts: s.conflicts,
    monospaceFonts: s.monospaceFonts,
    jsonSchema: s.jsonSchema,
    isLoading: s.isLoading,
    isSaving: s.isSaving,
    saveSuccess: s.saveSuccess,
    error: s.error,
    recoveredFromCorruption: s.recoveredFromCorruption,
    corruptedBackupPath: s.corruptedBackupPath,
    rawJsonMode: s.rawJsonMode,
    closeSettings: s.closeSettings,
    setScope: s.setScope,
    setActiveCategory: s.setActiveCategory,
    setSearchQuery: s.setSearchQuery,
    setRawJsonMode: s.setRawJsonMode,
    loadSettings: s.loadSettings,
    updateSettingValue: s.updateSettingValue,
    saveRawJson: s.saveRawJson,
    resetSettingKey: s.resetSettingKey,
    loadKeybindings: s.loadKeybindings,
    saveKeybinding: s.saveKeybinding,
    loadMonospaceFonts: s.loadMonospaceFonts,
    loadJsonSchema: s.loadJsonSchema,
    dismissRecoveryBanner: s.dismissRecoveryBanner,
  };
}

const SettingsModalContent: React.FC = () => {
  const activeProjectPath = useAppStore((s) => s.activeProjectPath);
  const slice = useSettingsStore(useShallow(selectSettingsModalSlice));
  const dialogRef = useRef<HTMLDivElement>(null);

  useSettingsModalLifecycle(slice, dialogRef);

  const jsonTarget = slice.scope === 'workspace' ? (slice.workspace ?? {}) : slice.userGlobal;
  const hasSearchQuery = !slice.rawJsonMode && slice.searchQuery.trim().length > 0;
  const matchedCategories = hasSearchQuery ? getMatchingCategories(slice.searchQuery) : [];
  const isSearchEmpty = hasSearchQuery && matchedCategories.length === 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--background)]/80 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        tabIndex={-1}
        className="flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] shadow-2xl focus:outline-none"
      >
        <SettingsModalHeader
          scope={slice.scope}
          hasWorkspace={Boolean(activeProjectPath)}
          searchQuery={slice.searchQuery}
          rawJsonMode={slice.rawJsonMode}
          saveSuccess={slice.saveSuccess}
          onScopeChange={slice.setScope}
          onSearchChange={slice.setSearchQuery}
          onToggleJsonMode={() => slice.setRawJsonMode(!slice.rawJsonMode)}
          onClose={slice.closeSettings}
        />

        <SettingsBanners
          recoveredFromCorruption={slice.recoveredFromCorruption}
          corruptedBackupPath={slice.corruptedBackupPath}
          error={slice.error}
          onDismissRecovery={slice.dismissRecoveryBanner}
        />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {!slice.rawJsonMode && (
            <SettingsSidebarNav
              activeCategory={slice.activeCategory}
              overriddenKeys={slice.overriddenKeys}
              onSelect={slice.setActiveCategory}
            />
          )}

          <div className="flex-1 overflow-y-auto p-5">
            {slice.isLoading ? (
              <LoadingSkeleton />
            ) : slice.rawJsonMode ? (
              <SettingsJsonEditor
                initialJson={JSON.stringify(jsonTarget, null, 2)}
                jsonSchema={slice.jsonSchema}
                scope={slice.scope}
                themeId={slice.effectiveSettings.appearance.themeId}
                isSaving={slice.isSaving}
                onSave={(jsonText) => slice.saveRawJson(jsonText, activeProjectPath)}
              />
            ) : isSearchEmpty ? (
              <EmptySearchState
                query={slice.searchQuery}
                onReset={() => slice.setSearchQuery('')}
              />
            ) : hasSearchQuery ? (
              <div className="space-y-6">
                {matchedCategories.map((categoryId) => {
                  const meta = SETTINGS_CATEGORIES.find((c) => c.id === categoryId);
                  return (
                    <section key={categoryId} className="space-y-3">
                      <h3 className="border-b border-[var(--border)] pb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--primary)]">
                        {meta?.label ?? categoryId}
                      </h3>
                      <CategorySectionRenderer
                        category={categoryId}
                        slice={slice}
                        activeProjectPath={activeProjectPath}
                      />
                    </section>
                  );
                })}
              </div>
            ) : (
              <CategorySectionRenderer
                category={slice.activeCategory}
                slice={slice}
                activeProjectPath={activeProjectPath}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const SettingsModal: React.FC = () => {
  const isOpen = useSettingsStore((s) => s.isOpen);
  if (!isOpen) return null;
  return <SettingsModalContent />;
};
