import '@testing-library/jest-dom/vitest';
import { invoke } from '@tauri-apps/api/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelRecommendationsPanel } from './ModelRecommendationsPanel';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockOpenModelHub = vi.fn().mockResolvedValue(undefined);
const mockStartDownload = vi.fn().mockResolvedValue(undefined);

vi.mock('../../stores/modelHubStore', () => ({
  useModelHubStore: {
    getState: () => ({
      openModelHub: mockOpenModelHub,
    }),
  },
}));

vi.mock('../../stores/downloadStore', () => ({
  useDownloadStore: {
    getState: () => ({
      startDownload: mockStartDownload,
    }),
  },
}));

describe('ModelRecommendationsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(invoke).mockResolvedValue({
      source: 'curated_offline',
      checkedAt: 1700000000,
      hardwareSummary: 'AMD Radeon RX 580 (8.0 ГБ VRAM, бюджет ≤ 7.5 ГБ) • CPU AVX2',
      note: 'Показаны проверенные рекомендации под ваше железо.',
      items: [
        {
          id: 'rec-qwen3-8b',
          modelName: 'Qwen3-8B (Thinking + Code)',
          hfRepoId: 'Qwen/Qwen3-8B-GGUF',
          fileName: 'Qwen3-8B-Q4_K_M.gguf',
          downloadUrl:
            'https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf',
          quantization: 'Q4_K_M',
          estimatedVramMb: 5600,
          fileSizeBytes: 5027784800,
          benchmarkScore: 'LiveCodeBench Top-1 (8B)',
          reason: 'Помещается в 8 ГБ VRAM RX 580.',
          source: 'curated_offline',
          isInstalled: false,
          sha256Checksum: null,
        },
      ],
    });
  });

  it('loads recommendations, allows dismissing and restoring, and triggers direct download', async () => {
    render(<ModelRecommendationsPanel />);

    await waitFor(() => {
      expect(screen.getByText('Qwen3-8B (Thinking + Code)')).toBeInTheDocument();
    });

    // Click download button
    fireEvent.click(screen.getByRole('button', { name: /Скачать/i }));
    await waitFor(() => {
      expect(mockOpenModelHub).toHaveBeenCalledWith('downloads');
      expect(mockStartDownload).toHaveBeenCalledWith(
        expect.objectContaining({
          modelId: 'rec-qwen3-8b',
          fileName: 'Qwen3-8B-Q4_K_M.gguf',
        }),
      );
    });

    // Dismiss recommendation
    fireEvent.click(screen.getByRole('button', { name: /Скрыть рекомендацию/i }));
    expect(screen.queryByTestId('recommendation-card-rec-qwen3-8b')).not.toBeInTheDocument();

    // Restore hidden recommendations
    fireEvent.click(screen.getByRole('button', { name: /Показать скрытые \(1\)/i }));
    expect(screen.getByTestId('recommendation-card-rec-qwen3-8b')).toBeInTheDocument();
  });
});
