import { invoke } from '@tauri-apps/api/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DownloadTaskState, HashProgressPayload } from '../../core/ipc/downloadTypes';
import { useDownloadStore } from '../../stores/downloadStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { DownloadsTab } from './DownloadsTab';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

function makeTask(overrides: Partial<DownloadTaskState> = {}): DownloadTaskState {
  return {
    taskId: 'task-dl-1',
    modelId: 'qwen-2.5-coder-7b-q4_k_m',
    fileName: 'qwen2.5-coder-7b-instruct-q4_k_m.gguf',
    targetPath: 'C:/models/qwen2.5-coder-7b-instruct-q4_k_m.gguf',
    totalBytes: 4_000_000_000,
    downloadedBytes: 2_000_000_000,
    speedBytesPerSec: 32 * 1024 * 1024,
    etaSeconds: 60,
    status: 'downloading',
    expectedSha256: 'a'.repeat(64),
    actualSha256: null,
    errorMessage: null,
    chunks: [
      {
        chunkIndex: 0,
        startByte: 0,
        endByte: 999_999_999,
        downloadedBytes: 1_000_000_000,
        isCompleted: true,
      },
      {
        chunkIndex: 1,
        startByte: 1_000_000_000,
        endByte: 1_999_999_999,
        downloadedBytes: 500_000_000,
        isCompleted: false,
      },
      {
        chunkIndex: 2,
        startByte: 2_000_000_000,
        endByte: 2_999_999_999,
        downloadedBytes: 300_000_000,
        isCompleted: false,
      },
      {
        chunkIndex: 3,
        startByte: 3_000_000_000,
        endByte: 3_999_999_999,
        downloadedBytes: 200_000_000,
        isCompleted: false,
      },
    ],
    ...overrides,
  };
}

