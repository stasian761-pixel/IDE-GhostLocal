import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { MarkdownViewer } from './MarkdownViewer';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('MarkdownViewer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWorkspaceStore.setState({ openTabs: [], activeTabId: null, projectPath: 'C:/project' });
  });

  it('renders headings and bold text', () => {
    const md = '# Main Title\n\n## Subheading\n\n**Bold Text** and regular text.';
    render(<MarkdownViewer content={md} />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Main Title');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Subheading');
    expect(screen.getByText('Bold Text')).toBeInTheDocument();
  });

  it('renders clickable file links and opens file in workspaceStore on click', () => {
    const openFileSpy = vi.spyOn(useWorkspaceStore.getState(), 'openFile');
    const md = '📁 **Файл инструкции:** [C:/project/SKILL.md](file:///C:/project/SKILL.md)';

    render(<MarkdownViewer content={md} />);

    const linkBtn = screen.getByRole('button', { name: /C:\/project\/SKILL\.md/i });
    expect(linkBtn).toBeInTheDocument();

    fireEvent.click(linkBtn);
    expect(openFileSpy).toHaveBeenCalledWith('C:/project/SKILL.md');
  });

  it('renders Monaco action button and opens file in workspaceStore on click', () => {
    const openFileSpy = vi.spyOn(useWorkspaceStore.getState(), 'openFile');
    const md = '[📝 Открыть SKILL.md в Monaco Editor](file:///C:/project/SKILL.md)';

    render(<MarkdownViewer content={md} />);

    const actionBtn = screen.getByRole('button', { name: /Открыть SKILL\.md в Monaco Editor/i });
    expect(actionBtn).toBeInTheDocument();

    fireEvent.click(actionBtn);
    expect(openFileSpy).toHaveBeenCalledWith('C:/project/SKILL.md');
  });
});
