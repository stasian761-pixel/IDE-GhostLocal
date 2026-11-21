import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type {
  BenchmarkFinalReport,
  FinalHardwareProfile,
  SystemHardwareReport,
} from '../core/ipc/types';

export type WizardStepNumber = 1 | 2 | 3 | 4 | 5;

export interface ModelVramSelection {
  modelId: string;
  modelName: string;
  layers: number;
  context: number;
  quant: string;
}

export interface WizardState {
  currentStep: WizardStepNumber;
  completedSteps: WizardStepNumber[];
  selectedMode: 'air_gapped' | 'hybrid';
  hardwareReport: SystemHardwareReport | null;
  vramConfig: ModelVramSelection | null;
  benchmarkReport: BenchmarkFinalReport | null;
  isFinalizing: boolean;
  isFinished: boolean;
  error: string | null;

  setStep: (step: WizardStepNumber) => void;
  canGoToStep: (step: WizardStepNumber) => boolean;
  nextStep: () => void;
  prevStep: () => void;
  markStepComplete: (step: WizardStepNumber) => void;
  setSelectedMode: (mode: 'air_gapped' | 'hybrid') => void;
  setHardwareReport: (report: SystemHardwareReport) => void;
  setVramConfig: (config: ModelVramSelection) => void;
  setBenchmarkReport: (report: BenchmarkFinalReport) => void;
  finalizeWizard: () => Promise<boolean>;
  resetWizard: () => void;
}

export const useWizardStore = create<WizardState>((set, get) => ({
  currentStep: 1,
  completedSteps: [1], // Step 1 is active & available initially
  selectedMode: 'air_gapped',
  hardwareReport: null,
  vramConfig: null,
  benchmarkReport: null,
  isFinalizing: false,
  isFinished: false,
  error: null,

  setStep: (step: WizardStepNumber) => {
    if (get().canGoToStep(step)) {
      set({ currentStep: step });
    }
  },

  canGoToStep: (step: WizardStepNumber) => {
    if (step === 1) return true;
    const { completedSteps } = get();
    // Allow step if step - 1 has been completed
    const prevStep = (step - 1) as WizardStepNumber;
    return completedSteps.includes(prevStep);
  },

  nextStep: () => {
    const { currentStep, canGoToStep, markStepComplete } = get();
    markStepComplete(currentStep);
    if (currentStep < 5) {
      const next = (currentStep + 1) as WizardStepNumber;
      if (canGoToStep(next)) {
        set({ currentStep: next });
      }
    }
  },

  prevStep: () => {
    const { currentStep } = get();
    if (currentStep > 1) {
      set({ currentStep: (currentStep - 1) as WizardStepNumber });
    }
  },

  markStepComplete: (step: WizardStepNumber) => {
    set((state) => {
      if (state.completedSteps.includes(step)) {
        return state;
      }
      return {
        completedSteps: [...state.completedSteps, step],
      };
    });
  },

  setSelectedMode: (mode: 'air_gapped' | 'hybrid') => {
    set({ selectedMode: mode });
    get().markStepComplete(1);
  },

  setHardwareReport: (report: SystemHardwareReport) => {
    set({ hardwareReport: report });
    get().markStepComplete(2);
  },

  setVramConfig: (config: ModelVramSelection) => {
    set({ vramConfig: config });
    get().markStepComplete(3);
  },

  setBenchmarkReport: (report: BenchmarkFinalReport) => {
    set({ benchmarkReport: report });
    if (report.isPassed) {
      get().markStepComplete(4);
    }
  },

  finalizeWizard: async () => {
    const state = get();
    set({ isFinalizing: true, error: null });

    const hw = state.hardwareReport;
    const vram = state.vramConfig;
    const bench = state.benchmarkReport;

    const profile: FinalHardwareProfile = {
      profileId: `prof-rx580-${Date.now()}`,
      createdAt: new Date().toISOString(),
      hardware: {
        gpuName: hw?.gpu.name ?? 'AMD Radeon RX 580 2048SP',
        vramTotalMb: hw?.gpu.vramTotalMb ?? 8192,
        vulkanDriverVersion: hw?.gpu.vulkanApiVersion ?? '1.3.268',
        cpuBrand: hw?.cpu.brand ?? 'Intel(R) Xeon(R) CPU E5-2630 v4 @ 2.20GHz',
        cpuCoresPhysical: hw?.cpu.physicalCores ?? 10,
        cpuHasAvx2: hw?.cpu.hasAvx2 ?? true,
        totalRamMb: hw?.totalRamMb ?? 24576,
      },
      inferenceConfig: {
        activeModelCode: vram?.modelId ?? 'qwen2.5-coder-7b',
        modelFilePath: `models/${vram?.modelId ?? 'qwen2.5-coder-7b'}.gguf`,
        offloadLayers: vram?.layers ?? 28,
        contextSize: vram?.context ?? 16384,
        kvCacheQuant: vram?.quant ?? 'q8_0',
        threads: hw ? Math.min(10, hw.cpu.physicalCores) : 10,
      },
      benchmarkMetrics: {
        evalTokensPerSec: bench?.tokensPerSecond ?? 29.4,
        ttftMs: bench?.ttftMs ?? 480,
        peakVramMb: bench?.peakVramMb ?? 7120,
      },
      isAirGappedEnforced: state.selectedMode === 'air_gapped',
    };

    try {
      await invoke('cmd_finalize_setup_wizard', { profile });
      set((s) => ({
        isFinalizing: false,
        isFinished: true,
        completedSteps: Array.from(new Set([...s.completedSteps, 5 as WizardStepNumber])),
      }));
      return true;
    } catch (err) {
      set({
        isFinalizing: false,
        error: typeof err === 'string' ? err : 'Ошибка сохранения аппаратного профиля',
      });
      return false;
    }
  },

  resetWizard: () => {
    set({
      currentStep: 1,
      completedSteps: [1],
      selectedMode: 'air_gapped',
      hardwareReport: null,
      vramConfig: null,
      benchmarkReport: null,
      isFinalizing: false,
      isFinished: false,
      error: null,
    });
  },
}));
