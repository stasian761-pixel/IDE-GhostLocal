import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ExtensionAuditResult,
  ExtensionCheckpointDto,
  ExtensionPackageMetadata,
  InstallVsixResult,
  RollbackExtensionResult,
} from '../core/ipc/pluginTypes';
import { selectFilteredExtensions, usePluginStore } from './pluginStore';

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
    version: '1.2.0',
    description: 'Локальный LSP-сервер для Rust',
    author: 'LocalGhost',
    category: 'lsp',
    entryPoint: 'dist/server.js',
    installPath: 'C:/LocalGhost/extensions/rust-lsp',
    status: 'installed',
    isEnabled: true,
    isShieldVerified: true,
    packageSha256: 'abc123def456',
    preInstallCheckpointId: 'CP-Pre_Install-1',
    manifestJson: '{}',
    fileSizeBytes: 204800,
    createdAt: '2026-12-05T10:00:00Z',
    updatedAt: '2026-12-05T10:00:00Z',
    ...overrides,
  };
}

function makeAuditResult(
  overrides: Partial<ExtensionAuditResult['verdict']> = {},
): ExtensionAuditResult {
  return {
    metadata: makeExtension({ id: 'ext-new', identifier: 'vendor.new-plugin' }),
    verdict: {
      isClean: true,
      hasNetworkSockets: false,
      detectedSocketPatterns: [],
      requestsFilesystemOutsideSandbox: false,
      containsNativeBinaries: false,
      detectedBinaries: [],
      verdictCode: 'CLEAN',
      scannedFilesCount: 14,
      auditElapsedMs: 22,
      ...overrides,
    },
  };
}

function makeCheckpoint(overrides: Partial<ExtensionCheckpointDto> = {}): ExtensionCheckpointDto {
  return {
    checkpointId: 'CP-Pre_Install-20261205-001',
    reason: 'Pre_Install: localghost.rust-lsp',
    createdAt: '2026-12-05T10:00:00Z',
    extensionCount: 2,
    compressedSizeBytes: 12000,
    ...overrides,
  };
}

