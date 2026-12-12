import { invoke } from '@tauri-apps/api/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CuratedModelMetadata,
  NetworkAuditEntry,
  NetworkConsentRequest,
} from '../../core/ipc/modelHubTypes';
import { useModelHubStore } from '../../stores/modelHubStore';
import { AirGappedConsentModal } from './AirGappedConsentModal';
import { ModelHubModal } from './ModelHubModal';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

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
    descriptionRu: 'Оптимальная кодовая модель для AMD RX 580.',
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
    descriptionRu: 'Векторная модель для локального RAG без расхода VRAM.',
    hfRepoUrl: 'https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF',
    isInstalled: false,
    isActive: false,
  },
];

const MOCK_CONSENT: NetworkConsentRequest = {
  requestId: 'req-consent-1',
  gatewayProfile: 'modelHubHf',
  targetHost: 'huggingface.co',
  targetUrl: MOCK_MODELS[0].downloadUrl,
  resolvedIp: null,
  fileName: 'qwen2.5-coder-7b-instruct-q4_k_m.gguf',
  fileSizeBytes: MOCK_MODELS[0].fileSizeBytes,
  sha256Checksum: MOCK_MODELS[0].sha256,
  purpose: 'Скачивание Qwen 2.5 Coder 7B',
  timestamp: 1700000000,
};

const MOCK_AUDIT: NetworkAuditEntry[] = [
  {
    id: 'a-1',
    domain: 'huggingface.co',
    profile: 'model_hub_hf',
    action: 'consent_granted',
    allowed: true,
    reason: 'CONSENT_GRANTED_SESSION',
    createdAt: '2026-12-05 12:00:00',
  },
  {
    id: 'a-2',
    domain: 'evil.example.com',
    profile: 'web_search_reader',
    action: 'web_fetch',
    allowed: false,
    reason: 'NO_USER_CONSENT',
    createdAt: '2026-12-05 12:01:00',
  },
];

