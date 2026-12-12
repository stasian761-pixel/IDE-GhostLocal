import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HardwareStatusDto } from '../../core/ipc/types';
import { HardwareStatusWidget } from './HardwareStatusWidget';

describe('HardwareStatusWidget (Live Telemetry)', () => {
  it('renders dynamic VRAM, CPU load, and RAM bars matching actual live metrics', () => {
    const liveData: HardwareStatusDto = {
      gpuName: 'AMD Radeon RX 580 2048SP',
      gpuVramTotalMb: 8192,
      gpuVramFreeMb: 3072, // 5120 MB used = 62.5% -> 63%
      systemRamTotalMb: 24576,
      systemRamFreeMb: 12288, // 50%
      vulkanReady: true,
      sidecarStatus: 'ready',
      cpuName: 'Intel(R) Xeon(R) CPU E5-2630 v4',
      cpuCores: 10,
      cpuThreads: 20,
      cpuUsagePercent: 34.4,
      cpuHasAvx2: true,
      activeModelName: 'Qwen2.5-Coder-7B-Instruct',
      activeModelQuantization: 'Q4_K_M',
    };

    render(<HardwareStatusWidget hardwareStatus={liveData} />);

    expect(screen.getByTestId('vram-percent-label')).toHaveTextContent('63%');
    expect(screen.getByTestId('vram-usage-bar')).toHaveStyle({ width: '63%' });

    expect(screen.getByTestId('cpu-percent-label')).toHaveTextContent('34%');
    expect(screen.getByTestId('cpu-usage-bar')).toHaveStyle({ width: '34%' });

    expect(screen.getByTestId('ram-percent-label')).toHaveTextContent('50%');
    expect(screen.getByTestId('ram-usage-bar')).toHaveStyle({ width: '50%' });

    expect(screen.getByText(/Qwen2\.5-Coder-7B-Instruct \(Q4_K_M\)/)).toBeInTheDocument();
  });

  it('updates bar widths immediately when live load changes', () => {
    const initial: HardwareStatusDto = {
      gpuName: 'AMD Radeon RX 580 2048SP',
      gpuVramTotalMb: 8192,
      gpuVramFreeMb: 7782, // ~5%
      systemRamTotalMb: 24576,
      systemRamFreeMb: 18432, // 25%
      vulkanReady: true,
      sidecarStatus: 'ready',
      cpuUsagePercent: 12,
    };

    const { rerender } = render(<HardwareStatusWidget hardwareStatus={initial} />);
    expect(screen.getByTestId('vram-usage-bar')).toHaveStyle({ width: '5%' });
    expect(screen.getByTestId('cpu-usage-bar')).toHaveStyle({ width: '12%' });

    rerender(
      <HardwareStatusWidget
        hardwareStatus={{
          ...initial,
          gpuVramFreeMb: 819, // 90%
          cpuUsagePercent: 87,
        }}
      />,
    );
    expect(screen.getByTestId('vram-usage-bar')).toHaveStyle({ width: '90%' });
    expect(screen.getByTestId('cpu-usage-bar')).toHaveStyle({ width: '87%' });
  });
});
