import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DownloadTaskState } from '../core/ipc/downloadTypes';
import type {
  CuratedModelMetadata,
  NetworkAuditEntry,
  NetworkConsentRequest,
  WebPageReadResult,
  WebSearchResultItem,
} from '../core/ipc/modelHubTypes';
import { useDownloadStore } from './downloadStore';
import { selectFilteredModels, useModelHubStore, validateHfTokenFormat } from './modelHubStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);
const mockedListen = vi.mocked(listen);

const MOCK_MODELS: CuratedModelMetadata[] = [
  {
    id: 'qwen-2.5-coder-7b-q4_k_m',
    name: 'Qwen 2.5 Coder 7B Instruct (Q4_K_M)',
    author: 'Qwen',
    quantization: 'Q4_K_M',
    parameterSize: '7B',
    fileSizeBytes: 4_683_073_952,
    sha256: 'a8f94d12c7e3b6f09e51d2a47c8e1b90f3a4d5c6e7b8a90123456789abcd31c2',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/qwen2.5-coder-7b-instruct-q4_k_m.gguf',
    contextLengthDefault: 16384,
    recommendedNgl: 28,
    fitCategory: 'gpuFullFit',
    estimatedVramMb: 5900,
    vramMarginMb: 2292,
    expectedTps: '30-34 т/с',
    tags: ['coding', 'rx580-fit'],
    descriptionRu: 'Оптимальная модель для RX 580.',
    hfRepoUrl: 'https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF',
    isInstalled: true,
    isActive: true,
  },
  {
    id: 'nomic-embed-text-v1.5',
    name: 'nomic-embed-text-v1.5 (CPU AVX2 RAG)',
    author: 'Nomic AI',
    quantization: 'Q8_0',
    parameterSize: '0.14B',
    fileSizeBytes: 146_014_208,
    sha256: 'e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0773f',
    downloadUrl:
      'https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF/resolve/main/nomic-embed-text-v1.5.Q8_0.gguf',
    contextLengthDefault: 8192,
    recommendedNgl: 0,
    fitCategory: 'cpuOnly',
    estimatedVramMb: 0,
    vramMarginMb: 8192,
    expectedTps: 'CPU AVX2 (0 MB VRAM)',
    tags: ['rag', 'cpu-only'],
    descriptionRu: 'Эмбеддинги строго на CPU Xeon.',
    hfRepoUrl: 'https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF',
    isInstalled: false,
    isActive: false,
  },
];

const MOCK_CONSENT: NetworkConsentRequest = {
  requestId: 'req-123',
  gatewayProfile: 'modelHubHf',
  targetHost: 'huggingface.co',
  targetUrl: MOCK_MODELS[0].downloadUrl,
  resolvedIp: null,
  fileName: 'qwen2.5-coder-7b-instruct-q4_k_m.gguf',
  fileSizeBytes: MOCK_MODELS[0].fileSizeBytes,
  sha256Checksum: MOCK_MODELS[0].sha256,
  purpose: 'Скачивание модели',
  timestamp: 1700000000,
};

