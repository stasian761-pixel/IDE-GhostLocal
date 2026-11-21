import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemHardwareReport } from '../../core/ipc/types';
import { HardwareAuditStep } from './HardwareAuditStep';

// Mock Tauri invoke core API
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockReport: SystemHardwareReport = {
  gpu: {
    name: 'AMD Radeon RX 580 2048SP',
    vendorId: 0x1002,
    deviceId: 0x6fdf,
    vramTotalMb: 8192,
    vramFreeMb: 7742,
    hasVulkan: true,
    vulkanApiVersion: '1.3.268',
    isTargetPolaris: true,
  },
  cpu: {
    brand: 'Intel(R) Xeon(R) CPU E5-2630 v4 @ 2.20GHz',
    physicalCores: 10,
    logicalThreads: 20,
    hasAvx: true,
    hasAvx2: true,
    hasFma: true,
    hasAvx512: false,
  },
  totalRamMb: 24576,
  freeRamMb: 18432,
  binary: {
    binaryPath: 'bin/llama-server.exe',
    exists: true,
    fileSizeBytes: 24500000,
    isExecutable: true,
    sha256Hash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0',
    isCompatibleAvx2: true,
    errorMessage: null,
  },
  auditTimestamp: '2026-11-21T15:30:00Z',
  isOptimalProfile: true,
  scanDurationMs: 145,
};

describe('HardwareAuditStep Component (TASK-006 / FEAT-SCR03-006)', () => {
  const onCompleteMock = vi.fn();
  const onBackMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders loading state initially before IPC resolution', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    // Return a pending promise
    vi.mocked(invoke).mockReturnValue(new Promise(() => {}));

    render(<HardwareAuditStep onComplete={onCompleteMock} onBack={onBackMock} />);

    expect(screen.getByText(/Опрос видеодрайвера AMD Vulkan, PE-заголовков/i)).toBeDefined();
  });

  it('renders hardware diagnostic cards upon successful audit', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockResolvedValue(mockReport);

    render(<HardwareAuditStep onComplete={onCompleteMock} onBack={onBackMock} />);

    await waitFor(() => {
      expect(screen.getByText('AMD Radeon RX 580 2048SP')).toBeDefined();
    });

    // Check GPU specs
    expect(screen.getByText(/8192 МБ/i)).toBeDefined();
    expect(screen.getByText(/Vulkan 1.3.268/i)).toBeDefined();
    expect(screen.getByText(/28 слоев в VRAM/i)).toBeDefined();

    // Check CPU specs
    expect(screen.getByText(/Intel\(R\) Xeon\(R\) CPU E5-2630 v4/i)).toBeDefined();
    expect(screen.getByText(/10 физ. ядер/i)).toBeDefined();
    expect(screen.getByText(/20 потоков/i)).toBeDefined();
    expect(screen.getByText(/AVX-512 отключен/i)).toBeDefined();

    // Check RAM & Binary
    expect(screen.getByText(/24 ГБ DDR4/i)).toBeDefined();
    expect(screen.getByText(/Бинарный модуль верифицирован/i)).toBeDefined();
    expect(screen.getByText(/Оптимальный профиль RX 580/i)).toBeDefined();
  });

  it('calls onComplete when continue button is clicked', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockResolvedValue(mockReport);

    render(<HardwareAuditStep onComplete={onCompleteMock} onBack={onBackMock} />);

    await waitFor(() => {
      expect(screen.getByText('AMD Radeon RX 580 2048SP')).toBeDefined();
    });

    const continueBtn = screen.getByRole('button', { name: /Продолжить к выбору модели/i });
    fireEvent.click(continueBtn);

    expect(onCompleteMock).toHaveBeenCalledTimes(1);
  });

  it('handles retry button to re-trigger audit scan', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockResolvedValue(mockReport);

    render(<HardwareAuditStep onComplete={onCompleteMock} onBack={onBackMock} />);

    await waitFor(() => {
      expect(screen.getByText('AMD Radeon RX 580 2048SP')).toBeDefined();
    });

    const retryBtn = screen.getByRole('button', { name: /Повторить аппаратный скрининг/i });
    fireEvent.click(retryBtn);

    // Initial load + 1 retry
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('renders error alert when IPC command rejects and allows retry', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    vi.mocked(invoke).mockRejectedValue('Ошибка опроса видеоадаптера DXGI');

    render(<HardwareAuditStep onComplete={onCompleteMock} onBack={onBackMock} />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeDefined();
    });
    expect(screen.getByText(/Ошибка опроса видеоадаптера DXGI/i)).toBeDefined();

    // Mock successful retry
    vi.mocked(invoke).mockResolvedValue(mockReport);
    const retryBtn = screen.getByRole('button', { name: /Попробовать снова/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('AMD Radeon RX 580 2048SP')).toBeDefined();
    });
  });
});
