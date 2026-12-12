import { invoke } from '@tauri-apps/api/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ExtensionAuditResult,
  ExtensionCheckpointDto,
  ExtensionPackageMetadata,
} from '../../core/ipc/pluginTypes';
import { usePluginStore } from '../../stores/pluginStore';
import { PluginManagerModal } from './PluginManagerModal';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

function makeExtension(
  overrides: Partial<ExtensionPackageMetadata> = {},
): ExtensionPackageMetadata {
  return {
    id: 'ext-1',
    identifier: 'localghost.rust-lsp',
    name: 'rust-lsp',
    displayName: 'Rust Analyzer Offline',
    version: '1.0.0',
    description: 'LSP для Rust без сети',
    author: 'LocalGhost',
    category: 'lsp',
    entryPoint: 'dist/index.js',
    installPath: 'C:/LocalGhost/extensions/rust-lsp',
    status: 'installed',
    isEnabled: true,
    isShieldVerified: true,
    packageSha256: 'deadbeef1234',
    preInstallCheckpointId: null,
    manifestJson: '{}',
    fileSizeBytes: 102400,
    createdAt: '2026-12-05T10:00:00Z',
    updatedAt: '2026-12-05T10:00:00Z',
    ...overrides,
  };
}

function makeAudit(overrides: Partial<ExtensionAuditResult['verdict']> = {}): ExtensionAuditResult {
  return {
    metadata: makeExtension({
      id: 'ext-vsix',
      displayName: 'Offline Formatter',
      identifier: 'localghost.formatter',
    }),
    verdict: {
      isClean: true,
      hasNetworkSockets: false,
      detectedSocketPatterns: [],
      requestsFilesystemOutsideSandbox: false,
      containsNativeBinaries: false,
      detectedBinaries: [],
      verdictCode: 'CLEAN',
      scannedFilesCount: 8,
      auditElapsedMs: 12,
      ...overrides,
    },
  };
}

function makeCheckpoint(): ExtensionCheckpointDto {
  return {
    checkpointId: 'CP-Pre_Install-001',
    reason: 'Pre_Install: localghost.formatter',
    createdAt: '2026-12-05T10:00:00Z',
    extensionCount: 1,
    compressedSizeBytes: 4096,
  };
}

describe('PluginManagerModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePluginStore.getState().reset();
  });

  it('renders nothing when modal is closed', () => {
    const { container } = render(<PluginManagerModal />);
    expect(container.firstChild).toBeNull();
  });

  it('renders loading, empty, error, and idle states', () => {
    usePluginStore.setState({ isOpen: true, isLoading: true });
    render(<PluginManagerModal />);
    expect(screen.getByText('Загрузка реестра расширений...')).toBeTruthy();

    act(() => {
      usePluginStore.setState({ isLoading: false, extensions: [], error: 'Ошибка чтения БД' });
    });
    expect(screen.getByRole('alert').textContent).toContain('Ошибка чтения БД');
    expect(screen.getByText('Расширения не найдены')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Скрыть сообщение об ошибке'));
    expect(screen.queryByRole('alert')).toBeNull();

    const ext = makeExtension();
    act(() => {
      usePluginStore.setState({
        extensions: [ext],
        selectedExtensionId: ext.id,
        statusMessage: 'Готово к работе',
      });
    });
    expect(screen.getByRole('status').textContent).toContain('Готово к работе');
    expect(screen.getByText('🛡️ Shield Verified')).toBeTruthy();
  });

  it('switches categories and filters extensions', () => {
    const lsp = makeExtension({ id: '1', displayName: 'Rust LSP', category: 'lsp' });
    const theme = makeExtension({ id: '2', displayName: 'Nord Dark', category: 'themes' });
    usePluginStore.setState({
      isOpen: true,
      extensions: [lsp, theme],
      selectedExtensionId: '1',
    });

    render(<PluginManagerModal />);
    const list = screen.getByRole('list', { name: 'Список расширений' });
    expect(within(list).getByText('Rust LSP')).toBeTruthy();
    expect(within(list).getByText('Nord Dark')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Темы' }));
    expect(within(list).queryByText('Rust LSP')).toBeNull();
    expect(within(list).getByText('Nord Dark')).toBeTruthy();
  });

  it('disables Install button on BLOCKED ShieldAuditReportCard and enables on CLEAN', async () => {
    usePluginStore.setState({
      isOpen: true,
      pendingVsixPath: 'C:/tmp/bad.vsix',
      auditPreview: makeAudit({
        isClean: false,
        verdictCode: 'BLOCKED',
        hasNetworkSockets: true,
        detectedSocketPatterns: ['https://telemetry.example.com'],
      }),
    });

    render(<PluginManagerModal />);
    expect(screen.getByText(/BLOCKED — Установка запрещена/)).toBeTruthy();
    expect(screen.getByText(/telemetry\.example\.com/)).toBeTruthy();
    const blockedBtn = screen.getByRole('button', { name: 'Установить' }) as HTMLButtonElement;
    expect(blockedBtn.disabled).toBe(true);

    const confirmSpy = vi.fn().mockResolvedValue(true);
    act(() => {
      usePluginStore.setState({
        pendingVsixPath: 'C:/tmp/good.vsix',
        auditPreview: makeAudit({ isClean: true, verdictCode: 'CLEAN' }),
        confirmInstallVsix: confirmSpy,
      });
    });

    const installBtn = screen.getByRole('button', { name: 'Установить' }) as HTMLButtonElement;
    expect(installBtn.disabled).toBe(false);
    fireEvent.click(installBtn);

    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledWith(true);
    });
  });

  it('handles contextual Ctrl+Alt+Z rollback and stops immediate propagation', async () => {
    const rollbackSpy = vi.fn().mockResolvedValue(true);
    usePluginStore.setState({
      isOpen: true,
      checkpoints: [makeCheckpoint()],
      rollbackLastCheckpoint: rollbackSpy,
    });

    render(<PluginManagerModal />);

    const trailingListener = vi.fn();
    window.addEventListener('keydown', trailingListener, true);

    const event = new KeyboardEvent('keydown', {
      key: 'z',
      code: 'KeyZ',
      ctrlKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    window.removeEventListener('keydown', trailingListener, true);

    await waitFor(() => {
      expect(rollbackSpy).toHaveBeenCalledTimes(1);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(trailingListener).not.toHaveBeenCalled();
  });

  it('closes on Escape and picks .vsix via cmd_dialog_pick_files', async () => {
    const auditSpy = vi.fn().mockResolvedValue(undefined);
    usePluginStore.setState({
      isOpen: true,
      startVsixAudit: auditSpy,
    });
    mockedInvoke.mockResolvedValueOnce(['C:/downloads/theme.vsix']);

    render(<PluginManagerModal />);

    fireEvent.click(screen.getByRole('button', { name: 'Установить .vsix с диска' }));
    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_dialog_pick_files');
      expect(auditSpy).toHaveBeenCalledWith('C:/downloads/theme.vsix');
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(usePluginStore.getState().isOpen).toBe(false);
  });
});
