import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGitStore } from '../../stores/gitStore';
import { SecretShieldAlertModal } from './SecretShieldAlertModal';

describe('SecretShieldAlertModal (TASK-030 / FEAT-SCR09-021)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitStore.getState().reset();
  });

  it('renders nothing when modal is closed or scan is allowed', () => {
    useGitStore.setState({
      isSecretAlertModalOpen: false,
      secretScanResult: null,
    });

    const { container } = render(<SecretShieldAlertModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders modal with secret violations and SLA metrics', () => {
    useGitStore.setState({
      isSecretAlertModalOpen: true,
      secretScanResult: {
        isAllowed: false,
        scanTimeMicros: 4200,
        violations: [
          {
            filePath: 'src/config.ts',
            lineNumber: 14,
            secretType: 'OpenAI / Anthropic API Key',
            maskedSnippet: 'sk-p****...****890',
            entropyScore: 4.82,
            suggestion: 'Удалите ключ API и настройте переменные среды.',
          },
          {
            filePath: '.env',
            lineNumber: 1,
            secretType: 'Environment File (.env)',
            maskedSnippet: '****',
            entropyScore: 0,
            suggestion: 'Добавьте .env в .gitignore.',
          },
        ],
      },
    });

    render(<SecretShieldAlertModal />);

    expect(screen.getByText('Защита от утечки секретов (Air-Gapped Shield)')).toBeInTheDocument();
    expect(screen.getByText('Коммит заблокирован')).toBeInTheDocument();
    expect(screen.getByText('OpenAI / Anthropic API Key')).toBeInTheDocument();
    expect(screen.getByText('src/config.ts:14')).toBeInTheDocument();
    expect(screen.getByText('sk-p****...****890')).toBeInTheDocument();
    expect(screen.getByText('Энтропия: 4.82 бит')).toBeInTheDocument();
    expect(screen.getByText('Удалите ключ API и настройте переменные среды.')).toBeInTheDocument();
    expect(screen.getByText('Environment File (.env)')).toBeInTheDocument();
    expect(screen.getByText(/Время экспресс-сканирования: 4.20 мс/)).toBeInTheDocument();
  });

  it('closes on action button click', () => {
    useGitStore.setState({
      isSecretAlertModalOpen: true,
      secretScanResult: {
        isAllowed: false,
        scanTimeMicros: 3100,
        violations: [
          {
            filePath: 'id_rsa',
            lineNumber: 1,
            secretType: 'Private RSA / SSH Key',
            maskedSnippet: 'id_r****...****rsa',
            entropyScore: 5.1,
            suggestion: 'Приватные ключи запрещено хранить в Git.',
          },
        ],
      },
    });

    render(<SecretShieldAlertModal />);

    const closeBtn = screen.getByLabelText('Понятно, исправить секреты');
    fireEvent.click(closeBtn);

    expect(useGitStore.getState().isSecretAlertModalOpen).toBe(false);
    expect(useGitStore.getState().secretScanResult).toBeNull();
  });

  it('closes on Escape key press (A11y Rule 14)', () => {
    useGitStore.setState({
      isSecretAlertModalOpen: true,
      secretScanResult: {
        isAllowed: false,
        scanTimeMicros: 2500,
        violations: [
          {
            filePath: 'key.pem',
            lineNumber: 1,
            secretType: 'Private Key / Certificate',
            maskedSnippet: '****',
            entropyScore: 0,
            suggestion: 'Удалите сертификат.',
          },
        ],
      },
    });

    render(<SecretShieldAlertModal />);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(useGitStore.getState().isSecretAlertModalOpen).toBe(false);
  });
});
