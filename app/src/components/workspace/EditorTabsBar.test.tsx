import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EditorTab } from '../../core/ipc/types';
import { EditorTabsBar } from './EditorTabsBar';

const mockTabs: EditorTab[] = [
  {
    id: '1',
    filePath: 'C:/repo/src/main.ts',
    fileName: 'main.ts',
    isDirty: false,
    mtimeMs: 1000,
    content: 'const x = 1;',
    savedContent: 'const x = 1;',
  },
  {
    id: '2',
    filePath: 'C:/repo/src/lib.rs',
    fileName: 'lib.rs',
    isDirty: true,
    mtimeMs: 2000,
    content: 'pub fn test() {}',
    savedContent: 'pub fn old() {}',
  },
];

describe('EditorTabsBar component', () => {
  it('renders nothing when tabs are empty', () => {
    const { container } = render(
      <EditorTabsBar tabs={[]} activeTabId={null} onSelectTab={vi.fn()} onCloseTab={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders tabs list and indicates active tab', () => {
    render(
      <EditorTabsBar tabs={mockTabs} activeTabId="1" onSelectTab={vi.fn()} onCloseTab={vi.fn()} />,
    );

    expect(screen.getByText('main.ts')).toBeInTheDocument();
    expect(screen.getByText('lib.rs')).toBeInTheDocument();

    const activeTabEl = screen.getByText('main.ts').closest('[role="tab"]');
    expect(activeTabEl).toHaveAttribute('aria-selected', 'true');

    const inactiveTabEl = screen.getByText('lib.rs').closest('[role="tab"]');
    expect(inactiveTabEl).toHaveAttribute('aria-selected', 'false');
  });

  it('calls onSelectTab when a tab is clicked or Enter is pressed', () => {
    const onSelectTab = vi.fn();
    render(
      <EditorTabsBar
        tabs={mockTabs}
        activeTabId="1"
        onSelectTab={onSelectTab}
        onCloseTab={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText('lib.rs'));
    expect(onSelectTab).toHaveBeenCalledWith('2');

    const mainTab = screen.getByText('main.ts').closest('[role="tab"]');
    expect(mainTab).not.toBeNull();
    if (mainTab) {
      fireEvent.keyDown(mainTab, { key: 'Enter' });
      expect(onSelectTab).toHaveBeenCalledWith('1');
    }
  });

  it('shows dirty dot for modified tab and calls onCloseTab when close button clicked', () => {
    const onCloseTab = vi.fn();
    render(
      <EditorTabsBar
        tabs={mockTabs}
        activeTabId="2"
        onSelectTab={vi.fn()}
        onCloseTab={onCloseTab}
      />,
    );

    expect(screen.getByTitle('Несохраненные изменения')).toBeInTheDocument();

    const closeBtn = screen.getByLabelText('Закрыть вкладку lib.rs');
    fireEvent.click(closeBtn);
    expect(onCloseTab).toHaveBeenCalledWith(mockTabs[1]);
  });

  it('calls onCloseSavedTabs and onCloseOtherTabs when extra buttons clicked', () => {
    const onCloseSavedTabs = vi.fn();
    const onCloseOtherTabs = vi.fn();

    render(
      <EditorTabsBar
        tabs={mockTabs}
        activeTabId="1"
        onSelectTab={vi.fn()}
        onCloseTab={vi.fn()}
        onCloseOtherTabs={onCloseOtherTabs}
        onCloseSavedTabs={onCloseSavedTabs}
      />,
    );

    fireEvent.click(screen.getByText('Закрыть сохраненные'));
    expect(onCloseSavedTabs).toHaveBeenCalled();

    fireEvent.click(screen.getByText('Закрыть другие'));
    expect(onCloseOtherTabs).toHaveBeenCalledWith('1');
  });
});
