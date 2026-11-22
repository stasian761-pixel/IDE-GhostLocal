import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InlineStreamChunk, InlineTargetRange } from '../core/ipc/types';
import { useInlineAgentStore } from './inlineAgentStore';

let lastRegisteredChannel: { onmessage: (chunk: InlineStreamChunk) => void } | null = null;

vi.mock('@tauri-apps/api/core', () => {
  return {
    invoke: vi.fn(),
    Channel: class MockChannel {
      onmessage: (chunk: InlineStreamChunk) => void = () => {};
      constructor() {
        lastRegisteredChannel = this;
      }
    },
  };
});

describe('inlineAgentStore (TASK-013 / FEAT-SCR02-006)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lastRegisteredChannel = null;
    useInlineAgentStore.getState().reset();
  });

  it('initializes with default closed state', () => {
    const state = useInlineAgentStore.getState();
    expect(state.isOpen).toBe(false);
    expect(state.targetRange).toBeNull();
    expect(state.selectedCode).toBe('');
    expect(state.promptText).toBe('');
    expect(state.isGenerating).toBe(false);
  });

  it('openOverlay sets target range, selected code and opens overlay', () => {
    const range: InlineTargetRange = {
      startLineNumber: 10,
      startColumn: 1,
      endLineNumber: 15,
      endColumn: 20,
    };

    useInlineAgentStore.getState().openOverlay(range, 'const a = 10;');

    const state = useInlineAgentStore.getState();
    expect(state.isOpen).toBe(true);
    expect(state.targetRange).toEqual(range);
    expect(state.selectedCode).toBe('const a = 10;');
    expect(state.promptText).toBe('');
    expect(state.isGenerating).toBe(false);
  });

  it('addMention and removeMention manage context files list', () => {
    useInlineAgentStore.getState().addMention('src/types.ts');
    useInlineAgentStore.getState().addMention('src/types.ts'); // duplicate check
    useInlineAgentStore.getState().addMention('src/utils.ts');

    expect(useInlineAgentStore.getState().mentionedFiles).toEqual(['src/types.ts', 'src/utils.ts']);

    useInlineAgentStore.getState().removeMention('src/types.ts');
    expect(useInlineAgentStore.getState().mentionedFiles).toEqual(['src/utils.ts']);
  });

  it('startGeneration initiates streaming and updates tokens telemetry', async () => {
    vi.mocked(invoke).mockResolvedValue('test-session-123');

    useInlineAgentStore
      .getState()
      .openOverlay(
        { startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 1 },
        'const oldCode = true;',
      );
    useInlineAgentStore.getState().setPromptText('Make it false');

    await useInlineAgentStore.getState().startGeneration('C:/project', 'src/test.ts');

    expect(useInlineAgentStore.getState().isGenerating).toBe(true);
    expect(useInlineAgentStore.getState().sessionId).toBe('test-session-123');
    expect(invoke).toHaveBeenCalledWith('cmd_inline_start_generation', expect.any(Object));

    // Simulate incoming chunks
    expect(lastRegisteredChannel).not.toBeNull();
    lastRegisteredChannel?.onmessage({
      deltaText: 'const newCode',
      tokensGenerated: 3,
      tokensPerSecond: 30.0,
      isFinished: false,
    });

    let state = useInlineAgentStore.getState();
    expect(state.streamedResult).toBe('const newCode');
    expect(state.tokensTotal).toBe(3);
    expect(state.tokensPerSec).toBe(30.0);

    // Simulate completion
    lastRegisteredChannel?.onmessage({
      deltaText: ' = false;',
      tokensGenerated: 6,
      tokensPerSecond: 32.5,
      isFinished: true,
      finishReason: 'stop',
    });

    state = useInlineAgentStore.getState();
    expect(state.isGenerating).toBe(false);
    expect(state.tokensTotal).toBe(6);
    expect(state.tokensPerSec).toBe(32.5);
  });

  it('abortGeneration calls backend cancellation and stops generation', async () => {
    vi.mocked(invoke).mockResolvedValue(true);

    useInlineAgentStore.setState({
      isOpen: true,
      isGenerating: true,
      sessionId: 'session-to-abort',
    });

    await useInlineAgentStore.getState().abortGeneration();

    expect(invoke).toHaveBeenCalledWith('cmd_inline_abort_generation', {
      sessionId: 'session-to-abort',
    });
    expect(useInlineAgentStore.getState().isGenerating).toBe(false);
  });

  it('applyResult returns streamed code and closes overlay', () => {
    useInlineAgentStore.setState({
      isOpen: true,
      streamedResult: 'export const result = 42;',
    });

    const code = useInlineAgentStore.getState().applyResult();
    expect(code).toBe('export const result = 42;');
    expect(useInlineAgentStore.getState().isOpen).toBe(false);
  });

  it('sendToDiffViewer returns original and modified code and closes overlay', () => {
    useInlineAgentStore.setState({
      isOpen: true,
      selectedCode: 'const x = 1;',
      streamedResult: 'const x = 2;',
    });

    const diff = useInlineAgentStore.getState().sendToDiffViewer();
    expect(diff).toEqual({
      original: 'const x = 1;',
      modified: 'const x = 2;',
    });
    expect(useInlineAgentStore.getState().isOpen).toBe(false);
  });
});
