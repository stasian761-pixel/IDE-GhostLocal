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

    mockedInvoke
      .mockResolvedValueOnce(false) // cmd_web_gateway_has_tavily_key on mount
      .mockResolvedValueOnce([
        {
          title: 'Context7 MCP Docs',
          url: 'https://context7.com/docs',
          snippet: 'Up-to-date documentation for LLMs',
        },
      ])
      .mockResolvedValueOnce([]); // cmd_model_hub_get_audit_log after search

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

  it('displays DuckDuckGo fallback initially, switches to Tavily Search активен on save, and clears key on delete', async () => {
    mockedInvoke
      .mockResolvedValueOnce(false) // checkTavilyKey on mount
      .mockResolvedValueOnce(true) // saveTavilyKey('tvly-secret-123')
      .mockResolvedValueOnce(false); // saveTavilyKey('')

    render(<WebGatewayTab />);

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_web_gateway_has_tavily_key');
    });
    expect(screen.getByText('DuckDuckGo (fallback без ключа)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Удалить ключ/i })).toBeNull();

    const keyInput = screen.getByLabelText('API-ключ Tavily Search') as HTMLInputElement;
    expect(keyInput.type).toBe('password');

    fireEvent.change(keyInput, { target: { value: 'tvly-secret-123' } });
    fireEvent.click(screen.getByRole('button', { name: /Сохранить ключ/i }));

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_web_gateway_set_tavily_key', {
        apiKey: 'tvly-secret-123',
      });
      expect(screen.getByText('Tavily Search активен')).toBeTruthy();
    });
    expect(keyInput.value).toBe('');

    const deleteButton = screen.getByRole('button', { name: /Удалить ключ/i });
    fireEvent.click(deleteButton);

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith('cmd_web_gateway_set_tavily_key', {
        apiKey: '',
      });
      expect(screen.getByText('DuckDuckGo (fallback без ключа)')).toBeTruthy();
    });
  });

  it('renders Tavily synthesized answer card (isAnswer=true) and publishedDate + Tavily provider badge', async () => {
    mockedInvoke.mockResolvedValueOnce(true); // checkTavilyKey on mount
    useModelHubStore.setState({
      hasTavilyKey: true,
      webSearchResults: [
        {
          title: 'Tavily Answer',
          url: '',
          snippet: 'Tauri v2 использует invoke() и serde camelCase для IPC.',
          provider: 'tavily',
          isAnswer: true,
        },
        {
          title: 'Tauri v2 Calling Rust from the Frontend',
          url: 'https://v2.tauri.app/develop/calling-rust/',
          snippet: 'Official guide to Tauri v2 commands.',
          publishedDate: '2026-11-20',
          provider: 'tavily',
          isAnswer: false,
        },
      ],
    });

    render(<WebGatewayTab />);

    const answerCard = screen.getByRole('region', { name: 'Краткий ответ Tavily' });
    expect(answerCard).toBeTruthy();
    expect(
      screen.getByText('Tauri v2 использует invoke() и serde camelCase для IPC.'),
    ).toBeTruthy();
    // Answer card with empty url must not render a broken link
    expect(answerCard.querySelector('a')).toBeNull();

    expect(screen.getByText('Tauri v2 Calling Rust from the Frontend')).toBeTruthy();
    expect(screen.getByText('2026-11-20')).toBeTruthy();
    expect(screen.getAllByText('Tavily').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Результаты поиска (1)')).toBeTruthy();
  });
});
