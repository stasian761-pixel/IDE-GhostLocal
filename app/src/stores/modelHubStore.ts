import { invoke } from '@tauri-apps/api/core';
import { type UnlistenFn, listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import type { DownloadTaskState } from '../core/ipc/downloadTypes';
import type {
  CuratedModelMetadata,
  ModelHubFilter,
  ModelHubTab,
  NetworkAuditEntry,
  NetworkConsentRequest,
  NetworkConsentResponse,
  RequestConsentPayload,
  WebPageReadResult,
  WebSearchResultItem,
} from '../core/ipc/modelHubTypes';
import { useDownloadStore } from './downloadStore';
import { useModelRegistryStore } from './modelRegistryStore';

const DUCKDUCKGO_SEARCH_URL = 'https://html.duckduckgo.com/html/';
const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';

export interface ModelHubState {
  isOpen: boolean;
  activeTab: ModelHubTab;
  models: CuratedModelMetadata[];
  activeFilter: ModelHubFilter;
  searchQuery: string;
  hasHfToken: boolean;
  hasTavilyKey: boolean;
  tavilyKeySaving: boolean;
  auditLog: NetworkAuditEntry[];
  consentRequest: NetworkConsentRequest | null;
  pendingDownloadModel: CuratedModelMetadata | null;
  pendingResumeTaskId: string | null;
  isLoading: boolean;
  isSubmittingConsent: boolean;
  isWebLoading: boolean;
  webSearchResults: WebSearchResultItem[];
  webPageResult: WebPageReadResult | null;
  error: string | null;
  statusMessage: string | null;

  openModelHub: (tab?: ModelHubTab) => Promise<void>;
  closeModelHub: () => void;
  setActiveTab: (tab: ModelHubTab) => void;
  setFilter: (filter: ModelHubFilter) => void;
  setSearchQuery: (query: string) => void;
  loadCatalog: (totalVramMb?: number) => Promise<void>;
  checkHfToken: () => Promise<void>;
  saveHfToken: (token: string) => Promise<boolean>;
  checkTavilyKey: () => Promise<void>;
  saveTavilyKey: (apiKey: string) => Promise<boolean>;
  loadAuditLog: (limit?: number) => Promise<void>;
  clearAuditLog: () => Promise<void>;
  requestModelConsent: (model: CuratedModelMetadata) => Promise<NetworkConsentRequest | null>;
  requestResumeConsent: (task: DownloadTaskState) => Promise<NetworkConsentRequest | null>;
  requestWebConsent: (targetUrl: string, purpose: string) => Promise<NetworkConsentRequest | null>;
  submitConsent: (granted: boolean, rememberForSession: boolean) => Promise<boolean>;
  performWebSearch: (query: string, maxResults?: number) => Promise<WebSearchResultItem[]>;
  fetchWebUrl: (url: string) => Promise<WebPageReadResult | null>;
  clearWebPageResult: () => void;
  clearError: () => void;
  initConsentEventListener: () => Promise<UnlistenFn>;
  reset: () => void;
}

const initialState = {
  isOpen: false,
  activeTab: 'catalog' as ModelHubTab,
  models: [] as CuratedModelMetadata[],
  activeFilter: 'all' as ModelHubFilter,
  searchQuery: '',
  hasHfToken: false,
  hasTavilyKey: false,
  tavilyKeySaving: false,
  auditLog: [] as NetworkAuditEntry[],
  consentRequest: null as NetworkConsentRequest | null,
  pendingDownloadModel: null as CuratedModelMetadata | null,
  pendingResumeTaskId: null as string | null,
  isLoading: false,
  isSubmittingConsent: false,
  isWebLoading: false,
  webSearchResults: [] as WebSearchResultItem[],
  webPageResult: null as WebPageReadResult | null,
  error: null as string | null,
  statusMessage: null as string | null,
};

function extractErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isConsentRequiredError(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes('требуется явное согласие') || lower.includes('no_user_consent');
}

export function validateHfTokenFormat(rawToken: string): string | null {
  const trimmed = rawToken.trim();
  if (!trimmed) {
    return 'Введите токен доступа Hugging Face (начинается с hf_).';
  }
  if (!trimmed.startsWith('hf_')) {
    return 'Некорректный формат токена: токен Hugging Face должен начинаться с префикса hf_.';
  }
  if (trimmed.length < 10 || /\s/.test(trimmed)) {
    return 'Токен Hugging Face слишком короткий или содержит пробелы.';
  }
  return null;
}

export function selectFilteredModels(
  models: CuratedModelMetadata[],
  activeFilter: ModelHubFilter,
  searchQuery: string,
): CuratedModelMetadata[] {
  const query = searchQuery.trim().toLowerCase();
  return models.filter((model) => {
    if (activeFilter !== 'all' && model.fitCategory !== activeFilter) {
      return false;
    }
    if (!query) {
      return true;
    }
    const haystack = [
      model.name,
      model.author,
      model.quantization,
      model.parameterSize,
      model.descriptionRu,
      ...model.tags,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

async function invokeConsentRequest(
  payload: RequestConsentPayload,
): Promise<NetworkConsentRequest> {
  return invoke<NetworkConsentRequest>('cmd_model_hub_request_consent', { payload });
}

export const useModelHubStore = create<ModelHubState>((set, get) => ({
  ...initialState,

  openModelHub: async (tab) => {
    set((state) => ({
      isOpen: true,
      activeTab: tab ?? state.activeTab,
      error: null,
    }));
    await Promise.all([
      get().loadCatalog(),
      get().checkHfToken(),
      get().loadAuditLog(),
      useDownloadStore.getState().loadTasks(),
      ...(tab === 'local' ? [useModelRegistryStore.getState().fetchModels()] : []),
    ]);
  },

  closeModelHub: () => {
    set({ isOpen: false });
  },

  setActiveTab: (tab) => {
    set({ activeTab: tab, error: null });
    if (tab === 'audit') {
      void get().loadAuditLog();
      void get().checkHfToken();
    }
    if (tab === 'downloads') {
      void useDownloadStore.getState().loadTasks();
    }
    if (tab === 'local') {
      void useModelRegistryStore.getState().fetchModels();
    }
    if (tab === 'webGateway') {
      void get().checkTavilyKey();
    }
  },

  setFilter: (filter) => {
    set({ activeFilter: filter });
  },

  setSearchQuery: (query) => {
    set({ searchQuery: query });
  },

  loadCatalog: async (totalVramMb) => {
    set({ isLoading: true, error: null });
    try {
      const args = totalVramMb !== undefined ? { totalVramMb } : {};
      const models = await invoke<CuratedModelMetadata[]>('cmd_model_hub_get_catalog', args);
      set({ models: Array.isArray(models) ? models : [], isLoading: false });
    } catch (err) {
      set({
        error: `Не удалось загрузить каталог моделей: ${extractErrorMessage(err)}`,
        isLoading: false,
      });
    }
  },

  checkHfToken: async () => {
    try {
      const hasToken = await invoke<boolean>('cmd_model_hub_has_hf_token');
      set({ hasHfToken: Boolean(hasToken) });
    } catch (err) {
      set({ error: `Не удалось проверить статус HF_TOKEN: ${extractErrorMessage(err)}` });
    }
  },

  saveHfToken: async (token) => {
    const validationError = validateHfTokenFormat(token);
    if (validationError) {
      set({ error: validationError, statusMessage: null });
      return false;
    }

    set({ error: null, statusMessage: null });
    try {
      await invoke<void>('cmd_model_hub_set_hf_token', { token: token.trim() });
      set({
        hasHfToken: true,
        statusMessage: 'Токен Hugging Face зашифрован и сохранён через Windows DPAPI.',
      });
      return true;
    } catch (err) {
      set({
        error: `Не удалось сохранить HF_TOKEN: ${extractErrorMessage(err)}`,
        statusMessage: null,
      });
      return false;
    }
  },

  checkTavilyKey: async () => {
    try {
      const hasKey = await invoke<boolean>('cmd_web_gateway_has_tavily_key');
      set({ hasTavilyKey: Boolean(hasKey) });
    } catch (err) {
      set({ error: `Не удалось проверить статус ключа Tavily: ${extractErrorMessage(err)}` });
    }
  },

  saveTavilyKey: async (apiKey) => {
    const trimmed = apiKey.trim();
    set({ tavilyKeySaving: true, error: null, statusMessage: null });
    try {
      const hasKey = await invoke<boolean>('cmd_web_gateway_set_tavily_key', {
        apiKey: trimmed,
      });
      const enabled = Boolean(hasKey);
      set({
        hasTavilyKey: enabled,
        tavilyKeySaving: false,
        statusMessage: enabled
          ? 'API-ключ Tavily Search зашифрован и сохранён через Windows DPAPI.'
          : 'API-ключ Tavily Search удалён. Активен резервный поиск DuckDuckGo.',
      });
      return enabled;
    } catch (err) {
      set({
        tavilyKeySaving: false,
        error: `Не удалось сохранить ключ Tavily Search: ${extractErrorMessage(err)}`,
        statusMessage: null,
      });
      return false;
    }
  },

  loadAuditLog: async (limit = 50) => {
    try {
      const entries = await invoke<NetworkAuditEntry[]>('cmd_model_hub_get_audit_log', { limit });
      set({ auditLog: Array.isArray(entries) ? entries : [] });
    } catch (err) {
      set({ error: `Не удалось загрузить журнал аудита Shield: ${extractErrorMessage(err)}` });
    }
  },

  requestModelConsent: async (model) => {
    set({ error: null, statusMessage: null });
    const fileName = model.downloadUrl.split('/').pop() ?? `${model.id}.gguf`;
    const payload: RequestConsentPayload = {
      gatewayProfile: 'modelHubHf',
      targetUrl: model.downloadUrl,
      purpose: `Скачивание модели ${model.name} (${model.quantization}) с Hugging Face`,
      fileName,
      fileSizeBytes: model.fileSizeBytes,
      sha256Checksum: model.sha256,
    };
    try {
      const request = await invokeConsentRequest(payload);
      set({ consentRequest: request, pendingDownloadModel: model, pendingResumeTaskId: null });
      return request;
    } catch (err) {
      set({
        pendingDownloadModel: null,
        error: `Ошибка запроса согласия Shield: ${extractErrorMessage(err)}`,
      });
      return null;
    }
  },

  requestResumeConsent: async (task) => {
    set({ error: null, statusMessage: null });
    const catalogModel = get().models.find((m) => m.id === task.modelId);
    const targetUrl = catalogModel?.downloadUrl ?? 'https://huggingface.co/';
    const payload: RequestConsentPayload = {
      gatewayProfile: 'modelHubHf',
      targetUrl,
      purpose: `Возобновление загрузки модели ${task.fileName} с Hugging Face`,
      fileName: task.fileName,
      fileSizeBytes: task.totalBytes,
      sha256Checksum: task.expectedSha256 || null,
    };
    try {
      const request = await invokeConsentRequest(payload);
      set({
        consentRequest: request,
        pendingResumeTaskId: task.taskId,
        pendingDownloadModel: null,
      });
      return request;
    } catch (err) {
      set({
        pendingResumeTaskId: null,
        error: `Ошибка запроса согласия Shield для возобновления: ${extractErrorMessage(err)}`,
      });
      return null;
    }
  },

  requestWebConsent: async (targetUrl, purpose) => {
    set({ error: null, statusMessage: null });
    const payload: RequestConsentPayload = {
      gatewayProfile: 'webSearchReader',
      targetUrl: targetUrl.trim(),
      purpose,
    };
    try {
      const request = await invokeConsentRequest(payload);
      set({ consentRequest: request });
      return request;
    } catch (err) {
      set({ error: `Ошибка запроса согласия Web-шлюза: ${extractErrorMessage(err)}` });
      return null;
    }
  },

  submitConsent: async (granted, rememberForSession) => {
    const pending = get().consentRequest;
    if (!pending || get().isSubmittingConsent) {
      return false;
    }
    set({ isSubmittingConsent: true, error: null });
    const response: NetworkConsentResponse = {
      requestId: pending.requestId,
      granted,
      rememberForSession,
    };
    try {
      const allowed = await invoke<boolean>('cmd_model_hub_submit_consent', { response });
      const isHfApproved = allowed && pending.gatewayProfile === 'modelHubHf';
      const resumeTaskId = isHfApproved ? get().pendingResumeTaskId : null;
      const targetModel =
        isHfApproved && !resumeTaskId
          ? (get().pendingDownloadModel ??
            get().models.find((m) => m.downloadUrl === pending.targetUrl) ??
            null)
          : null;
      const shouldOpenDownloads = Boolean(resumeTaskId || targetModel);
      set((state) => ({
        consentRequest: null,
        pendingDownloadModel: null,
        pendingResumeTaskId: null,
        isSubmittingConsent: false,
        activeTab: shouldOpenDownloads ? 'downloads' : state.activeTab,
        statusMessage: allowed
          ? `Доступ к ${pending.targetHost} разрешён${rememberForSession ? ' на текущую сессию' : ' (разово)'}.`
          : `Доступ к ${pending.targetHost} отклонён. Режим Air-Gapped сохранён.`,
      }));
      void get().loadAuditLog();
      if (resumeTaskId) {
        void useDownloadStore.getState().resumeDownload(resumeTaskId);
      } else if (targetModel) {
        void useDownloadStore.getState().startDownload({
          modelId: targetModel.id,
          downloadUrl: targetModel.downloadUrl,
          expectedSha256: targetModel.sha256,
          fileName: pending.fileName,
        });
      }
      return allowed;
    } catch (err) {
      set({
        isSubmittingConsent: false,
        pendingDownloadModel: null,
        pendingResumeTaskId: null,
        error: `Не удалось передать решение Shield: ${extractErrorMessage(err)}`,
      });
      return false;
    }
  },

  performWebSearch: async (query, maxResults = 5) => {
    if (get().isWebLoading) {
      return [];
    }
    const trimmed = query.trim();
    if (!trimmed) {
      set({ error: 'Введите поисковый запрос для веб-поиска.' });
      return [];
    }
    set({
      isWebLoading: true,
      error: null,
      statusMessage: null,
      webPageResult: null,
      webSearchResults: [],
    });
    try {
      const results = await invoke<WebSearchResultItem[]>('cmd_web_gateway_search', {
        query: trimmed,
        maxResults,
      });
      const safeResults = Array.isArray(results) ? results : [];
      set({
        webSearchResults: safeResults,
        isWebLoading: false,
        statusMessage: `Найдено результатов: ${safeResults.length}.`,
      });
      void get().loadAuditLog();
      return safeResults;
    } catch (err) {
      const message = extractErrorMessage(err);
      set({ isWebLoading: false, error: message });
      if (isConsentRequiredError(message)) {
        const consentUrl = get().hasTavilyKey ? TAVILY_SEARCH_URL : DUCKDUCKGO_SEARCH_URL;
        await get().requestWebConsent(consentUrl, `Веб-поиск (Read-Only) по запросу: «${trimmed}»`);
      }
      return [];
    }
  },

  fetchWebUrl: async (url) => {
    if (get().isWebLoading) {
      return null;
    }
    const trimmed = url.trim();
    if (!trimmed) {
      set({ error: 'Введите HTTPS URL страницы для чтения.' });
      return null;
    }
    set({
      isWebLoading: true,
      error: null,
      statusMessage: null,
      webPageResult: null,
      webSearchResults: [],
    });
    try {
      const result = await invoke<WebPageReadResult>('cmd_web_gateway_fetch_url', {
        targetUrl: trimmed,
      });
      set({
        webPageResult: result,
        isWebLoading: false,
        statusMessage: `Страница ${result.host} успешно прочитана (${result.contentLength} симв.).`,
      });
      void get().loadAuditLog();
      return result;
    } catch (err) {
      const message = extractErrorMessage(err);
      set({ isWebLoading: false, error: message });
      if (isConsentRequiredError(message)) {
        await get().requestWebConsent(trimmed, `Чтение страницы (Read-Only): ${trimmed}`);
      }
      return null;
    }
  },

  clearAuditLog: async () => {
    try {
      await invoke<number>('cmd_model_hub_clear_audit_log');
      set({
        auditLog: [],
        statusMessage: 'Журнал аудита Air-Gapped Shield очищен.',
        error: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ error: `Не удалось очистить журнал Shield: ${msg}` });
    }
  },

  clearWebPageResult: () => {
    set({ webPageResult: null });
  },

  clearError: () => {
    set({ error: null });
  },

  initConsentEventListener: async () => {
    try {
      const unlisten = await listen<NetworkConsentRequest>(
        'shield://show-consent-modal',
        (event) => {
          set({ consentRequest: event.payload });
        },
      );
      return unlisten;
    } catch {
      return () => {};
    }
  },

  reset: () => {
    set({ ...initialState });
  },
}));
