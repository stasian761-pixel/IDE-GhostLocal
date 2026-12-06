import { invoke } from '@tauri-apps/api/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useModelHubStore } from '../../stores/modelHubStore';
import { useRulesStore } from '../../stores/rulesStore';
import { WebGatewayTab } from './WebGatewayTab';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

describe('WebGatewayTab (Fresh Search, Source Links & Knowledge Memory)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useModelHubStore.getState().reset();
  });

  it('clears stale webPageResult on new search and displays clickable source links + save to KB/memory', async () => {
    useModelHubStore.setState({
      webPageResult: {
        url: 'https://robokassa.com/',
        host: 'robokassa.com',
        title: 'Платежный агрегатор Robokassa',
        contentText: 'Old cached page',
        contentLength: 15,
        truncated: false,
        fetchedAt: '2026-12-06T10:00:00Z',
      },
    });

    mockedInvoke.mockResolvedValueOnce([
      {
        title: 'Context7 MCP Docs',
        url: 'https://context7.com/docs',
        snippet: 'Up-to-date documentation for LLMs',
      },
    ]);

    render(<WebGatewayTab />);
    expect(screen.getByText(/Платежный агрегатор Robokassa/)).toBeTruthy();

    const input = screen.getByLabelText(/Веб-поиск документации/i);
    fireEvent.change(input, { target: { value: 'context7' } });
    fireEvent.click(screen.getByRole('button', { name: /Искать через Shield/i }));

    await waitFor(() => {
      expect(screen.getByText('Context7 MCP Docs')).toBeTruthy();
    });
    expect(screen.queryByText(/Платежный агрегатор Robokassa/)).toBeNull();

    const sourceLink = screen.getByRole('link', { name: /https:\/\/context7\.com\/docs/i });
    expect(sourceLink.getAttribute('href')).toBe('https://context7.com/docs');

    const createRuleSpy = vi.fn().mockResolvedValue({ id: 'rule-1' });
    useRulesStore.setState({ createRule: createRuleSpy });
    mockedInvoke.mockResolvedValueOnce({ id: 'ep-1' });

    fireEvent.click(screen.getByRole('button', { name: /Сохранить Context7 MCP Docs/i }));

    await waitFor(() => {
      expect(createRuleSpy).toHaveBeenCalled();
      expect(screen.getByText(/Сохранено в базу знаний/i)).toBeTruthy();
    });
  });
});
