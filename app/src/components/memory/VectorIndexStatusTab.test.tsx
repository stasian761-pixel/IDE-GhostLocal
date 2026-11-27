import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useVectorIndexStore } from '../../stores/vectorIndexStore';
import { VectorIndexStatusTab } from './VectorIndexStatusTab';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('VectorIndexStatusTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useVectorIndexStore.setState({
      isIndexing: false,
      isPaused: false,
      isComplete: true,
      progress: 100,
      processedFiles: 42,
      totalFiles: 42,
      totalChunks: 180,
      currentFile: '',
      chunksPerSec: 135.2,
      error: null,
      searchResults: [],
      isSearching: false,
    });
  });

  it('renders knowledge base metrics ribbon', () => {
    render(<VectorIndexStatusTab projectId="test_proj" />);

    expect(screen.getByText('Семантический AST-векторизатор и база знаний')).toBeInTheDocument();
    expect(screen.getByText('42 / 42')).toBeInTheDocument();
    expect(screen.getByText('180')).toBeInTheDocument();
    expect(screen.getByText(/135.2/)).toBeInTheDocument();
    expect(screen.getByText('✅ Синхронизировано')).toBeInTheDocument();
  });

  it('triggers search when submitting query in playground', () => {
    const searchSemanticSpy = vi.spyOn(useVectorIndexStore.getState(), 'searchSemantic');
    render(<VectorIndexStatusTab projectId="test_proj" />);

    const input = screen.getByPlaceholderText(/Семантический поиск по кодовой базе/i);
    fireEvent.change(input, { target: { value: 'маржа заказа' } });

    const btn = screen.getByRole('button', { name: 'Искать чанки' });
    fireEvent.click(btn);

    expect(searchSemanticSpy).toHaveBeenCalledWith('test_proj', 'маржа заказа');
  });
});
