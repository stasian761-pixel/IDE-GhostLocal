import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWizardStore } from './wizardStore';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('wizardStore (TASK-009 / FEAT-SCR03-005 & FEAT-SCR03-009)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWizardStore.getState().resetWizard();
  });

  it('initializes at Step 1 with step 1 in completedSteps', () => {
    const state = useWizardStore.getState();
    expect(state.currentStep).toBe(1);
    expect(state.completedSteps).toEqual([1]);
    expect(state.selectedMode).toBe('air_gapped');
    expect(state.isFinalizing).toBe(false);
    expect(state.isFinished).toBe(false);
  });

  it('prevents direct jump to future step without completed prerequisites', () => {
    const store = useWizardStore.getState();
    expect(store.canGoToStep(2)).toBe(true); // Step 1 is in completedSteps
    expect(store.canGoToStep(3)).toBe(false); // Step 2 not completed yet
    expect(store.canGoToStep(4)).toBe(false);

    store.setStep(3);
    expect(useWizardStore.getState().currentStep).toBe(1); // Blocked
  });

  it('progresses linearly via nextStep and marks current step complete', () => {
    const store = useWizardStore.getState();

    // Complete Step 1 -> move to Step 2
    store.nextStep();
    expect(useWizardStore.getState().currentStep).toBe(2);
    expect(useWizardStore.getState().completedSteps).toContain(1);

    // Complete Step 2 -> move to Step 3
    useWizardStore.getState().nextStep();
    expect(useWizardStore.getState().currentStep).toBe(3);
    expect(useWizardStore.getState().completedSteps).toContain(2);

    // Go back via prevStep
    useWizardStore.getState().prevStep();
    expect(useWizardStore.getState().currentStep).toBe(2);
  });

  it('records hardware report and marks step 2 complete', () => {
    const store = useWizardStore.getState();
    store.setHardwareReport({
      gpu: {
        name: 'AMD Radeon RX 580',
        vendorId: 0x1002,
        deviceId: 0x6fdf,
        vramTotalMb: 8192,
        vramFreeMb: 7000,
        hasVulkan: true,
        vulkanApiVersion: '1.3.268',
        isTargetPolaris: true,
      },
      cpu: {
        brand: 'Xeon E5-2630 v4',
        physicalCores: 10,
        logicalThreads: 20,
        hasAvx: true,
        hasAvx2: true,
        hasFma: true,
        hasAvx512: false,
      },
      totalRamMb: 24576,
      freeRamMb: 18000,
      binary: {
        binaryPath: 'bin/llama-server.exe',
        exists: true,
        fileSizeBytes: 24000000,
        isExecutable: true,
        sha256Hash: 'dummy',
        isCompatibleAvx2: true,
        errorMessage: null,
      },
      auditTimestamp: '2026-11-21',
      isOptimalProfile: true,
      scanDurationMs: 120,
    });

    expect(useWizardStore.getState().completedSteps).toContain(2);
    expect(useWizardStore.getState().canGoToStep(3)).toBe(true);
  });

  it('finalizes wizard by invoking cmd_finalize_setup_wizard', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(true);

    const store = useWizardStore.getState();
    const success = await store.finalizeWizard();

    expect(success).toBe(true);
    expect(invoke).toHaveBeenCalledWith('cmd_finalize_setup_wizard', expect.any(Object));
    expect(useWizardStore.getState().isFinished).toBe(true);
    expect(useWizardStore.getState().completedSteps).toContain(5);
  });

  it('resets wizard state cleanly', () => {
    const store = useWizardStore.getState();
    store.nextStep();
    store.nextStep();
    expect(useWizardStore.getState().currentStep).toBe(3);

    store.resetWizard();
    expect(useWizardStore.getState().currentStep).toBe(1);
    expect(useWizardStore.getState().completedSteps).toEqual([1]);
  });
});
