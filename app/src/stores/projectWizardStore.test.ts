import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DeploymentProgressPayload,
  DeploymentResultSummary,
  GeneratedFileArtifact,
  ProjectTemplateMetadata,
  ValidatePathResponse,
} from '../core/ipc/projectWizardTypes';
import { selectFilteredTemplates, useProjectWizardStore } from './projectWizardStore';

const mockInvoke = vi.fn();
const mockListen = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

const MOCK_TEMPLATES: ProjectTemplateMetadata[] = [
  {
    id: 'react-vite',
    name: 'react-vite',
    displayName: 'React 19 + Vite + Tailwind v4',
    description: 'SPA на React 19',
    category: 'web',
    stackTags: ['React 19', 'Vite'],
    icon: 'atom',
    archivePath: 'resources/templates/react-vite.tar.zst',
    defaultEntryFile: 'src/App.tsx',
    hasPreconfiguredTests: true,
  },
  {
    id: 'rust-cli',
    name: 'rust-cli',
    displayName: 'Rust CLI Application',
    description: 'Консольная утилита на Rust',
    category: 'rust',
    stackTags: ['Rust 2021', 'CLI'],
    icon: 'terminal',
    archivePath: 'resources/templates/rust-cli.tar.zst',
    defaultEntryFile: 'src/main.rs',
    hasPreconfiguredTests: true,
  },
];

const MOCK_ARTIFACTS: GeneratedFileArtifact[] = [
  {
    relativePath: 'src/types/kickstart.ts',
    content: 'export interface Item { id: string; }',
    fileType: 'types',
    syntaxValid: true,
  },
  {
    relativePath: 'src/components/KickstartFeature.tsx',
    content: 'export const Feature = () => null;',
    fileType: 'component',
    syntaxValid: true,
  },
  {
    relativePath: 'src/__tests__/KickstartFeature.test.ts',
    content: 'export const ok = true;',
    fileType: 'test',
    syntaxValid: true,
  },
];

