import { invoke } from '@tauri-apps/api/core';

/**
 * Opens the native LoRA file dialog filtered for `.gguf` and `.safetensors` files.
 * Gracefully falls back to `cmd_dialog_pick_files` if `cmd_dialog_pick_lora_files` is unavailable.
 */
export async function pickLoraFilesFromDisk(initialDir?: string | null): Promise<string[]> {
  try {
    const picked = await invoke<string[]>('cmd_dialog_pick_lora_files', {
      initialDir: initialDir ?? null,
    });
    if (Array.isArray(picked)) {
      return picked;
    }
  } catch {
    // Fallback to generic file picker when dedicated command is unavailable
  }

  const fallback = await invoke<string[]>('cmd_dialog_pick_files');
  return Array.isArray(fallback) ? fallback : [];
}

/**
 * Opens the native folder picker dialog.
 */
export async function pickFolderFromDisk(): Promise<string | null> {
  const folder = await invoke<string | null>('cmd_dialog_pick_folder');
  if (typeof folder !== 'string') {
    return null;
  }
  const trimmed = folder.trim();
  return trimmed.length > 0 ? trimmed : null;
}
