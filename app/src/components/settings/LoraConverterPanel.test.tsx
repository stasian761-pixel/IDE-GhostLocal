import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  LoraConvertProgressEvent,
  LoraConvertResult,
  PeftLoraMetadata,
} from '../../core/ipc/types';
import { LoraConverterPanel } from './LoraConverterPanel';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(),
}));

const mockMetadataOffline: PeftLoraMetadata = {
  peftDir: 'C:/models/loras/qwythos_v2_lora_final',
  weightsFile: 'adapter_model.safetensors',
  weightsSizeMb: 148,
  baseModelNameOrPath: 'empero-ai/Qwythos-9B-v2',
  r: 16,
  loraAlpha: 32,
  peftType: 'LORA',
  targetModules: ['q_proj', 'v_proj'],
  hasLocalBaseConfig: true,
  localBaseConfigDir: 'C:/AppData/LocalGhost/models/base_configs/empero-ai__Qwythos-9B-v2',
};

const mockMetadataNeedsConfig: PeftLoraMetadata = {
  ...mockMetadataOffline,
  hasLocalBaseConfig: false,
};

const mockCompletedResult: LoraConvertResult = {
  status: 'completed',
  outputGgufPath: 'C:/models/loras/qwythos_v2_lora_final.gguf',
  fileSizeMb: 152,
  consentRepoId: null,
  attachedAdapter: {
    id: 'lora-new-1',
    modelId: 'qwythos-9b-v2',
    displayName: 'qwythos_v2_lora_final.gguf',
    loraGgufPath: 'C:/models/loras/qwythos_v2_lora_final.gguf',
    scale: 1.0,
    isEnabled: true,
    sortOrder: 0,
    fileSizeMb: 152,
    createdAt: '2026-12-12',
    updatedAt: '2026-12-12',
  },
};

