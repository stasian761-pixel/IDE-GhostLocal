import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCustomizationsStore } from '../../stores/customizationsStore';
import { CustomizationsModal } from './CustomizationsModal';

describe('CustomizationsModal Component (Antigravity Reference)', () => {
  const onCloseMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useCustomizationsStore.setState({
      registry: {
        skills_and_rules: [
          {
            id: 'skill-dev-guide',
            name: 'dev-doc-guide',
            command: '/dev-doc-guide',
            scope: 'Built In',
            kind: 'skill',
            description: 'Обязательный мастер-скилл для любого AI-агента',
            path: 'k:/New project IDE/.agents/skills/dev-doc-guide/SKILL.md',
          },
          {
            id: 'rule-air-gap',
            name: '01-air-gapped-shield-rules',
            command: '01-air-gapped-shield-rules.md',
            scope: 'Workspace',
            kind: 'rule',
            description: '100% Offline-First изоляция',
            path: 'k:/New project IDE/Rules/01-air-gapped-shield-rules.md',
          },
        ],
        custom_agents: [
          {
            id: 'agent-coder',
            name: 'coder',
            command: '/coder',
            scope: 'Workspace',
            kind: 'agent',
            description: 'Senior Desktop & Systems Coder',
            path: 'k:/New project IDE/Subagents/coder.md',
          },
        ],
        plugins_count: 0,
      },
      activeFile: null,
      searchQuery: '',
      scopeFilter: 'all',
      isLoading: false,
      error: null,
    });
  });

  it('does not render when isOpen is false', () => {
    render(<CustomizationsModal isOpen={false} onClose={onCloseMock} />);
    expect(screen.queryByText('Customizations')).toBeNull();
  });

  it('renders title, search input, tabs, and sections when isOpen is true', () => {
    render(<CustomizationsModal isOpen={true} onClose={onCloseMock} />);

    expect(screen.getByText('Customizations')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search customizations...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Marketplace' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Installed' })).toBeInTheDocument();
    expect(screen.getByTestId('customizations-rules-section')).toBeInTheDocument();
    expect(screen.getByTestId('customizations-skills-section')).toBeInTheDocument();
    expect(screen.getByTestId('customizations-subagents-section')).toBeInTheDocument();
    expect(screen.getAllByText('/dev-doc-guide').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('01-air-gapped-shield-rules.md')).toBeInTheDocument();
    expect(screen.getByText('/coder')).toBeInTheDocument();
    expect(screen.getByText('Built In')).toBeInTheDocument();
    expect(screen.getAllByText('Workspace').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Использует скиллы:/i)).toBeInTheDocument();
  });

  it('filters items when user types in search input', () => {
    render(<CustomizationsModal isOpen={true} onClose={onCloseMock} />);

    const searchInput = screen.getByPlaceholderText('Search customizations...');
    fireEvent.change(searchInput, { target: { value: 'air-gapped' } });

    expect(screen.getByText('01-air-gapped-shield-rules.md')).toBeInTheDocument();
    expect(screen.queryByText('/dev-doc-guide')).toBeNull();
  });

  it('switches to Marketplace tab and displays catalog', () => {
    render(<CustomizationsModal isOpen={true} onClose={onCloseMock} />);

    const marketplaceTab = screen.getByRole('button', { name: 'Marketplace' });
    fireEvent.click(marketplaceTab);

    expect(screen.getByText(/Каталог навыков и плагинов LocalGhost/i)).toBeInTheDocument();
    expect(screen.getByText('DAP Debugger')).toBeInTheDocument();
  });

  it('opens CreateSkillModal when clicking + Create button', () => {
    render(<CustomizationsModal isOpen={true} onClose={onCloseMock} />);

    const createBtn = screen.getByRole('button', { name: /\+ Create/i });
    fireEvent.click(createBtn);

    expect(screen.getByText('Создать новый навык (Skill)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('my-automation-tool')).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked or Escape key pressed', () => {
    render(<CustomizationsModal isOpen={true} onClose={onCloseMock} />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCloseMock).toHaveBeenCalled();
  });
});
