import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DeploymentResultSummary,
  GeneratedFileArtifact,
  ProjectTemplateMetadata,
  ValidatePathResponse,
} from '../../core/ipc/projectWizardTypes';
import { useAppStore } from '../../stores/appStore';
import { useProjectWizardStore } from '../../stores/projectWizardStore';
import { useWelcomeStore } from '../../stores/welcomeStore';
import { ProjectWizardModal } from './ProjectWizardModal';

const mockInvoke = vi.fn();
const mockUnlisten = vi.fn();
const mockListen = vi.fn().mockResolvedValue(mockUnlisten);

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
    description: 'Современное SPA-приложение на React 19.',
    category: 'web',
    stackTags: ['React 19', 'Vite', 'Vitest'],
    icon: 'atom',
    archivePath: 'resources/templates/react-vite.tar.zst',
    defaultEntryFile: 'src/App.tsx',
    hasPreconfiguredTests: true,
  },
  {
    id: 'rust-cli',
    name: 'rust-cli',
    displayName: 'Rust CLI Application',
    description: 'Консольная утилита на Rust 2021.',
    category: 'rust',
    stackTags: ['Rust 2021', 'cargo test'],
    icon: 'terminal',
    archivePath: 'resources/templates/rust-cli.tar.zst',
    defaultEntryFile: 'src/main.rs',
    hasPreconfiguredTests: true,
  },
];

