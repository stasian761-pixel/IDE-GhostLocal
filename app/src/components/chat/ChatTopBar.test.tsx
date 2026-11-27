import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../stores/appStore';
import { useGitStore } from '../../stores/gitStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { ChatTopBar } from './ChatTopBar';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';

describe('ChatTopBar Component (Project Switcher & Git Management)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGitStore.getState().reset();
    useAppStore.setState({
      activeProjectName: 'Proxy TG',
      activeProjectPath: '/projects/proxy-tg',
    });
    useWorkspaceStore.setState({ projectPath: '/projects/proxy-tg' });
  });

  it('renders Project Name and Git Branch, and does NOT render "Локальный ПК"', () => {
    useGitStore.setState({ currentBranch: 'main' });
    render(<ChatTopBar projectPath="/projects/proxy-tg" projectName="Proxy TG" />);

    expect(screen.getByText('Proxy TG')).toBeInTheDocument();
    expect(screen.getByText('main')).toBeInTheDocument();
    // Rule: "Левый элемент 'Локальный ПК' убери он не нужен"
    expect(screen.queryByText('Локальный ПК')).toBeNull();
  });

  it('opens Project Switcher menu with recent projects and open folder option', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_welcome_get_recent_projects') {
        return [
          {
            id: 'p-1',
            name: 'LocalGhost IDE',
            path: '/projects/localghost',
            isPinned: false,
            lastOpenedAt: '2026-01-01',
            existsOnDisk: true,
          },
        ];
      }
      return null;
    });

    render(<ChatTopBar projectPath="/projects/proxy-tg" projectName="Proxy TG" />);

    const projectBtn = screen.getByRole('button', { name: /Выбрать или открыть проект/i });
    fireEvent.click(projectBtn);

    expect(screen.getByRole('menu', { name: /Меню выбора проекта/i })).toBeInTheDocument();
    expect(screen.getByText(/Открыть папку с диска.../i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('LocalGhost IDE')).toBeInTheDocument();
    });

    // Selecting a recent project updates active project
    fireEvent.click(screen.getByText('LocalGhost IDE'));
    expect(useAppStore.getState().activeProjectName).toBe('LocalGhost IDE');
    expect(useWorkspaceStore.getState().projectPath).toBe('/projects/localghost');
  });

  it('opens Git menu, displays branches, dirty status and handles Pull action', async () => {
    useGitStore.setState({
      currentBranch: 'main',
      branches: ['main', 'dev', 'feat/chat'],
      dirtyCount: 3,
      commits: [
        {
          hash: 'c123456789',
          shortHash: 'c123456',
          message: 'chore: update git engine',
          author: 'Dev',
          date: '5m ago',
        },
      ],
    });

    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'cmd_git_action') {
        return {
          success: true,
          message: 'Changes pulled cleanly',
          action: 'pull',
        };
      }
      if (cmd === 'cmd_git_get_branches_info') {
        return {
          currentBranch: 'main',
          branches: ['main', 'dev', 'feat/chat'],
          dirtyCount: 3,
          commits: [
            {
              hash: 'c123456789',
              shortHash: 'c123456',
              message: 'chore: update git engine',
              author: 'Dev',
              date: '5m ago',
            },
          ],
        };
      }
      return null;
    });

    render(<ChatTopBar projectPath="/projects/proxy-tg" projectName="Proxy TG" />);

    // Wait for initial mount fetch to complete
    await waitFor(() => {
      expect(useGitStore.getState().isLoading).toBe(false);
    });

    const gitBtn = screen.getByRole('button', { name: /Управление веткой Git/i });
    fireEvent.click(gitBtn);

    expect(screen.getByRole('menu', { name: /Меню Git/i })).toBeInTheDocument();
    expect(screen.getByText('3 изм.')).toBeInTheDocument();
    expect(screen.getByText('feat/chat')).toBeInTheDocument();
    expect(screen.getByText('chore: update git engine')).toBeInTheDocument();

    // Trigger Pull action
    const pullBtn = screen.getByRole('button', { name: /Pull/i });
    await waitFor(() => {
      expect(pullBtn).not.toBeDisabled();
    });

    await act(async () => {
      fireEvent.click(pullBtn);
    });

    await waitFor(() => {
      expect(useGitStore.getState().lastActionMessage).toBe('Changes pulled cleanly');
    });
  });
});
