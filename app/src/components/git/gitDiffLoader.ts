import { invoke } from '@tauri-apps/api/core';
import type { FileReadResult, GitFileStatus } from '../../core/ipc/types';
import { useDiffViewerStore } from '../../stores/diffViewerStore';
import { useGitStore } from '../../stores/gitStore';

export interface LoadFileDiffSidesParams {
  relativePath: string;
  projectPath: string | null;
  status?: GitFileStatus;
  isStaged?: boolean;
}

export interface FileDiffSidesResult {
  fullPath: string;
  originalContent: string;
  modifiedContent: string;
  error: string | null;
}

export interface OpenGitFileDiffParams extends LoadFileDiffSidesParams {
  openFile: (path: string) => void | Promise<void>;
}

/** Resolves an absolute path for a repository-relative file path (Rule 13). */
function resolveRepoFilePath(relativePath: string, projectPath: string | null): string {
  const isAbsolute = relativePath.startsWith('/') || /^[a-zA-Z]:[/\\]/.test(relativePath);
  if (isAbsolute || !projectPath) {
    return relativePath;
  }
  const cleanProject = projectPath.replace(/[/\\]+$/, '');
  const cleanRelative = relativePath.replace(/^[/\\]+/, '');
  const sep = cleanProject.includes('\\') ? '\\' : '/';
  return `${cleanProject}${sep}${cleanRelative}`;
}

async function readWorkingFileContent(
  fullPath: string,
  status?: GitFileStatus,
): Promise<{ content: string; error: string | null }> {
  try {
    const readResult = await invoke<FileReadResult>('cmd_fs_read_file', {
      filePath: fullPath,
    });
    return { content: readResult?.content ?? '', error: null };
  } catch (err) {
    if (status === 'deleted') {
      return { content: '', error: null };
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`Failed to read working file '${fullPath}':`, msg);
    return {
      content: '',
      error: `Не удалось прочитать файл ${fullPath}: ${msg}`,
    };
  }
}

async function readGitFileContent(
  projectPath: string | null,
  relativePath: string,
  source: 'head' | 'index',
): Promise<string | null> {
  try {
    const content = await invoke<string>('cmd_git_get_file_head_content', {
      projectId: projectPath,
      filePath: relativePath,
      source,
    });
    return typeof content === 'string' ? content : null;
  } catch {
    return null;
  }
}

async function resolveDiffSides(params: {
  fullPath: string;
  relativePath: string;
  projectPath: string | null;
  status?: GitFileStatus;
  isStaged?: boolean;
}): Promise<{ originalContent: string; modifiedContent: string; error: string | null }> {
  const { fullPath, relativePath, projectPath, status, isStaged } = params;

  if (status === 'untracked') {
    const disk = await readWorkingFileContent(fullPath, status);
    return { originalContent: '', modifiedContent: disk.content, error: disk.error };
  }

  if (isStaged) {
    const head = (await readGitFileContent(projectPath, relativePath, 'head')) ?? '';
    const index = await readGitFileContent(projectPath, relativePath, 'index');
    if (index !== null || status === 'deleted') {
      return { originalContent: head, modifiedContent: index ?? '', error: null };
    }
    const disk = await readWorkingFileContent(fullPath, status);
    return { originalContent: head, modifiedContent: disk.content, error: disk.error };
  }

  const disk = await readWorkingFileContent(fullPath, status);
  if (disk.error) {
    return { originalContent: '', modifiedContent: '', error: disk.error };
  }
  const index = await readGitFileContent(projectPath, relativePath, 'index');
  const original = index ?? (await readGitFileContent(projectPath, relativePath, 'head')) ?? '';
  return { originalContent: original, modifiedContent: disk.content, error: null };
}

/** Loads original & modified content for staged (HEAD vs Index) or unstaged (Index vs Disk) files. */
export async function loadFileDiffSides({
  relativePath,
  projectPath,
  status,
  isStaged,
}: LoadFileDiffSidesParams): Promise<FileDiffSidesResult> {
  const fullPath = resolveRepoFilePath(relativePath, projectPath);
  const sides = await resolveDiffSides({
    fullPath,
    relativePath,
    projectPath,
    status,
    isStaged,
  });
  return { fullPath, ...sides };
}

/** Loads staged (HEAD vs Index) or unstaged (Index vs Disk) contents and opens Split Diff (Rule 13). */
export async function openGitFileDiff({
  relativePath,
  projectPath,
  status,
  isStaged,
  openFile,
}: OpenGitFileDiffParams): Promise<boolean> {
  void openFile(relativePath);

  const sides = await loadFileDiffSides({
    relativePath,
    projectPath,
    status,
    isStaged,
  });
  if (sides.error) {
    useGitStore.setState({ error: sides.error });
    return false;
  }

  const fileName = relativePath.split(/[/\\]/).pop() || relativePath;

  await useDiffViewerStore.getState().openDiff(
    [
      {
        filePath: sides.fullPath,
        originalContent: sides.originalContent,
        modifiedContent: sides.modifiedContent,
      },
    ],
    {
      triggerSource: 'git_staging',
      promptSummary: `Изменения в ${fileName}`,
    },
  );
  return true;
}