describe('modelHubStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useModelHubStore.getState().reset();
    useDownloadStore.getState().reset();
  });

  it('loads curated catalog via cmd_model_hub_get_catalog', async () => {
    mockedInvoke.mockResolvedValueOnce(MOCK_MODELS);

    await useModelHubStore.getState().loadCatalog(8192);

    expect(mockedInvoke).toHaveBeenCalledWith('cmd_model_hub_get_catalog', { totalVramMb: 8192 });
    const state = useModelHubStore.getState();
    expect(state.models).toHaveLength(2);
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  it('sets error when loadCatalog fails', async () => {
    mockedInvoke.mockRejectedValueOnce(new Error('DB locked'));

    await useModelHubStore.getState().loadCatalog();

    expect(useModelHubStore.getState().error).toContain('DB locked');
    expect(useModelHubStore.getState().isLoading).toBe(false);
  });

  it('filters models by fitCategory and search query', () => {
    expect(selectFilteredModels(MOCK_MODELS, 'all', '')).toHaveLength(2);
    expect(selectFilteredModels(MOCK_MODELS, 'gpuFullFit', '')).toHaveLength(1);
    expect(selectFilteredModels(MOCK_MODELS, 'cpuOnly', '')).toHaveLength(1);
    expect(selectFilteredModels(MOCK_MODELS, 'all', 'nomic')).toHaveLength(1);
    expect(selectFilteredModels(MOCK_MODELS, 'gpuCpuHybrid', '')).toHaveLength(0);
  });

  it('validates HF_TOKEN format before invoking IPC', async () => {
    expect(validateHfTokenFormat('')).not.toBeNull();
    expect(validateHfTokenFormat('bad_token_123456')).not.toBeNull();
    expect(validateHfTokenFormat('hf_short')).not.toBeNull();
    expect(validateHfTokenFormat('hf_valid token 12345')).not.toBeNull();
    expect(validateHfTokenFormat('hf_validToken123456')).toBeNull();

    const ok = await useModelHubStore.getState().saveHfToken('invalid_prefix_token');
    expect(ok).toBe(false);
    expect(mockedInvoke).not.toHaveBeenCalled();
    expect(useModelHubStore.getState().error).toContain('hf_');
  });

  it('saves valid HF_TOKEN through DPAPI IPC', async () => {
    mockedInvoke.mockResolvedValueOnce(undefined);

    const ok = await useModelHubStore.getState().saveHfToken('  hf_secretToken12345  ');
    expect(ok).toBe(true);
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_model_hub_set_hf_token', {
      token: 'hf_secretToken12345',
    });
    expect(useModelHubStore.getState().hasHfToken).toBe(true);
    expect(useModelHubStore.getState().statusMessage).toContain('DPAPI');
  });

  it('requests model consent and submits approval / rejection', async () => {
    const auditEntries: NetworkAuditEntry[] = [
      {
        id: 'audit-1',
        domain: 'huggingface.co',
        profile: 'model_hub_hf',
        action: 'consent_granted',
        allowed: true,
        reason: 'CONSENT_GRANTED_SESSION',
        createdAt: '2026-12-05 10:00:00',
      },
    ];

    mockedInvoke
      .mockResolvedValueOnce(MOCK_CONSENT)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(auditEntries);

    const req = await useModelHubStore.getState().requestModelConsent(MOCK_MODELS[0]);
    expect(req?.requestId).toBe('req-123');
    expect(useModelHubStore.getState().consentRequest?.targetHost).toBe('huggingface.co');

    const allowed = await useModelHubStore.getState().submitConsent(true, true);
    expect(allowed).toBe(true);
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_model_hub_submit_consent', {
      response: {
        requestId: 'req-123',
        granted: true,
        rememberForSession: true,
      },
    });
    expect(useModelHubStore.getState().consentRequest).toBeNull();
    expect(useModelHubStore.getState().statusMessage).toContain('на текущую сессию');
    expect(useModelHubStore.getState().activeTab).toBe('downloads');
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_start', {
      request: {
        modelId: MOCK_MODELS[0].id,
        downloadUrl: MOCK_MODELS[0].downloadUrl,
        expectedSha256: MOCK_MODELS[0].sha256,
        fileName: MOCK_CONSENT.fileName,
      },
    });
  });

  it('handles consent rejection cleanly', async () => {
    useModelHubStore.setState({ consentRequest: MOCK_CONSENT });
    mockedInvoke.mockResolvedValueOnce(false).mockResolvedValueOnce([]);

    const allowed = await useModelHubStore.getState().submitConsent(false, false);
    expect(allowed).toBe(false);
    expect(useModelHubStore.getState().consentRequest).toBeNull();
    expect(useModelHubStore.getState().statusMessage).toContain('отклонён');
  });

  it('performs web search and auto-requests consent when blocked by Shield', async () => {
    const webConsent: NetworkConsentRequest = {
      ...MOCK_CONSENT,
      requestId: 'req-web-1',
      gatewayProfile: 'webSearchReader',
      targetHost: 'html.duckduckgo.com',
      targetUrl: 'https://html.duckduckgo.com/html/',
      fileName: null,
      fileSizeBytes: 0,
      sha256Checksum: null,
    };

    mockedInvoke
      .mockRejectedValueOnce(
        'BLOCKED_BY_AIR_GAPPED_SHIELD: требуется явное согласие пользователя для веб-поиска',
      )
      .mockResolvedValueOnce(webConsent);

    const empty = await useModelHubStore.getState().performWebSearch('tauri ipc');
    expect(empty).toEqual([]);
    expect(useModelHubStore.getState().consentRequest?.gatewayProfile).toBe('webSearchReader');

    const hits: WebSearchResultItem[] = [
      { title: 'Tauri Docs', url: 'https://v2.tauri.app', snippet: 'IPC guide' },
    ];
    mockedInvoke.mockResolvedValueOnce(hits).mockResolvedValueOnce([]);

    const found = await useModelHubStore.getState().performWebSearch('tauri ipc');
    expect(found).toHaveLength(1);
    expect(useModelHubStore.getState().webSearchResults[0].title).toBe('Tauri Docs');
  });

  it('requests Shield consent for api.tavily.com when hasTavilyKey is true and manages Tavily key', async () => {
    mockedInvoke.mockResolvedValueOnce(true);
    await useModelHubStore.getState().checkTavilyKey();
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_web_gateway_has_tavily_key');
    expect(useModelHubStore.getState().hasTavilyKey).toBe(true);

    const tavilyConsent: NetworkConsentRequest = {
      ...MOCK_CONSENT,
      requestId: 'req-tavily-1',
      gatewayProfile: 'webSearchReader',
      targetHost: 'api.tavily.com',
      targetUrl: 'https://api.tavily.com/search',
      fileName: null,
      fileSizeBytes: 0,
      sha256Checksum: null,
    };

    mockedInvoke
      .mockRejectedValueOnce(
        'BLOCKED_BY_AIR_GAPPED_SHIELD: требуется явное согласие пользователя для Tavily',
      )
      .mockResolvedValueOnce(tavilyConsent);

    const empty = await useModelHubStore.getState().performWebSearch('rust 1.85');
    expect(empty).toEqual([]);
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_model_hub_request_consent', {
      payload: {
        gatewayProfile: 'webSearchReader',
        targetUrl: 'https://api.tavily.com/search',
        purpose: 'Веб-поиск (Read-Only) по запросу: «rust 1.85»',
      },
    });
    expect(useModelHubStore.getState().consentRequest?.targetHost).toBe('api.tavily.com');

    mockedInvoke.mockResolvedValueOnce(false);
    const cleared = await useModelHubStore.getState().saveTavilyKey('');
    expect(cleared).toBe(false);
    expect(mockedInvoke).toHaveBeenCalledWith('cmd_web_gateway_set_tavily_key', { apiKey: '' });
    expect(useModelHubStore.getState().hasTavilyKey).toBe(false);
  });

  it('fetches web URL and auto-requests consent when NO_USER_CONSENT is returned', async () => {
    const page: WebPageReadResult = {
      url: 'https://docs.rs/rusqlite',
      host: 'docs.rs',
      title: 'rusqlite - Rust',
      contentText: 'SQLite bindings for Rust',
      contentLength: 24,
      truncated: false,
      fetchedAt: '2026-12-05T10:00:00Z',
    };

    mockedInvoke.mockResolvedValueOnce(page).mockResolvedValueOnce([]);
    const fetched = await useModelHubStore.getState().fetchWebUrl('https://docs.rs/rusqlite');
    expect(fetched?.title).toBe('rusqlite - Rust');
    expect(useModelHubStore.getState().webPageResult?.host).toBe('docs.rs');

    mockedInvoke
      .mockRejectedValueOnce('BLOCKED_BY_AIR_GAPPED_SHIELD: NO_USER_CONSENT')
      .mockResolvedValueOnce({
        ...MOCK_CONSENT,
        requestId: 'req-url-2',
        gatewayProfile: 'webSearchReader',
        targetHost: 'example.com',
        targetUrl: 'https://example.com',
      });

    const blocked = await useModelHubStore.getState().fetchWebUrl('https://example.com');
    expect(blocked).toBeNull();
    expect(useModelHubStore.getState().consentRequest?.targetHost).toBe('example.com');
  });

  it('subscribes to shield://show-consent-modal and returns unlisten handle', async () => {
    const unlistenMock = vi.fn();
    let capturedHandler: ((event: { payload: NetworkConsentRequest }) => void) | undefined;

    mockedListen.mockImplementationOnce(async (_eventName, handler) => {
      capturedHandler = handler as (event: { payload: NetworkConsentRequest }) => void;
      return unlistenMock;
    });

    const unlisten = await useModelHubStore.getState().initConsentEventListener();
    expect(mockedListen).toHaveBeenCalledWith('shield://show-consent-modal', expect.any(Function));

    capturedHandler?.({ payload: MOCK_CONSENT });
    expect(useModelHubStore.getState().consentRequest?.requestId).toBe('req-123');

    unlisten();
    expect(unlistenMock).toHaveBeenCalledTimes(1);
  });

  it('guards against re-entrancy in submitConsent, performWebSearch and fetchWebUrl', async () => {
    useModelHubStore.setState({
      consentRequest: MOCK_CONSENT,
      isSubmittingConsent: true,
      isWebLoading: true,
    });

    const consentResult = await useModelHubStore.getState().submitConsent(true, true);
    expect(consentResult).toBe(false);

    const searchResult = await useModelHubStore.getState().performWebSearch('rust');
    expect(searchResult).toEqual([]);

    const fetchResult = await useModelHubStore.getState().fetchWebUrl('https://docs.rs');
    expect(fetchResult).toBeNull();

    expect(mockedInvoke).not.toHaveBeenCalled();
  });

  it('recovers interrupted download via Shield consent cycle (resume -> blocked -> consent -> resume)', async () => {
    const pausedTask: DownloadTaskState = {
      taskId: 'task-crash-1',
      modelId: MOCK_MODELS[0].id,
      fileName: 'qwen2.5-coder-7b-instruct-q4_k_m.gguf',
      targetPath: 'C:/models/qwen2.5-coder-7b-instruct-q4_k_m.gguf',
      totalBytes: MOCK_MODELS[0].fileSizeBytes,
      downloadedBytes: 1_500_000_000,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      status: 'paused',
      expectedSha256: MOCK_MODELS[0].sha256,
      actualSha256: null,
      errorMessage: null,
      chunks: [],
    };
    const resumedTask: DownloadTaskState = { ...pausedTask, status: 'downloading' };

    useModelHubStore.setState({ models: MOCK_MODELS, activeTab: 'catalog' });
    useDownloadStore.setState({ tasks: { [pausedTask.taskId]: pausedTask } });

    mockedInvoke
      .mockRejectedValueOnce('BLOCKED_BY_AIR_GAPPED_SHIELD: NO_USER_CONSENT')
      .mockResolvedValueOnce(MOCK_CONSENT)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(resumedTask);

    // 1. First resume fails due to missing session consent after IDE restart
    const firstAttempt = await useDownloadStore.getState().resumeDownload(pausedTask.taskId);
    expect(firstAttempt).toBeNull();
    expect(useDownloadStore.getState().error).toBeNull();
    expect(useModelHubStore.getState().consentRequest?.requestId).toBe(MOCK_CONSENT.requestId);
    expect(useModelHubStore.getState().pendingResumeTaskId).toBe(pausedTask.taskId);

    // 2. User approves Shield consent -> automatically retries cmd_download_resume
    const allowed = await useModelHubStore.getState().submitConsent(true, true);
    expect(allowed).toBe(true);
    expect(useModelHubStore.getState().pendingResumeTaskId).toBeNull();
    expect(useModelHubStore.getState().activeTab).toBe('downloads');

    // Wait microtasks for fire-and-forget resumeDownload
    await vi.waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_resume', {
        taskId: pausedTask.taskId,
      });
      expect(useDownloadStore.getState().tasks[pausedTask.taskId]?.status).toBe('downloading');
    });
  });
});