describe('projectWizardStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProjectWizardStore.getState().reset();
  });

  it('loads templates, selects first template, and filters by category', async () => {
    mockInvoke.mockResolvedValueOnce(MOCK_TEMPLATES);

    await useProjectWizardStore.getState().openWizard();

    const state = useProjectWizardStore.getState();
    expect(state.isOpen).toBe(true);
    expect(state.templates).toHaveLength(2);
    expect(state.selectedTemplateId).toBe('react-vite');
    expect(selectFilteredTemplates(state.templates, 'all')).toHaveLength(2);
    expect(selectFilteredTemplates(state.templates, 'rust')).toHaveLength(1);
  });

  it('respects re-entrancy guard and handles IPC error in loadTemplates', async () => {
    useProjectWizardStore.setState({ isLoadingTemplates: true });
    await useProjectWizardStore.getState().loadTemplates();
    expect(mockInvoke).not.toHaveBeenCalled();

    useProjectWizardStore.setState({ isLoadingTemplates: false });
    mockInvoke.mockRejectedValueOnce(new Error('ARCHIVE_MISSING'));
    await useProjectWizardStore.getState().loadTemplates();

    expect(useProjectWizardStore.getState().error).toContain('ARCHIVE_MISSING');
    expect(useProjectWizardStore.getState().isLoadingTemplates).toBe(false);
  });

  it('validates path, detects collision, and applies suggested name', async () => {
    const collisionResp: ValidatePathResponse = {
      isValid: false,
      fullPath: 'C:\\Projects\\my-app',
      errorCode: 'ALREADY_EXISTS_NOT_EMPTY',
      isCollision: true,
      suggestedResolvedName: 'my-app-2',
      fileCountInTarget: 4,
    };
    const cleanResp: ValidatePathResponse = {
      isValid: true,
      fullPath: 'C:\\Projects\\my-app-2',
      errorCode: null,
      isCollision: false,
      suggestedResolvedName: null,
      fileCountInTarget: 0,
    };
    mockInvoke.mockResolvedValueOnce(collisionResp).mockResolvedValueOnce(cleanResp);

    useProjectWizardStore.getState().setParentPath('C:\\Projects');
    useProjectWizardStore.getState().setProjectName('my-app');
    const first = await useProjectWizardStore.getState().validatePath();
    expect(first?.isCollision).toBe(true);

    await useProjectWizardStore.getState().applySuggestedName();
    const state = useProjectWizardStore.getState();
    expect(state.projectName).toBe('my-app-2');
    expect(state.validation?.isValid).toBe(true);
    expect(mockInvoke).toHaveBeenLastCalledWith('cmd_project_wizard_validate_path', {
      request: { parentDirectory: 'C:\\Projects', projectName: 'my-app-2' },
    });
  });

  it('runs AI Kickstart, handles empty prompt, re-entrancy, and abort', async () => {
    const emptyResult = await useProjectWizardStore.getState().runAiKickstart();
    expect(emptyResult).toEqual([]);
    expect(useProjectWizardStore.getState().error).toContain('Введите описание задачи');

    mockInvoke.mockResolvedValueOnce(MOCK_ARTIFACTS);
    useProjectWizardStore.getState().selectTemplate('react-vite');
    useProjectWizardStore.getState().setPromptText('Калькулятор себестоимости');
    const generated = await useProjectWizardStore.getState().runAiKickstart();
    expect(generated).toHaveLength(3);
    expect(useProjectWizardStore.getState().generatedArtifacts).toHaveLength(3);

    useProjectWizardStore.setState({ isGeneratingAi: true });
    mockInvoke.mockResolvedValueOnce(undefined);
    await useProjectWizardStore.getState().abortAiKickstart();
    expect(mockInvoke).toHaveBeenCalledWith('cmd_project_wizard_abort_ai_kickstart');
    expect(useProjectWizardStore.getState().isGeneratingAi).toBe(false);
  });

  it('executes deployment, supports cancelDeployment, and blocks closeWizard while deploying', async () => {
    const summary: DeploymentResultSummary = {
      projectPath: 'C:\\Projects\\my-app-2',
      gitCommitHash: 'a1b2c3d4e5f6',
      checkpointId: 'CP-000',
      indexedFilesCount: 7,
      generatedFiles: ['src/types/kickstart.ts'],
      elapsedTotalMs: 420,
    };
    mockInvoke.mockResolvedValueOnce(summary);

    useProjectWizardStore.setState({
      isOpen: true,
      selectedTemplateId: 'react-vite',
      projectName: 'my-app-2',
      parentPath: 'C:\\Projects',
      generatedArtifacts: MOCK_ARTIFACTS,
    });

    const result = await useProjectWizardStore.getState().executeDeployment();
    expect(result).toEqual(summary);
    expect(useProjectWizardStore.getState().deploymentSummary).toEqual(summary);
    expect(useProjectWizardStore.getState().deploymentProgress?.percentage).toBe(100);

    // Block closeWizard and allow cancelDeployment during active deployment
    useProjectWizardStore.setState({ isDeploying: true });
    useProjectWizardStore.getState().closeWizard();
    expect(useProjectWizardStore.getState().isOpen).toBe(true);

    mockInvoke.mockResolvedValueOnce(undefined);
    await useProjectWizardStore.getState().cancelDeployment();
    expect(mockInvoke).toHaveBeenCalledWith('cmd_project_wizard_cancel_deployment');
  });

  it('handles deployment IPC error with Clean Rollback message', async () => {
    mockInvoke.mockRejectedValueOnce(new Error('DEPLOYMENT_ABORTED'));
    useProjectWizardStore.setState({
      selectedTemplateId: 'react-vite',
      projectName: 'my-app',
      parentPath: 'C:\\Projects',
    });

    const result = await useProjectWizardStore.getState().executeDeployment();
    expect(result).toBeNull();
    expect(useProjectWizardStore.getState().isDeploying).toBe(false);
    expect(useProjectWizardStore.getState().error).toContain('Clean Rollback');
  });

  it('subscribes to project-wizard:deployment-progress and cleans up via unlisten()', async () => {
    const unlistenSpy = vi.fn();
    let capturedHandler: ((event: { payload: DeploymentProgressPayload }) => void) | undefined;
    mockListen.mockImplementationOnce(
      async (
        _eventName: string,
        handler: (event: { payload: DeploymentProgressPayload }) => void,
      ) => {
        capturedHandler = handler;
        return unlistenSpy;
      },
    );

    const unlisten = await useProjectWizardStore.getState().initDeploymentProgressListener();
    expect(mockListen).toHaveBeenCalledWith(
      'project-wizard:deployment-progress',
      expect.any(Function),
    );

    capturedHandler?.({
      payload: {
        currentStep: 3,
        totalSteps: 5,
        stepName: 'Инициализация Git',
        percentage: 65,
        speedInfo: 'a1b2c3d4',
      },
    });
    expect(useProjectWizardStore.getState().deploymentProgress?.currentStep).toBe(3);
    expect(useProjectWizardStore.getState().deploymentProgress?.percentage).toBe(65);

    unlisten();
    expect(unlistenSpy).toHaveBeenCalledTimes(1);
  });
});
