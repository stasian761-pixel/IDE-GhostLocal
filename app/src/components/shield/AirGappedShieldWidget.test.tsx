import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AirGappedShieldWidget } from './AirGappedShieldWidget';

const mockListen = vi.fn();

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

describe('AirGappedShieldWidget Component (TASK-003)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListen.mockResolvedValue(() => {});
  });

  it('renders in 100% Local default state', () => {
    render(<AirGappedShieldWidget />);

    expect(screen.getByTestId('air-gapped-shield-widget')).toBeInTheDocument();
    expect(screen.getByText(/Air-Gapped Shield: 100% Local/i)).toBeInTheDocument();
    expect(screen.getByTestId('shield-check-icon')).toBeInTheDocument();
  });

  it('reacts to shield-blocked-event by pulsating and showing badge', async () => {
    let capturedListener: ((event: { payload: unknown }) => void) | null = null;
    mockListen.mockImplementation((event: string, callback: unknown) => {
      if (event === 'shield-blocked-event') {
        capturedListener = callback as typeof capturedListener;
      }
      return Promise.resolve(() => {});
    });

    render(<AirGappedShieldWidget />);

    await waitFor(() => {
      expect(mockListen).toHaveBeenCalledWith('shield-blocked-event', expect.any(Function));
    });

    expect(capturedListener).not.toBeNull();
    const emitBlocked = capturedListener as unknown as (event: { payload: unknown }) => void;
    emitBlocked({
      payload: {
        targetUrl: 'https://evil-telemetry.com/api',
        sourceComponent: 'untrusted_plugin',
      },
    });

    await waitFor(() => {
      expect(screen.getByText(/Утечка блокирована/i)).toBeInTheDocument();
      expect(screen.getByTestId('shield-alert-icon')).toBeInTheDocument();
      expect(screen.getByTestId('shield-blocked-badge')).toHaveTextContent('1');
    });
  });
});