describe('LoraConverterPanel', () => {
  const unlistenSpy = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listen).mockResolvedValue(unlistenSpy);
  });

  it('inspects PEFT folder on mount and renders metadata with offline green status', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(mockMetadataOffline);

    render(
      <LoraConverterPanel
        modelId="qwythos-9b-v2"
        initialPath="C:/models/loras/qwythos_v2_lora_final/adapter_model.safetensors"
        onClose={vi.fn()}
        onConverted={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_inspect_peft_lora', {
        path: 'C:/models/loras/qwythos_v2_lora_final/adapter_model.safetensors',
      });
    });

    expect(await screen.findByText('empero-ai/Qwythos-9B-v2')).toBeDefined();
    expect(screen.getByText('16')).toBeDefined();
    expect(screen.getByText('32')).toBeDefined();
    expect(screen.getByText('~148 МБ')).toBeDefined();
    expect(screen.getByText('LORA')).toBeDefined();
    expect(screen.getByText('Локальный конфиг базовой модели найден (100% офлайн)')).toBeDefined();

    const convertBtn = screen.getByRole('button', {
      name: /Конвертировать в GGUF/i,
    }) as HTMLButtonElement;
    expect(convertBtn.disabled).toBe(false);
  });

  it('disables Convert button when hasLocalBaseConfig is false and enables for local_dir with path', async () => {
    const onConverted = vi.fn();
    vi.mocked(invoke)
      .mockResolvedValueOnce(mockMetadataNeedsConfig)
      .mockResolvedValueOnce(mockCompletedResult);

    render(
      <LoraConverterPanel
        modelId="qwythos-9b-v2"
        initialPath="C:/models/loras/qwythos_v2_lora_final"
        onClose={vi.fn()}
        onConverted={onConverted}
      />,
    );

    await screen.findByText('empero-ai/Qwythos-9B-v2');

    const convertBtn = screen.getByRole('button', {
      name: /Конвертировать в GGUF/i,
    }) as HTMLButtonElement;
    expect(convertBtn.disabled).toBe(true);

    const localDirRadio = screen.getByRole('radio', {
      name: /Указать локальную папку с config\.json/i,
    });
    fireEvent.click(localDirRadio);

    // Still disabled while local folder input is empty
    expect(convertBtn.disabled).toBe(true);

    const dirInput = screen.getByLabelText('Локальная папка с config.json');
    fireEvent.change(dirInput, { target: { value: 'D:/base_configs/qwythos' } });
    expect(convertBtn.disabled).toBe(false);

    fireEvent.click(convertBtn);

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_convert_lora_safetensors_to_gguf', {
        request: {
          peftPath: 'C:/models/loras/qwythos_v2_lora_final',
          outputGgufPath: null,
          outtype: 'f16',
          customBaseConfigDir: 'D:/base_configs/qwythos',
          allowHfConfigDownload: false,
          attachToModelId: 'qwythos-9b-v2',
          displayName: null,
          scale: 1.0,
        },
      });
    });

    expect(onConverted).toHaveBeenCalledWith(mockCompletedResult);
  });

  it('sends allowHfConfigDownload=true, chosen outtype, and attachToModelId=null when unchecked', async () => {
    const onConverted = vi.fn();
    vi.mocked(invoke)
      .mockResolvedValueOnce(mockMetadataNeedsConfig)
      .mockResolvedValueOnce(mockCompletedResult);

    render(
      <LoraConverterPanel
        modelId="qwythos-9b-v2"
        initialPath="C:/models/loras/qwythos_v2_lora_final"
        onClose={vi.fn()}
        onConverted={onConverted}
      />,
    );

    await screen.findByText('empero-ai/Qwythos-9B-v2');

    fireEvent.change(screen.getByLabelText('Точность конвертации'), {
      target: { value: 'q8_0' },
    });

    const attachCheckbox = screen.getByRole('checkbox', {
      name: /Сразу подключить к выбранной модели после конвертации/i,
    });
    fireEvent.click(attachCheckbox);

    const hfRadio = screen.getByRole('radio', {
      name: /Разрешить разовую загрузку JSON-конфига/i,
    });
    fireEvent.click(hfRadio);

    fireEvent.click(screen.getByRole('button', { name: /Конвертировать в GGUF/i }));

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_convert_lora_safetensors_to_gguf', {
        request: {
          peftPath: 'C:/models/loras/qwythos_v2_lora_final',
          outputGgufPath: null,
          outtype: 'q8_0',
          customBaseConfigDir: null,
          allowHfConfigDownload: true,
          attachToModelId: null,
          displayName: null,
          scale: 1.0,
        },
      });
    });

    expect(onConverted).toHaveBeenCalledWith(mockCompletedResult);
  });

  it('streams lora-convert-progress events during conversion and calls unlisten on unmount', async () => {
    let progressCallback: ((event: { payload: LoraConvertProgressEvent }) => void) | null = null;
    vi.mocked(listen).mockImplementation(async (_eventName, cb) => {
      progressCallback = cb as (event: { payload: LoraConvertProgressEvent }) => void;
      return unlistenSpy;
    });

    let resolveConvert!: (val: LoraConvertResult) => void;
    const convertPromise = new Promise<LoraConvertResult>((resolve) => {
      resolveConvert = resolve;
    });

    vi.mocked(invoke)
      .mockResolvedValueOnce(mockMetadataOffline)
      .mockReturnValueOnce(convertPromise);

    const { unmount } = render(
      <LoraConverterPanel
        modelId="qwythos-9b-v2"
        initialPath="C:/models/loras/qwythos_v2_lora_final"
        onClose={vi.fn()}
        onConverted={vi.fn()}
      />,
    );

    await screen.findByText('empero-ai/Qwythos-9B-v2');
    fireEvent.click(screen.getByRole('button', { name: /Конвертировать в GGUF/i }));

    await waitFor(() => {
      expect(screen.getByRole('progressbar', { name: 'Прогресс конвертации LoRA' })).toBeDefined();
    });

    act(() => {
      progressCallback?.({
        payload: {
          stage: 'converting',
          percent: 65,
          line: 'Writing tensor blk.12.attn_q.weight.lora_a',
        },
      });
    });

    expect(screen.getByText('65%')).toBeDefined();
    expect(screen.getByText('Writing tensor blk.12.attn_q.weight.lora_a')).toBeDefined();

    await act(async () => {
      resolveConvert(mockCompletedResult);
      await convertPromise;
    });

    unmount();
    expect(unlistenSpy).toHaveBeenCalledTimes(1);
  });

  it('handles needs_consent status, inspection errors, conversion errors, and Escape key', async () => {
    const onClose = vi.fn();
    vi.mocked(invoke).mockRejectedValueOnce(new Error('adapter_config.json не найден'));

    const { rerender } = render(
      <LoraConverterPanel
        modelId="qwythos-9b-v2"
        initialPath="C:/models/loras/broken"
        onClose={onClose}
        onConverted={vi.fn()}
      />,
    );

    expect(
      await screen.findByText(/Ошибка анализа PEFT-адаптера: adapter_config\.json не найден/i),
    ).toBeDefined();

    // Test needs_consent & conversion error on a valid path
    vi.mocked(invoke)
      .mockResolvedValueOnce(mockMetadataOffline)
      .mockResolvedValueOnce({
        status: 'needs_consent',
        outputGgufPath: null,
        fileSizeMb: null,
        consentRepoId: 'empero-ai/Qwythos-9B-v2',
        attachedAdapter: null,
      } satisfies LoraConvertResult)
      .mockRejectedValueOnce(new Error('Python script exited with code 1'));

    rerender(
      <LoraConverterPanel
        modelId="qwythos-9b-v2"
        initialPath="C:/models/loras/qwythos_v2_lora_final"
        onClose={onClose}
        onConverted={vi.fn()}
      />,
    );

    await screen.findByText('empero-ai/Qwythos-9B-v2');

    fireEvent.click(screen.getByRole('button', { name: /Конвертировать в GGUF/i }));
    expect(
      await screen.findByText(/Требуется одобрение Consent Gate для загрузки config\.json/i),
    ).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Конвертировать в GGUF/i }));
    expect(
      await screen.findByText(/Ошибка конвертации LoRA: Python script exited with code 1/i),
    ).toBeDefined();

    fireEvent.keyDown(screen.getByRole('region', { name: 'Конвертация LoRA в GGUF' }), {
      key: 'Escape',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('picks PEFT file, PEFT folder, and local base config folder via native dialogs', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_dialog_pick_lora_files') {
        return ['C:/models/loras/picked_peft/adapter_model.safetensors'];
      }
      if (cmd === 'cmd_dialog_pick_folder') {
        return 'D:/models/base_configs/qwythos_9b';
      }
      if (cmd === 'cmd_inspect_peft_lora') {
        return mockMetadataNeedsConfig;
      }
      return null;
    });

    render(
      <LoraConverterPanel
        modelId="qwythos-9b-v2"
        initialPath=""
        modelGgufPath="C:/models/qwythos-9b-v2.gguf"
        onClose={vi.fn()}
        onConverted={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Выбрать файл адаптера (.safetensors или .gguf)' }),
    );

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_lora_files', {
        initialDir: 'C:/models/qwythos-9b-v2.gguf',
      });
      expect(invoke).toHaveBeenCalledWith('cmd_inspect_peft_lora', {
        path: 'C:/models/loras/picked_peft/adapter_model.safetensors',
      });
    });

    await screen.findByText('empero-ai/Qwythos-9B-v2');

    // Pick PEFT folder directly
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать папку PEFT-адаптера' }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_folder');
      expect(invoke).toHaveBeenCalledWith('cmd_inspect_peft_lora', {
        path: 'D:/models/base_configs/qwythos_9b',
      });
    });

    // Switch to local_dir and pick base config folder
    fireEvent.click(screen.getByRole('radio', { name: /Указать локальную папку с config\.json/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать папку с config.json' }));

    const baseConfigInput = screen.getByLabelText(
      'Локальная папка с config.json',
    ) as HTMLInputElement;
    await waitFor(() => {
      expect(baseConfigInput.value).toBe('D:/models/base_configs/qwythos_9b');
    });
  });
});