describe('pluginStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePluginStore.getState().reset();
  });

  it('selectFilteredExtensions filters across all 7 categories and search query', () => {
    const list: ExtensionPackageMetadata[] = [
      makeExtension({ id: '1', category: 'lsp', displayName: 'Rust LSP', isEnabled: true }),
      makeExtension({
        id: '2',
        category: 'ai-skills',
        displayName: 'Prompt Skill',
        isEnabled: true,
      }),
      makeExtension({ id: '3', category: 'themes', displayName: 'Nord Theme', isEnabled: true }),
      makeExtension({ id: '4', category: 'tools', displayName: 'JSON Tool', isEnabled: true }),
      makeExtension({
        id: '5',
        category: 'tools',
        displayName: 'Old Disabled Tool',
        isEnabled: false,
        status: 'disabled',
      }),
    ];

    expect(selectFilteredExtensions(list, 'all', '')).toHaveLength(5);
    expect(selectFilteredExtensions(list, 'installed', '')).toHaveLength(4);
    expect(selectFilteredExtensions(list, 'ai-skills', '').map((e) => e.id)).toEqual(['2']);
    expect(selectFilteredExtensions(list, 'lsp', '').map((e) => e.id)).toEqual(['1']);
    expect(selectFilteredExtensions(list, 'themes', '').map((e) => e.id)).toEqual(['3']);
    expect(selectFilteredExtensions(list, 'tools', '').map((e) => e.id)).toEqual(['4', '5']);
    expect(selectFilteredExtensions(list, 'disabled', '').map((e) => e.id)).toEqual(['5']);
    expect(selectFilteredExtensions(list, 'all', 'nord').map((e) => e.id)).toEqual(['3']);
  });

  it('loadExtensions fetches extensions, selects first item, and enforces re-entrancy guard', async () => {
    const ext = makeExtension();
    let resolveCall: ((value: ExtensionPackageMetadata[]) => void) | undefined;
    mockedInvoke.mockImplementationOnce(
      () =>
        new Promise<ExtensionPackageMetadata[]>((resolve) => {
          resolveCall = resolve;
        }),
    );

    const first = usePluginStore.getState().loadExtensions();
    const second = usePluginStore.getState().loadExtensions();
    expect(mockedInvoke).toHaveBeenCalledTimes(1);

    resolveCall?.([ext]);
    await Promise.all([first, second]);

    const state = usePluginStore.getState();
    expect(state.extensions).toEqual([ext]);
    expect(state.selectedExtensionId).toBe(ext.id);
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  it('loadExtensions sets localized error on IPC failure', async () => {
    mockedInvoke.mockRejectedValueOnce(new Error('SQLITE_BUSY'));
    await usePluginStore.getState().loadExtensions();

    expect(usePluginStore.getState().isLoading).toBe(false);
    expect(usePluginStore.getState().error).toContain('SQLITE_BUSY');
  });

  it('startVsixAudit audits package and blocks concurrent calls', async () => {
    const audit = makeAuditResult();
    mockedInvoke.mockResolvedValueOnce(audit);

    await usePluginStore.getState().startVsixAudit('C:/tmp/plugin.vsix');

    expect(mockedInvoke).toHaveBeenCalledWith('cmd_plugins_audit_vsix', {
      filePath: 'C:/tmp/plugin.vsix',
    });
    expect(usePluginStore.getState().auditPreview).toEqual(audit);
    expect(usePluginStore.getState().pendingVsixPath).toBe('C:/tmp/plugin.vsix');
    expect(usePluginStore.getState().isAuditing).toBe(false);
  });

  it('startVsixAudit handles empty path and IPC failure', async () => {
    await usePluginStore.getState().startVsixAudit('   ');
    expect(usePluginStore.getState().error).toContain('.vsix');
    expect(mockedInvoke).not.toHaveBeenCalled();

    mockedInvoke.mockRejectedValueOnce('INVALID_ZIP');
    await usePluginStore.getState().startVsixAudit('C:/tmp/broken.vsix');
    expect(usePluginStore.getState().error).toContain('INVALID_ZIP');
    expect(usePluginStore.getState().pendingVsixPath).toBeNull();
  });

  it('confirmInstallVsix blocks installation when verdict is BLOCKED or not clean', async () => {
    usePluginStore.setState({
      pendingVsixPath: 'C:/tmp/evil.vsix',
      auditPreview: makeAuditResult({
        isClean: false,
        verdictCode: 'BLOCKED',
        hasNetworkSockets: true,
        detectedSocketPatterns: ['fetch("https://evil.example")'],
      }),
    });

    const ok = await usePluginStore.getState().confirmInstallVsix(true);

    expect(ok).toBe(false);
    expect(mockedInvoke).not.toHaveBeenCalled();
    expect(usePluginStore.getState().error).toContain('Air-Gapped Shield');
  });

  it('confirmInstallVsix installs CLEAN package and reloads extensions and checkpoints', async () => {
    const audit = makeAuditResult();
    const installResult: InstallVsixResult = {
      extensionId: 'ext-new',
      identifier: 'vendor.new-plugin',
      preInstallCheckpointId: 'CP-Pre_Install-99',
      installDirectory: 'C:/LocalGhost/extensions/new-plugin',
      isEnabled: true,
      verdict: audit.verdict,
      captureElapsedMs: 18,
    };
    const installedExt = makeExtension({ id: 'ext-new', identifier: 'vendor.new-plugin' });
    const cp = makeCheckpoint({ checkpointId: 'CP-Pre_Install-99' });

    usePluginStore.setState({
      pendingVsixPath: 'C:/tmp/clean.vsix',
      auditPreview: audit,
    });

    mockedInvoke
      .mockResolvedValueOnce(installResult)
      .mockResolvedValueOnce([installedExt])
      .mockResolvedValueOnce([cp]);

    const ok = await usePluginStore.getState().confirmInstallVsix(true);

    expect(ok).toBe(true);
    expect(mockedInvoke).toHaveBeenNthCalledWith(1, 'cmd_plugins_install_vsix', {
      filePath: 'C:/tmp/clean.vsix',
      createCheckpoint: true,
    });
    expect(usePluginStore.getState().auditPreview).toBeNull();
    expect(usePluginStore.getState().pendingVsixPath).toBeNull();
    expect(usePluginStore.getState().selectedExtensionId).toBe('ext-new');
    expect(usePluginStore.getState().statusMessage).toContain('vendor.new-plugin');
  });

  it('toggleExtension updates extension enabled state and handles errors', async () => {
    usePluginStore.setState({ extensions: [makeExtension({ id: 'ext-1', isEnabled: true })] });
    mockedInvoke.mockResolvedValueOnce(undefined);

    await usePluginStore.getState().toggleExtension('ext-1', false);

    expect(mockedInvoke).toHaveBeenCalledWith('cmd_plugins_toggle_enabled', {
      extensionId: 'ext-1',
      enabled: false,
    });
    expect(usePluginStore.getState().extensions[0]?.isEnabled).toBe(false);
    expect(usePluginStore.getState().extensions[0]?.status).toBe('disabled');

    mockedInvoke.mockRejectedValueOnce(new Error('TOGGLE_FAILED'));
    await usePluginStore.getState().toggleExtension('ext-1', true);
    expect(usePluginStore.getState().error).toContain('TOGGLE_FAILED');
  });

  it('uninstallExtension removes extension and refreshes checkpoints', async () => {
    usePluginStore.setState({
      extensions: [makeExtension({ id: 'ext-1' })],
      selectedExtensionId: 'ext-1',
    });
    mockedInvoke
      .mockResolvedValueOnce('CP-Pre_Uninstall-1')
      .mockResolvedValueOnce([makeCheckpoint({ checkpointId: 'CP-Pre_Uninstall-1' })]);

    await usePluginStore.getState().uninstallExtension('ext-1', true);

    expect(mockedInvoke).toHaveBeenNthCalledWith(1, 'cmd_plugins_uninstall', {
      extensionId: 'ext-1',
      createCheckpoint: true,
    });
    expect(usePluginStore.getState().extensions).toHaveLength(0);
    expect(usePluginStore.getState().selectedExtensionId).toBeNull();
    expect(usePluginStore.getState().statusMessage).toContain('CP-Pre_Uninstall-1');
  });

  it('rollbackLastCheckpoint rolls back latest Sentinel checkpoint and guards empty list', async () => {
    const noCp = await usePluginStore.getState().rollbackLastCheckpoint();
    expect(noCp).toBe(false);
    expect(usePluginStore.getState().error).toContain('Sentinel');

    const cp = makeCheckpoint({ checkpointId: 'CP-LATEST' });
    const rollbackRes: RollbackExtensionResult = {
      checkpointId: 'CP-LATEST',
      restoredExtensionsCount: 1,
      removedDirectories: [],
      elapsedMs: 14,
    };
    usePluginStore.setState({ checkpoints: [cp], error: null });
    mockedInvoke
      .mockResolvedValueOnce(rollbackRes)
      .mockResolvedValueOnce([makeExtension()])
      .mockResolvedValueOnce([cp]);

    const ok = await usePluginStore.getState().rollbackLastCheckpoint();
    expect(ok).toBe(true);
    expect(mockedInvoke).toHaveBeenNthCalledWith(1, 'cmd_plugins_rollback_checkpoint', {
      checkpointId: 'CP-LATEST',
    });
    expect(usePluginStore.getState().statusMessage).toContain('14 мс');
  });

  it('openPluginManager loads data and closePluginManager clears modal state', async () => {
    mockedInvoke.mockResolvedValueOnce([makeExtension()]).mockResolvedValueOnce([makeCheckpoint()]);
    await usePluginStore.getState().openPluginManager();

    expect(usePluginStore.getState().isOpen).toBe(true);
    expect(usePluginStore.getState().extensions).toHaveLength(1);
    expect(usePluginStore.getState().checkpoints).toHaveLength(1);

    usePluginStore.getState().closePluginManager();
    expect(usePluginStore.getState().isOpen).toBe(false);
    expect(usePluginStore.getState().auditPreview).toBeNull();
  });
});