describe('ModelHubModal & AirGappedConsentModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useModelHubStore.getState().reset();
  });

  it('does not render when closed', () => {
    const { container } = render(<ModelHubModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders loading skeleton, error banner, catalog cards and empty filter state', () => {
    useModelHubStore.setState({
      isOpen: true,
      isLoading: true,
      error: 'Сбой соединения с БД',
    });

    render(<ModelHubModal />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByLabelText('Загрузка каталога моделей')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Сбой соединения с БД');

    // Switch to loaded state with 2 models
    act(() => {
      useModelHubStore.setState({ isLoading: false, error: null, models: MOCK_MODELS });
    });
    expect(screen.getByText('Qwen 2.5 Coder 7B Instruct (Q4_K_M)')).toBeTruthy();
    expect(screen.getByText('nomic-embed-text-v1.5 (CPU AVX2 RAG)')).toBeTruthy();
    expect(screen.getByText('Активна в VRAM')).toBeTruthy();

    // Filter by CPU RAG 0 MB VRAM
    fireEvent.click(screen.getByRole('button', { name: 'CPU RAG 0 МБ VRAM' }));
    expect(screen.queryByText('Qwen 2.5 Coder 7B Instruct (Q4_K_M)')).toBeNull();
    expect(screen.getByText('nomic-embed-text-v1.5 (CPU AVX2 RAG)')).toBeTruthy();

    // Filter by Hybrid -> empty state with reset button
    fireEvent.click(screen.getByRole('button', { name: 'Гибрид GPU+CPU' }));
    expect(screen.getByText('По выбранным фильтрам модели не найдены')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    expect(screen.getByText('Qwen 2.5 Coder 7B Instruct (Q4_K_M)')).toBeTruthy();
  });

  it('handles AirGappedConsentModal keyboard shortcuts without closing parent ModelHubModal', async () => {
    useModelHubStore.setState({
      isOpen: true,
      models: MOCK_MODELS,
      consentRequest: MOCK_CONSENT,
    });
    mockedInvoke.mockResolvedValueOnce(false).mockResolvedValueOnce([]);

    render(
      <>
        <ModelHubModal />
        <AirGappedConsentModal />
      </>,
    );

    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByText('Model Hub (Hugging Face)')).toBeTruthy();
    expect(
      screen.getByText(/Ваш исходный код, промпты и ключи не покидают компьютер/),
    ).toBeTruthy();

    // Pressing Escape rejects consent and keeps parent ModelHubModal open
    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_model_hub_submit_consent', {
        response: {
          requestId: 'req-consent-1',
          granted: false,
          rememberForSession: false,
        },
      });
    });
    expect(useModelHubStore.getState().consentRequest).toBeNull();
    expect(useModelHubStore.getState().isOpen).toBe(true);

    // Pressing Escape again (when consent is closed) closes ModelHubModal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useModelHubStore.getState().isOpen).toBe(false);
  });

  it('submits granted=true with rememberForSession on Enter in AirGappedConsentModal', async () => {
    useModelHubStore.setState({ consentRequest: MOCK_CONSENT });
    mockedInvoke.mockResolvedValueOnce(true).mockResolvedValueOnce([]);

    render(<AirGappedConsentModal />);

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);
    fireEvent.keyDown(window, { key: 'Enter' });

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_model_hub_submit_consent', {
        response: {
          requestId: 'req-consent-1',
          granted: true,
          rememberForSession: true,
        },
      });
    });
  });

  it('does not approve consent when pressing Enter on close button and resets rememberForSession on new requestId', () => {
    useModelHubStore.setState({ consentRequest: MOCK_CONSENT });

    render(<AirGappedConsentModal />);

    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);

    const closeButton = screen.getByRole('button', {
      name: 'Отклонить и закрыть окно согласия',
    });
    closeButton.focus();
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(mockedInvoke).not.toHaveBeenCalled();

    // Switching to a new consent requestId must reset rememberForSession checkbox
    act(() => {
      useModelHubStore.setState({
        consentRequest: { ...MOCK_CONSENT, requestId: 'req-consent-2' },
      });
    });
    const nextCheckbox = screen.getByRole('checkbox') as HTMLInputElement;
    expect(nextCheckbox.checked).toBe(false);
  });

  it('renders WebGatewayTab search results and reads selected URL', async () => {
    useModelHubStore.setState({
      isOpen: true,
      activeTab: 'webGateway',
    });

    mockedInvoke
      .mockResolvedValueOnce(false) // cmd_web_gateway_has_tavily_key on WebGatewayTab mount
      .mockResolvedValueOnce([
        {
          title: 'Rust Documentation',
          url: 'https://doc.rust-lang.org/',
          snippet: 'Official Rust docs',
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({
        url: 'https://doc.rust-lang.org/',
        host: 'doc.rust-lang.org',
        title: 'The Rust Programming Language',
        contentText: 'Systems programming language.',
        contentLength: 29,
        truncated: false,
        fetchedAt: '2026-12-05T12:00:00Z',
      })
      .mockResolvedValueOnce([]);

    render(<ModelHubModal />);

    const searchInput = screen.getByLabelText(/Веб-поиск документации/);
    fireEvent.change(searchInput, { target: { value: 'rust docs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Искать через Shield' }));

    await waitFor(() => {
      expect(screen.getByText('Rust Documentation')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Прочитать страницу Rust Documentation/ }));

    await waitFor(() => {
      expect(screen.getByText('The Rust Programming Language')).toBeTruthy();
      expect(screen.getByText('Systems programming language.')).toBeTruthy();
    });
  });

  it('renders ShieldAuditTab with DPAPI HF_TOKEN form and audit log table', async () => {
    useModelHubStore.setState({
      isOpen: true,
      activeTab: 'audit',
      hasHfToken: false,
      auditLog: MOCK_AUDIT,
    });
    mockedInvoke.mockResolvedValueOnce(undefined);

    render(<ModelHubModal />);

    expect(screen.getByText('huggingface.co')).toBeTruthy();
    expect(screen.getByText('evil.example.com')).toBeTruthy();
    expect(screen.getByText('Разрешено')).toBeTruthy();
    expect(screen.getByText('Заблокировано')).toBeTruthy();

    const tokenInput = screen.getByLabelText('Токен доступа Hugging Face') as HTMLInputElement;
    expect(tokenInput.type).toBe('password');

    fireEvent.change(tokenInput, { target: { value: 'hf_testToken123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить токен (DPAPI)' }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_model_hub_set_hf_token', {
        token: 'hf_testToken123456',
      });
      expect(screen.getByText('Токен защищён Windows DPAPI')).toBeTruthy();
    });
  });
});
