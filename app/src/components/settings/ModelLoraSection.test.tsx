import { invoke } from '@tauri-apps/api/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelLoraAdapter } from '../../core/ipc/types';
import { useModelRegistryStore } from '../../stores/modelRegistryStore';
import { ModelLoraSection } from './ModelLoraSection';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

const mockAdapter1: ModelLoraAdapter = {
  id: 'lora-1',
  modelId: 'qwythos-9b-v2',
  displayName: 'lora_dialogues.gguf',
  loraGgufPath: 'C:/models/loras/lora_dialogues.gguf',
  scale: 0.6,
  isEnabled: true,
  sortOrder: 0,
  fileSizeMb: 140,
  createdAt: '2026-12-12',
  updatedAt: '2026-12-12',
};

const mockAdapter2: ModelLoraAdapter = {
  id: 'lora-2',
  modelId: 'qwythos-9b-v2',
  displayName: 'lora_tools.gguf',
  loraGgufPath: 'C:/models/loras/lora_tools.gguf',
  scale: 0.4,
  isEnabled: false,
  sortOrder: 1,
  fileSizeMb: null,
  createdAt: '2026-12-12',
  updatedAt: '2026-12-12',
};

describe('ModelLoraSection', () => {
  const fetchModelLorasSpy = vi.fn().mockResolvedValue(undefined);
  const attachLoraAdapterSpy = vi.fn().mockResolvedValue(mockAdapter1);
  const updateLoraAdapterSpy = vi.fn().mockResolvedValue(mockAdapter1);
  const removeLoraAdapterSpy = vi.fn().mockResolvedValue(true);
  const applyLoraHotSwapSpy = vi.fn().mockResolvedValue(1900);
  const clearLoraErrorSpy = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useModelRegistryStore.setState({
      lorasByModel: {},
      loraLoading: false,
      loraError: null,
      isSwapping: false,
      fetchModelLoras: fetchModelLorasSpy,
      attachLoraAdapter: attachLoraAdapterSpy,
      updateLoraAdapter: updateLoraAdapterSpy,
      removeLoraAdapter: removeLoraAdapterSpy,
      applyLoraHotSwap: applyLoraHotSwapSpy,
      clearLoraError: clearLoraErrorSpy,
    });
  });

  it('renders empty state and fetches LoRAs on mount', () => {
    render(
      <ModelLoraSection modelId="qwythos-9b-v2" modelName="Qwythos-9B-v2" isActiveModel={true} />,
    );

    expect(fetchModelLorasSpy).toHaveBeenCalledWith('qwythos-9b-v2');
    expect(screen.getByText('Подключённые LoRA-адаптеры (.gguf)')).toBeDefined();
    expect(screen.getByText(/LoRA-адаптеры не подключены/i)).toBeDefined();
    expect(screen.getByText('0/0')).toBeDefined();
  });

  it('renders adapter list with size, scale, toggle, and delete controls', () => {
    useModelRegistryStore.setState({
      lorasByModel: { 'qwythos-9b-v2': [mockAdapter1, mockAdapter2] },
    });

    render(
      <ModelLoraSection modelId="qwythos-9b-v2" modelName="Qwythos-9B-v2" isActiveModel={true} />,
    );

    expect(screen.getByText('1/2')).toBeDefined();
    expect(screen.getByText('lora_dialogues.gguf')).toBeDefined();
    expect(screen.getByText('~140 МБ')).toBeDefined();
    expect(screen.getByText('0.60')).toBeDefined();
    expect(screen.getByText('lora_tools.gguf')).toBeDefined();
    expect(screen.getByText('Размер неизвестен')).toBeDefined();
    expect(screen.getByText('0.40')).toBeDefined();
  });

  it('calls updateLoraAdapter when changing scale slider or toggling checkbox', () => {
    useModelRegistryStore.setState({
      lorasByModel: { 'qwythos-9b-v2': [mockAdapter1] },
    });

    render(
      <ModelLoraSection modelId="qwythos-9b-v2" modelName="Qwythos-9B-v2" isActiveModel={true} />,
    );

    const slider = screen.getByLabelText('Вес адаптера lora_dialogues.gguf');
    fireEvent.change(slider, { target: { value: '1.25' } });
    expect(updateLoraAdapterSpy).toHaveBeenCalledWith({
      modelId: 'qwythos-9b-v2',
      adapterId: 'lora-1',
      scale: 1.25,
    });

    const toggle = screen.getByLabelText('Включить или отключить адаптер lora_dialogues.gguf');
    fireEvent.click(toggle);
    expect(updateLoraAdapterSpy).toHaveBeenCalledWith({
      modelId: 'qwythos-9b-v2',
      adapterId: 'lora-1',
      isEnabled: false,
    });
  });

  it('calls removeLoraAdapter when clicking delete button', () => {
    useModelRegistryStore.setState({
      lorasByModel: { 'qwythos-9b-v2': [mockAdapter1] },
    });

    render(
      <ModelLoraSection modelId="qwythos-9b-v2" modelName="Qwythos-9B-v2" isActiveModel={true} />,
    );

    const deleteBtn = screen.getByRole('button', {
      name: 'Удалить адаптер lora_dialogues.gguf',
    });
    fireEvent.click(deleteBtn);

    expect(removeLoraAdapterSpy).toHaveBeenCalledWith('qwythos-9b-v2', 'lora-1');
  });

  it('attaches a .gguf file chosen from native dialog with modelGgufPath as initialDir', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(['C:/models/loras/custom.gguf']);

    render(
      <ModelLoraSection
        modelId="qwythos-9b-v2"
        modelName="Qwythos-9B-v2"
        modelGgufPath="C:/models/qwythos-9b-v2.gguf"
        isActiveModel={true}
      />,
    );

    const attachBtn = screen.getByRole('button', { name: 'Добавить LoRA (.gguf) с диска' });
    expect(attachBtn.textContent).toContain('+ Добавить LoRA с диска');
    fireEvent.click(attachBtn);

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_lora_files', {
        initialDir: 'C:/models/qwythos-9b-v2.gguf',
      });
      expect(attachLoraAdapterSpy).toHaveBeenCalledWith({
        modelId: 'qwythos-9b-v2',
        loraGgufPath: 'C:/models/loras/custom.gguf',
        scale: 1.0,
      });
    });
  });

  it('falls back to cmd_dialog_pick_files when cmd_dialog_pick_lora_files is unavailable', async () => {
    vi.mocked(invoke)
      .mockRejectedValueOnce(new Error('Command cmd_dialog_pick_lora_files not found'))
      .mockResolvedValueOnce(['C:/models/loras/fallback.gguf']);

    render(
      <ModelLoraSection modelId="qwythos-9b-v2" modelName="Qwythos-9B-v2" isActiveModel={true} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Добавить LoRA (.gguf) с диска' }));

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_lora_files', { initialDir: null });
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_files');
      expect(attachLoraAdapterSpy).toHaveBeenCalledWith({
        modelId: 'qwythos-9b-v2',
        loraGgufPath: 'C:/models/loras/fallback.gguf',
        scale: 1.0,
      });
    });
  });

  it('opens LoraConverterPanel when .safetensors is selected and keeps it open in multi-file selection', async () => {
    const onSafetensorsSelected = vi.fn();
    vi.mocked(invoke)
      .mockResolvedValueOnce([
        'C:/models/loras/adapter_model.safetensors',
        'C:/models/loras/extra.gguf',
      ])
      .mockResolvedValueOnce({
        peftDir: 'C:/models/loras',
        weightsFile: 'adapter_model.safetensors',
        weightsSizeMb: 120,
        baseModelNameOrPath: 'empero-ai/Qwythos-9B-v2',
        r: 16,
        loraAlpha: 32,
        peftType: 'LORA',
        targetModules: ['q_proj'],
        hasLocalBaseConfig: true,
        localBaseConfigDir: 'C:/cache/qwythos',
      });

    render(
      <ModelLoraSection
        modelId="qwythos-9b-v2"
        modelName="Qwythos-9B-v2"
        isActiveModel={true}
        onSafetensorsSelected={onSafetensorsSelected}
      />,
    );

    const attachBtn = screen.getByRole('button', { name: 'Добавить LoRA (.gguf) с диска' });
    fireEvent.click(attachBtn);

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Конвертация LoRA в GGUF' })).toBeDefined();
    });
    expect(await screen.findByText('empero-ai/Qwythos-9B-v2')).toBeDefined();
    expect(onSafetensorsSelected).toHaveBeenCalledWith('C:/models/loras/adapter_model.safetensors');
    expect(attachLoraAdapterSpy).toHaveBeenCalledWith({
      modelId: 'qwythos-9b-v2',
      loraGgufPath: 'C:/models/loras/extra.gguf',
      scale: 1.0,
    });

    const closeBtn = screen.getByRole('button', {
      name: 'Закрыть мастер конвертации LoRA',
    });
    fireEvent.click(closeBtn);
    expect(screen.queryByRole('region', { name: 'Конвертация LoRA в GGUF' })).toBeNull();
  });

  it('opens converter via Импорт из Safetensors and refreshes LoRAs after conversion completes', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(['C:/models/loras/qwythos_lora/adapter_model.safetensors'])
      .mockResolvedValueOnce({
        peftDir: 'C:/models/loras/qwythos_lora',
        weightsFile: 'adapter_model.safetensors',
        weightsSizeMb: 140,
        baseModelNameOrPath: 'empero-ai/Qwythos-9B-v2',
        r: 16,
        loraAlpha: 32,
        peftType: 'LORA',
        targetModules: ['q_proj'],
        hasLocalBaseConfig: true,
        localBaseConfigDir: 'C:/cache/qwythos',
      })
      .mockResolvedValueOnce({
        status: 'completed',
        outputGgufPath: 'C:/models/loras/qwythos_lora.gguf',
        fileSizeMb: 144,
        consentRepoId: null,
        attachedAdapter: mockAdapter1,
      });

    render(
      <ModelLoraSection modelId="qwythos-9b-v2" modelName="Qwythos-9B-v2" isActiveModel={true} />,
    );

    fetchModelLorasSpy.mockClear();

    fireEvent.click(screen.getByRole('button', { name: /Импорт из Safetensors/i }));

    await screen.findByText('empero-ai/Qwythos-9B-v2');
    fireEvent.click(screen.getByRole('button', { name: /Конвертировать в GGUF/i }));

    await waitFor(() => {
      expect(fetchModelLorasSpy).toHaveBeenCalledWith('qwythos-9b-v2');
    });
    expect(screen.queryByRole('region', { name: 'Конвертация LoRA в GGUF' })).toBeNull();
    expect(
      screen.getByText(/LoRA-адаптер сконвертирован в GGUF \(~144 МБ\) и подключён к модели\./i),
    ).toBeDefined();
  });

  it('supports manual path input form and browse button', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(['D:/loras/browsed.gguf']);

    render(
      <ModelLoraSection
        modelId="qwythos-9b-v2"
        modelName="Qwythos-9B-v2"
        modelGgufPath="D:/models/qwythos.gguf"
        isActiveModel={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ввести путь к LoRA вручную' }));

    fireEvent.click(screen.getByRole('button', { name: 'Обзор файлов LoRA на диске' }));

    const input = screen.getByLabelText('Путь к файлу LoRA-адаптера') as HTMLInputElement;
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_lora_files', {
        initialDir: 'D:/models/qwythos.gguf',
      });
      expect(input.value).toBe('D:/loras/browsed.gguf');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(attachLoraAdapterSpy).toHaveBeenCalledWith({
        modelId: 'qwythos-9b-v2',
        loraGgufPath: 'D:/loras/browsed.gguf',
        scale: 1.0,
      });
    });
  });

  it('triggers applyLoraHotSwap and disables button while swapping', () => {
    const { rerender } = render(
      <ModelLoraSection modelId="qwythos-9b-v2" modelName="Qwythos-9B-v2" isActiveModel={true} />,
    );

    const applyBtn = screen.getByRole('button', { name: /Применить \(Hot-Swap\)/i });
    fireEvent.click(applyBtn);
    expect(applyLoraHotSwapSpy).toHaveBeenCalledWith('qwythos-9b-v2');

    act(() => {
      useModelRegistryStore.setState({ isSwapping: true });
    });
    rerender(
      <ModelLoraSection modelId="qwythos-9b-v2" modelName="Qwythos-9B-v2" isActiveModel={true} />,
    );
    expect(
      (screen.getByRole('button', { name: /Применить \(Hot-Swap\)/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('renders loraError banner with disk picker shortcut and dismisses it on click', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(['C:/models/loras/recovered.gguf']);
    useModelRegistryStore.setState({
      loraError: 'Файл не является валидным GGUF',
    });

    render(
      <ModelLoraSection
        modelId="qwythos-9b-v2"
        modelName="Qwythos-9B-v2"
        modelGgufPath="C:/models/qwythos.gguf"
        isActiveModel={true}
      />,
    );

    expect(screen.getByText('Файл не является валидным GGUF')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Выбрать файл с диска' }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_lora_files', {
        initialDir: 'C:/models/qwythos.gguf',
      });
      expect(attachLoraAdapterSpy).toHaveBeenCalledWith({
        modelId: 'qwythos-9b-v2',
        loraGgufPath: 'C:/models/loras/recovered.gguf',
        scale: 1.0,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть ошибку LoRA' }));
    expect(clearLoraErrorSpy).toHaveBeenCalled();
  });

  it('triggers file picker when triggerAttachCounter increments and invokes onAttachTriggered', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(['C:/models/loras/triggered.gguf']);
    const onAttachTriggered = vi.fn();

    render(
      <ModelLoraSection
        modelId="qwythos-9b-v2"
        modelName="Qwythos-9B-v2"
        modelGgufPath="C:/models/qwythos.gguf"
        isActiveModel={true}
        triggerAttachCounter={1}
        onAttachTriggered={onAttachTriggered}
      />,
    );

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('cmd_dialog_pick_lora_files', {
        initialDir: 'C:/models/qwythos.gguf',
      });
    });
    expect(onAttachTriggered).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(attachLoraAdapterSpy).toHaveBeenCalledWith({
        modelId: 'qwythos-9b-v2',
        loraGgufPath: 'C:/models/loras/triggered.gguf',
        scale: 1.0,
      });
    });
  });
});
