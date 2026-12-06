import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  ExtensionAuditResult,
  ExtensionCheckpointDto,
  ExtensionPackageMetadata,
  InstallVsixResult,
  PluginCategoryFilter,
  RollbackExtensionResult,
} from '../core/ipc/pluginTypes';

function formatIpcError(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

function matchesCategory(ext: ExtensionPackageMetadata, category: PluginCategoryFilter): boolean {
  if (category === 'all') {
    return true;
  }
  if (category === 'installed') {
    return ext.isEnabled && ext.status !== 'disabled';
  }
  if (category === 'disabled') {
    return !ext.isEnabled || ext.status === 'disabled';
  }
  const normalized = ext.category.trim().toLowerCase();
  if (category === 'ai-skills') {
    return normalized === 'ai-skills' || normalized === 'ai' || normalized === 'skills';
  }
  if (category === 'lsp') {
    return (
      normalized === 'lsp' || normalized === 'languages' || normalized === 'programming languages'
    );
  }
  if (category === 'themes') {
    return normalized === 'themes' || normalized === 'theme';
  }
  return (
    normalized === 'tools' ||
    normalized === 'other' ||
    normalized === 'formatters' ||
    normalized === 'linters' ||
    normalized === 'debuggers' ||
    normalized === 'snippets'
  );
}

function matchesQuery(ext: ExtensionPackageMetadata, query: string): boolean {
  if (!query) {
    return true;
  }
  const q = query.toLowerCase();
  return (
    ext.displayName.toLowerCase().includes(q) ||
    ext.name.toLowerCase().includes(q) ||
    ext.identifier.toLowerCase().includes(q) ||
    ext.author.toLowerCase().includes(q) ||
    ext.description.toLowerCase().includes(q)
  );
}

export function selectFilteredExtensions(
  extensions: ExtensionPackageMetadata[],
  activeCategory: PluginCategoryFilter,
  searchQuery: string,
): ExtensionPackageMetadata[] {
  const trimmed = searchQuery.trim();
  return extensions.filter(
    (ext) => matchesCategory(ext, activeCategory) && matchesQuery(ext, trimmed),
  );
}

export interface PluginStoreState {
  isOpen: boolean;
  extensions: ExtensionPackageMetadata[];
  checkpoints: ExtensionCheckpointDto[];
  activeCategory: PluginCategoryFilter;
  searchQuery: string;
  selectedExtensionId: string | null;
  auditPreview: ExtensionAuditResult | null;
  pendingVsixPath: string | null;
  isLoading: boolean;
  isAuditing: boolean;
  isInstalling: boolean;
  isRollingBack: boolean;
  error: string | null;
  statusMessage: string | null;

  openPluginManager: () => Promise<void>;
  closePluginManager: () => void;
  setActiveCategory: (category: PluginCategoryFilter) => void;
  setSearchQuery: (query: string) => void;
  selectExtension: (extensionId: string | null) => void;
  loadExtensions: () => Promise<void>;
  loadCheckpoints: () => Promise<void>;
  startVsixAudit: (filePath: string) => Promise<void>;
  cancelVsixAudit: () => void;
  confirmInstallVsix: (createCheckpoint: boolean) => Promise<boolean>;
  toggleExtension: (id: string, enabled: boolean) => Promise<void>;
  uninstallExtension: (id: string, createCheckpoint: boolean) => Promise<void>;
  rollbackCheckpoint: (checkpointId: string) => Promise<boolean>;
  rollbackLastCheckpoint: () => Promise<boolean>;
  clearError: () => void;
  reset: () => void;
}

const INITIAL_STATE = {
  isOpen: false,
  extensions: [] as ExtensionPackageMetadata[],
  checkpoints: [] as ExtensionCheckpointDto[],
  activeCategory: 'all' as PluginCategoryFilter,
  searchQuery: '',
  selectedExtensionId: null as string | null,
  auditPreview: null as ExtensionAuditResult | null,
  pendingVsixPath: null as string | null,
  isLoading: false,
  isAuditing: false,
  isInstalling: false,
  isRollingBack: false,
  error: null as string | null,
  statusMessage: null as string | null,
};

export const usePluginStore = create<PluginStoreState>((set, get) => ({
  ...INITIAL_STATE,

  openPluginManager: async () => {
    set({ isOpen: true, error: null });
    await Promise.all([get().loadExtensions(), get().loadCheckpoints()]);
  },

  closePluginManager: () => {
    set({
      isOpen: false,
      auditPreview: null,
      pendingVsixPath: null,
      error: null,
    });
  },

  setActiveCategory: (category) => {
    set({ activeCategory: category });
  },

  setSearchQuery: (query) => {
    set({ searchQuery: query });
  },

  selectExtension: (extensionId) => {
    set({ selectedExtensionId: extensionId, auditPreview: null, pendingVsixPath: null });
  },

  loadExtensions: async () => {
    if (get().isLoading) {
      return;
    }
    set({ isLoading: true, error: null });
    try {
      const extensions = await invoke<ExtensionPackageMetadata[]>('cmd_plugins_list');
      const currentSelected = get().selectedExtensionId;
      const stillExists = extensions.some((ext) => ext.id === currentSelected);
      set({
        extensions,
        selectedExtensionId: stillExists ? currentSelected : (extensions[0]?.id ?? null),
        isLoading: false,
      });
    } catch (err) {
      set({
        isLoading: false,
        error: `Не удалось загрузить список расширений: ${formatIpcError(err)}`,
      });
    }
  },

  loadCheckpoints: async () => {
    try {
      const checkpoints = await invoke<ExtensionCheckpointDto[]>('cmd_plugins_list_checkpoints');
      set({ checkpoints });
    } catch (err) {
      set({
        error: `Не удалось загрузить снимки Sentinel: ${formatIpcError(err)}`,
      });
    }
  },

  startVsixAudit: async (filePath) => {
    if (get().isAuditing || get().isInstalling) {
      return;
    }
    const trimmedPath = filePath.trim();
    if (!trimmedPath) {
      set({ error: 'Укажите путь к локальному файлу .vsix для аудита.' });
      return;
    }
    set({
      isAuditing: true,
      pendingVsixPath: trimmedPath,
      auditPreview: null,
      error: null,
      statusMessage: null,
    });
    try {
      const result = await invoke<ExtensionAuditResult>('cmd_plugins_audit_vsix', {
        filePath: trimmedPath,
      });
      set({
        auditPreview: result,
        isAuditing: false,
      });
    } catch (err) {
      set({
        isAuditing: false,
        pendingVsixPath: null,
        error: `Ошибка аудита VSIX: ${formatIpcError(err)}`,
      });
    }
  },

  cancelVsixAudit: () => {
    set({
      auditPreview: null,
      pendingVsixPath: null,
      error: null,
    });
  },

  confirmInstallVsix: async (createCheckpoint) => {
    const { isInstalling, isAuditing, pendingVsixPath, auditPreview } = get();
    if (isInstalling || isAuditing) {
      return false;
    }
    if (!pendingVsixPath || !auditPreview) {
      set({ error: 'Нет проверенного VSIX-пакета для установки.' });
      return false;
    }
    if (auditPreview.verdict.verdictCode === 'BLOCKED' || !auditPreview.verdict.isClean) {
      set({
        error:
          'Установка заблокирована Air-Gapped Shield: пакет содержит запрещённые сетевые вызовы или угрозы.',
      });
      return false;
    }
    set({ isInstalling: true, error: null, statusMessage: null });
    try {
      const installed = await invoke<InstallVsixResult>('cmd_plugins_install_vsix', {
        filePath: pendingVsixPath,
        createCheckpoint,
      });
      set({
        isInstalling: false,
        auditPreview: null,
        pendingVsixPath: null,
        selectedExtensionId: installed.extensionId,
        statusMessage: `Расширение «${installed.identifier}» успешно установлено (снимок Sentinel: ${
          installed.preInstallCheckpointId ?? 'отключён'
        }).`,
      });
      await Promise.all([get().loadExtensions(), get().loadCheckpoints()]);
      return true;
    } catch (err) {
      set({
        isInstalling: false,
        error: `Ошибка установки VSIX: ${formatIpcError(err)}`,
      });
      return false;
    }
  },

  toggleExtension: async (id, enabled) => {
    set({ error: null, statusMessage: null });
    try {
      await invoke<void>('cmd_plugins_toggle_enabled', {
        extensionId: id,
        enabled,
      });
      set((state) => ({
        extensions: state.extensions.map((ext) =>
          ext.id === id
            ? {
                ...ext,
                isEnabled: enabled,
                status: enabled ? 'installed' : 'disabled',
              }
            : ext,
        ),
        statusMessage: enabled ? 'Расширение включено.' : 'Расширение отключено.',
      }));
    } catch (err) {
      set({
        error: `Не удалось переключить состояние расширения: ${formatIpcError(err)}`,
      });
    }
  },

  uninstallExtension: async (id, createCheckpoint) => {
    if (get().isInstalling || get().isRollingBack) {
      return;
    }
    set({ error: null, statusMessage: null });
    try {
      const checkpointId = await invoke<string | null>('cmd_plugins_uninstall', {
        extensionId: id,
        createCheckpoint,
      });
      set((state) => {
        const remaining = state.extensions.filter((ext) => ext.id !== id);
        return {
          extensions: remaining,
          selectedExtensionId:
            state.selectedExtensionId === id
              ? (remaining[0]?.id ?? null)
              : state.selectedExtensionId,
          statusMessage: checkpointId
            ? `Расширение удалено. Создан снимок Sentinel: ${checkpointId}.`
            : 'Расширение удалено.',
        };
      });
      await get().loadCheckpoints();
    } catch (err) {
      set({
        error: `Не удалось удалить расширение: ${formatIpcError(err)}`,
      });
    }
  },

  rollbackCheckpoint: async (checkpointId) => {
    if (get().isRollingBack) {
      return false;
    }
    set({ isRollingBack: true, error: null, statusMessage: null });
    try {
      const result = await invoke<RollbackExtensionResult>('cmd_plugins_rollback_checkpoint', {
        checkpointId,
      });
      set({
        isRollingBack: false,
        auditPreview: null,
        pendingVsixPath: null,
        statusMessage: `Состояние расширений восстановлено из снимка ${result.checkpointId} за ${result.elapsedMs} мс.`,
      });
      await Promise.all([get().loadExtensions(), get().loadCheckpoints()]);
      return true;
    } catch (err) {
      set({
        isRollingBack: false,
        error: `Ошибка отката снимка Sentinel: ${formatIpcError(err)}`,
      });
      return false;
    }
  },

  rollbackLastCheckpoint: async () => {
    const latest = get().checkpoints[0];
    if (!latest) {
      set({ error: 'Нет доступных снимков Sentinel для мгновенного отката.' });
      return false;
    }
    return get().rollbackCheckpoint(latest.checkpointId);
  },

  clearError: () => set({ error: null }),

  reset: () => set({ ...INITIAL_STATE }),
}));
