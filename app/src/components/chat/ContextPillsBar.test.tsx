import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ContextAttachment } from '../../stores/chatStore';
import { ContextPillsBar } from './ContextPillsBar';

describe('ContextPillsBar Component (REQ-SUB-007)', () => {
  const mockAttachments: ContextAttachment[] = [
    {
      id: 'att-1',
      type: 'folder',
      path: '/projects/my-app/src',
      name: 'src',
    },
    {
      id: 'att-2',
      type: 'file',
      path: '/projects/my-app/src/index.ts',
      name: 'index.ts',
    },
    {
      id: 'att-3',
      type: 'code_snippet',
      path: '/projects/my-app/src/utils.ts',
      name: 'utils.ts',
      lineRange: { start: 10, end: 25 },
    },
  ];

  it('does not render when attachments list is empty', () => {
    const onRemove = vi.fn();
    render(<ContextPillsBar attachments={[]} onRemove={onRemove} />);

    expect(screen.queryByLabelText(/Прикрепленный контекст задачи/i)).toBeNull();
  });

  it('renders chips for folders, files, and code snippets', () => {
    const onRemove = vi.fn();
    render(<ContextPillsBar attachments={mockAttachments} onRemove={onRemove} />);

    expect(screen.getByText('@folder/src')).toBeInTheDocument();
    expect(screen.getByText('@file/index.ts')).toBeInTheDocument();
    expect(screen.getByText('utils.ts#L10-L25')).toBeInTheDocument();
  });

  it('calls onRemove when clicking delete button on a chip', () => {
    const onRemove = vi.fn();
    render(<ContextPillsBar attachments={mockAttachments} onRemove={onRemove} />);

    const removeBtn = screen.getByRole('button', { name: /Удалить index.ts/i });
    fireEvent.click(removeBtn);

    expect(onRemove).toHaveBeenCalledWith('att-2');
  });

  it('renders clear all button when more than 2 attachments are present', () => {
    const onRemove = vi.fn();
    const onClearAll = vi.fn();
    render(
      <ContextPillsBar attachments={mockAttachments} onRemove={onRemove} onClearAll={onClearAll} />,
    );

    const clearAllBtn = screen.getByRole('button', { name: /Очистить все/i });
    fireEvent.click(clearAllBtn);

    expect(onClearAll).toHaveBeenCalled();
  });
});