describe('DownloadsTab, ActiveDownloadCard & Sha256VerificationBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useDownloadStore.getState().reset();
    useModelHubStore.getState().reset();
  });

  it('renders empty state when there are no downloads', () => {
    render(<DownloadsTab />);

    expect(screen.getByText('Нет активных загрузок')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Перейти в каталог моделей' }));
    expect(useModelHubStore.getState().activeTab).toBe('catalog');
  });

  it('renders 4-segment chunk progress bar and triggers Pause and Cancel actions', async () => {
    const task = makeTask();
    useDownloadStore.setState({ tasks: { [task.taskId]: task } });

    const pausedTask = makeTask({ status: 'paused', speedBytesPerSec: 0, etaSeconds: 0 });
    mockedInvoke.mockResolvedValueOnce(pausedTask).mockResolvedValueOnce(undefined);

    render(<DownloadsTab />);

    const mainProgress = screen.getByRole('progressbar', {
      name: /Общий прогресс загрузки qwen2.5-coder-7b-instruct-q4_k_m.gguf/,
    });
    expect(mainProgress.getAttribute('aria-valuenow')).toBe('50');

    // Verify all 4 HTTP-Range chunk segments are rendered
    expect(screen.getByLabelText('Сегмент 1: 100%')).toBeTruthy();
    expect(screen.getByLabelText('Сегмент 2: 50%')).toBeTruthy();
    expect(screen.getByLabelText('Сегмент 3: 30%')).toBeTruthy();
    expect(screen.getByLabelText('Сегмент 4: 20%')).toBeTruthy();
    expect(screen.getByText(/32\.0 МБ\/с/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Приостановить загрузку/ }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_pause', { taskId: 'task-dl-1' });
    });

    fireEvent.click(screen.getByRole('button', { name: /Отменить загрузку .* и удалить \.part/ }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_cancel', {
        taskId: 'task-dl-1',
        deletePartFile: true,
      });
    });
  });

  it('renders Sha256VerificationBanner when status is verifyingHash', () => {
    const verifyingTask = makeTask({
      status: 'verifyingHash',
      downloadedBytes: 4_000_000_000,
    });
    const hashProgress: HashProgressPayload = {
      taskId: verifyingTask.taskId,
      bytesHashed: 3_000_000_000,
      totalBytes: 4_000_000_000,
      speedMbS: 485.4,
      percent: 75,
    };

    useDownloadStore.setState({
      tasks: { [verifyingTask.taskId]: verifyingTask },
      hashProgress: { [verifyingTask.taskId]: hashProgress },
    });

    render(<DownloadsTab />);

    expect(screen.getByText(/Верификация SHA-256 \(AVX2\): 485\.4 МБ\/с, 75%\.\.\./)).toBeTruthy();
    expect(screen.getByText('a'.repeat(64))).toBeTruthy();
    const hashBar = screen.getByRole('progressbar', {
      name: 'Прогресс потоковой верификации SHA-256',
    });
    expect(hashBar.getAttribute('aria-valuenow')).toBe('75');
  });

  it('renders recovery banner for paused interrupted download and triggers Resume', async () => {
    const pausedTask = makeTask({
      status: 'paused',
      downloadedBytes: 1_600_000_000,
      totalBytes: 4_000_000_000,
    });
    useDownloadStore.setState({ tasks: { [pausedTask.taskId]: pausedTask } });
    mockedInvoke.mockResolvedValueOnce(makeTask({ status: 'downloading' }));

    render(<DownloadsTab />);

    expect(screen.getByText(/Найдена незавершённая загрузка/)).toBeTruthy();
    expect(screen.getByText(/скачано 40%/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Возобновить незавершённую загрузку/ }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_resume', { taskId: 'task-dl-1' });
    });
  });

  it('shows Resume button on network-failed download and calls cmd_download_resume', async () => {
    const failedTask = makeTask({
      status: 'failed',
      downloadedBytes: 2_080_000_000,
      errorMessage: 'Обрыв потока чанка 1: error decoding response body',
    });
    useDownloadStore.setState({ tasks: { [failedTask.taskId]: failedTask } });
    mockedInvoke.mockResolvedValueOnce({ ...failedTask, status: 'downloading' });

    render(<DownloadsTab />);

    const resumeBtn = screen.getByRole('button', {
      name: /Возобновить загрузку qwen2.5-coder-7b-instruct-q4_k_m.gguf/,
    });
    expect(resumeBtn).toBeTruthy();
    fireEvent.click(resumeBtn);

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_resume', { taskId: 'task-dl-1' });
    });
  });

  it('renders CHECKSUM_MISMATCH red alert with delete-and-retry button', async () => {
    const failedTask = makeTask({
      status: 'failed',
      actualSha256: 'f'.repeat(64),
      errorMessage: 'CHECKSUM_MISMATCH: SHA-256 не совпал',
    });
    useDownloadStore.setState({ tasks: { [failedTask.taskId]: failedTask } });
    mockedInvoke.mockResolvedValueOnce(undefined);

    render(<DownloadsTab />);

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('CHECKSUM_MISMATCH');
    expect(alert.textContent).toContain('f'.repeat(64));

    fireEvent.click(
      screen.getByRole('button', { name: /Удалить повреждённый файл .* и перекачать/ }),
    );
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_cancel', {
        taskId: 'task-dl-1',
        deletePartFile: true,
      });
    });
  });

  it('does not request consent on corrupted retry when cancelDownload fails', async () => {
    const failedTask = makeTask({
      status: 'failed',
      actualSha256: 'f'.repeat(64),
      errorMessage: 'CHECKSUM_MISMATCH: SHA-256 не совпал',
    });
    useDownloadStore.setState({ tasks: { [failedTask.taskId]: failedTask } });
    useModelHubStore.setState({
      models: [
        {
          id: failedTask.modelId,
          name: 'Qwen 2.5 Coder 7B Instruct (Q4_K_M)',
          author: 'Qwen',
          quantization: 'Q4_K_M',
          parameterSize: '7B',
          fileSizeBytes: 4_000_000_000,
          sha256: 'a'.repeat(64),
          downloadUrl: 'https://huggingface.co/Qwen/model.gguf',
          contextLengthDefault: 16384,
          recommendedNgl: 28,
          fitCategory: 'gpuFullFit',
          estimatedVramMb: 5900,
          vramMarginMb: 2292,
          expectedTps: '30-34 т/с',
          tags: ['coding'],
          descriptionRu: 'Оптимальная модель для RX 580.',
          hfRepoUrl: 'https://huggingface.co/Qwen',
          isInstalled: false,
          isActive: false,
        },
      ],
    });
    mockedInvoke.mockRejectedValueOnce(new Error('File locked'));

    render(<DownloadsTab />);

    fireEvent.click(
      screen.getByRole('button', { name: /Удалить повреждённый файл .* и перекачать/ }),
    );

    await waitFor(() => {
      expect(useDownloadStore.getState().error).toContain('File locked');
    });
    expect(mockedInvoke).toHaveBeenCalledTimes(1);
    expect(useModelHubStore.getState().consentRequest).toBeNull();
  });

  it('shows Загрузки (N) badge in ModelHubModal and Открыть загрузку button in ModelCatalogTab', async () => {
    const { ModelHubModal } = await import('./ModelHubModal');
    const task = makeTask({ downloadedBytes: 1_000_000_000, totalBytes: 4_000_000_000 });
    useDownloadStore.setState({ tasks: { [task.taskId]: task } });
    useModelHubStore.setState({
      isOpen: true,
      activeTab: 'catalog',
      models: [
        {
          id: 'qwen-2.5-coder-7b-q4_k_m',
          name: 'Qwen 2.5 Coder 7B Instruct (Q4_K_M)',
          author: 'Qwen',
          quantization: 'Q4_K_M',
          parameterSize: '7B',
          fileSizeBytes: 4_000_000_000,
          sha256: 'a'.repeat(64),
          downloadUrl: 'https://huggingface.co/Qwen/model.gguf',
          contextLengthDefault: 16384,
          recommendedNgl: 28,
          fitCategory: 'gpuFullFit',
          estimatedVramMb: 5900,
          vramMarginMb: 2292,
          expectedTps: '30-34 т/с',
          tags: ['coding'],
          descriptionRu: 'Оптимальная модель для RX 580.',
          hfRepoUrl: 'https://huggingface.co/Qwen',
          isInstalled: false,
          isActive: false,
        },
      ],
    });
    mockedInvoke.mockResolvedValueOnce([task]);

    render(<ModelHubModal />);

    expect(screen.getByRole('tab', { name: 'Загрузки (1)' })).toBeTruthy();
    const openDlBtn = screen.getByRole('button', {
      name: /Открыть загрузку модели Qwen 2\.5 Coder 7B/,
    });
    expect(openDlBtn.textContent).toContain('25%');

    fireEvent.click(openDlBtn);
    await waitFor(() => {
      expect(useModelHubStore.getState().activeTab).toBe('downloads');
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_download_get_tasks');
    });
  });
});