const MOCK_ARTIFACTS: GeneratedFileArtifact[] = [
  {
    relativePath: 'src/types/kickstart.ts',
    content: 'export interface CostItem { id: string; }',
    fileType: 'types',
    syntaxValid: true,
  },
  {
    relativePath: 'src/components/KickstartFeature.tsx',
    content: 'export const CostCalc = () => null;',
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

describe('ProjectWizardModal (SCR-13)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProjectWizardStore.getState().reset();
    useAppStore.setState({
      currentScreen: 'welcome',
      activeProjectId: null,
      activeProjectPath: null,
      activeProjectName: null,
    });
    useWelcomeStore.setState({
      selectProject: vi.fn().mockResolvedValue({
        id: 'proj-new-1',
        name: 'my-app-2',
        path: 'C:\\Projects\\my-app-2',
        gitBranch: 'main',
        isPinned: false,
        lastOpenedAt: '2026-12-05T12:00:00Z',
        existsOnDisk: true,
      }),
    });
  });

  it('returns null when closed and cleans up event listener on unmount', async () => {
    const { container, rerender, unmount } = render(<ProjectWizardModal />);
    expect(container.firstChild).toBeNull();

    useProjectWizardStore.setState({
      isOpen: true,
      templates: MOCK_TEMPLATES,
      selectedTemplateId: 'react-vite',
    });
    rerender(<ProjectWizardModal />);

    await waitFor(() => {
      expect(mockListen).toHaveBeenCalledWith(
        'project-wizard:deployment-progress',
        expect.any(Function),
      );
    });

    unmount();
    expect(mockUnlisten).toHaveBeenCalledTimes(1);
  });

  it('walks through all 4 steps: template -> RESERVED_WIN32_NAME & collision -> AI Kickstart -> deployment & open editor', async () => {
    const reservedResp: ValidatePathResponse = {
      isValid: false,
      fullPath: 'C:\\Projects\\CON',
      errorCode: 'RESERVED_WIN32_NAME',
      isCollision: false,
      suggestedResolvedName: null,
      fileCountInTarget: 0,
    };
    const collisionResp: ValidatePathResponse = {
      isValid: false,
      fullPath: 'C:\\Projects\\my-app',
      errorCode: 'ALREADY_EXISTS_NOT_EMPTY',
      isCollision: true,
      suggestedResolvedName: 'my-app-2',
      fileCountInTarget: 3,
    };
    const validResp: ValidatePathResponse = {
      isValid: true,
      fullPath: 'C:\\Projects\\my-app-2',
      errorCode: null,
      isCollision: false,
      suggestedResolvedName: null,
      fileCountInTarget: 0,
    };
    const summaryResp: DeploymentResultSummary = {
      projectPath: 'C:\\Projects\\my-app-2',
      gitCommitHash: 'deadbeef12345678',
      checkpointId: 'CP-000',
      indexedFilesCount: 8,
      generatedFiles: MOCK_ARTIFACTS.map((a) => a.relativePath),
      elapsedTotalMs: 315,
    };

    mockInvoke.mockImplementation(
      async (cmd: string, args?: { request?: { projectName?: string } }) => {
        if (cmd === 'cmd_project_wizard_validate_path') {
          const name = args?.request?.projectName;
          if (name === 'CON') return reservedResp;
          if (name === 'my-app') return collisionResp;
          return validResp;
        }
        if (cmd === 'cmd_project_wizard_start_ai_kickstart') {
          return MOCK_ARTIFACTS;
        }
        if (cmd === 'cmd_project_wizard_execute_deployment') {
          return summaryResp;
        }
        return undefined;
      },
    );

    useProjectWizardStore.setState({
      isOpen: true,
      step: 1,
      templates: MOCK_TEMPLATES,
      selectedTemplateId: 'react-vite',
      parentPath: 'C:\\Projects',
      projectName: 'my-app',
    });

    render(<ProjectWizardModal />);

    // Step 1: filter category & select template
    expect(screen.getByText('React 19 + Vite + Tailwind v4')).toBeInTheDocument();
    expect(screen.getAllByText('100% Offline (tar.zst)').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Rust' }));
    expect(screen.getByText('Rust CLI Application')).toBeInTheDocument();
    expect(screen.queryByText('React 19 + Vite + Tailwind v4')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Все' }));
    fireEvent.click(screen.getByText('React 19 + Vite + Tailwind v4'));
    fireEvent.click(screen.getByRole('button', { name: /далее/i }));

    // Step 2: RESERVED_WIN32_NAME -> collision -> applySuggestedName -> valid
    const nameInput = screen.getByLabelText('Имя проекта');
    fireEvent.change(nameInput, { target: { value: 'CON' } });
    await waitFor(() => {
      expect(screen.getByText(/RESERVED_WIN32_NAME/i)).toBeInTheDocument();
    });

    fireEvent.change(nameInput, { target: { value: 'my-app' } });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Создать как my-app-2/i })).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Создать как my-app-2/i }));
    });
    await waitFor(() => {
      expect(screen.getByText(/Папка свободна/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /далее/i }));

    // Step 3: AI Kickstart quick chip + generate + preview
    fireEvent.click(screen.getByRole('button', { name: 'Калькулятор себестоимости' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Сгенерировать код \(Локальный AI\)/i }));
    });
    await waitFor(() => {
      expect(screen.getByText('src/types/kickstart.ts')).toBeInTheDocument();
      expect(screen.getAllByText('Синтаксис проверен ✓')).toHaveLength(3);
    });

    // Step 4: Deploy & verify DeploymentSuccessCard -> Open in editor
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Создать проект!/i }));
    });
    await waitFor(() => {
      expect(screen.getByText('Проект успешно развёрнут!')).toBeInTheDocument();
      expect(screen.getByText('deadbeef')).toBeInTheDocument();
      expect(screen.getByText('CP-000')).toBeInTheDocument();
      expect(screen.getByText('8 файлов')).toBeInTheDocument();
      expect(screen.getByText('315 мс')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Открыть проект в редакторе/i }));
    });
    expect(useAppStore.getState().currentScreen).toBe('workspace');
    expect(useAppStore.getState().activeProjectPath).toBe('C:\\Projects\\my-app-2');
    expect(useProjectWizardStore.getState().isOpen).toBe(false);
  });

  it('renders progress bar and Clean Rollback button while deploying, and protects Escape during deploy', async () => {
    mockInvoke.mockResolvedValue(undefined);
    useProjectWizardStore.setState({
      isOpen: true,
      step: 4,
      isDeploying: true,
      deploymentProgress: {
        currentStep: 3,
        totalSteps: 5,
        stepName: 'Инициализация Git',
        percentage: 60,
        speedInfo: 'abc12345',
      },
    });

    render(<ProjectWizardModal />);

    const bar = screen.getByRole('progressbar', { name: /Прогресс развертывания проекта/i });
    expect(bar).toHaveAttribute('aria-valuenow', '60');

    // Escape should NOT close while deploying
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useProjectWizardStore.getState().isOpen).toBe(true);

    // Click Clean Rollback
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Отменить \(Clean Rollback\)/i }));
    });
    expect(mockInvoke).toHaveBeenCalledWith('cmd_project_wizard_cancel_deployment');

    // Once deployment finishes, Escape closes wizard
    act(() => {
      useProjectWizardStore.setState({ isDeploying: false });
    });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useProjectWizardStore.getState().isOpen).toBe(false);
  });
});
