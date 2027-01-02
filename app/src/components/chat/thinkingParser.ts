export interface ExtractedThinkingResult {
  mainContent: string;
  thinkingContent: string | null;
  isThinkingStreaming: boolean;
}

const ATTR_SAFE = `(?:"[^"]*"|'[^']*'|[^>"'])*`;

const SIMPLE_TOOL_NAMES =
  'create_dir|delete_file|delete_dir|remove_file|remove_dir|move_file|rename_file|read_file|read_file_lines|grep_search|list_dir|ssh_exec|web_search|web_fetch|run_command';

const SIMPLE_TOOL_OPEN_RE = new RegExp(
  `<(?:${SIMPLE_TOOL_NAMES})(?:\\s+${ATTR_SAFE})?\\/?>`,
  'gi',
);
const SIMPLE_TOOL_CLOSE_RE = new RegExp(`<\\/(?:${SIMPLE_TOOL_NAMES})\\s*>`, 'gi');

interface ThinkScanState {
  thoughts: string[];
  visibleChunks: string[];
  depth: number;
  thinkStart: number;
  cursor: number;
}

function processThinkTag(raw: string, match: RegExpExecArray, state: ThinkScanState): void {
  const isClose = match[0].startsWith('</');
  if (!isClose) {
    if (state.depth === 0) {
      state.visibleChunks.push(raw.slice(state.cursor, match.index));
      state.thinkStart = match.index + match[0].length;
    }
    state.depth += 1;
    return;
  }

  if (state.depth > 0) {
    state.depth -= 1;
    if (state.depth === 0) {
      const inner = raw.slice(state.thinkStart, match.index).replace(/<\/?think>/gi, '').trim();
      if (inner) state.thoughts.push(inner);
      state.cursor = match.index + match[0].length;
    }
    return;
  }

  const orphan = [...state.visibleChunks, raw.slice(state.cursor, match.index)].join('').trim();
  state.visibleChunks.length = 0;
  if (orphan) state.thoughts.push(orphan);
  state.cursor = match.index + match[0].length;
}

/**
 * Extracts all `<think>...</think>` blocks (supporting multi-step ReAct, nested quoted
 * `<think>...</think>`, orphan `</think>` prefixes, and unclosed streaming `<think>`)
 * while preserving all visible text between steps.
 */
export function extractThinkingAndMainContent(
  raw: string,
  isStreaming: boolean,
): ExtractedThinkingResult {
  const tagRe = /<\/?think>/gi;
  const state: ThinkScanState = {
    thoughts: [],
    visibleChunks: [],
    depth: 0,
    thinkStart: -1,
    cursor: 0,
  };

  for (let match = tagRe.exec(raw); match !== null; match = tagRe.exec(raw)) {
    processThinkTag(raw, match, state);
  }

  const hasUnclosedThink = state.depth > 0;
  if (hasUnclosedThink) {
    const tail = raw.slice(state.thinkStart).replace(/<\/?think>/gi, '').trim();
    if (tail) state.thoughts.push(tail);
  } else {
    state.visibleChunks.push(raw.slice(state.cursor));
  }

  const thinkingContent = state.thoughts.length > 0 ? state.thoughts.join('\n\n---\n\n') : null;
  const mainContent = state.visibleChunks
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    mainContent,
    thinkingContent,
    isThinkingStreaming: hasUnclosedThink && isStreaming,
  };
}

function stripFileAndSkillToolTags(raw: string, hasBackendSummary: boolean): string {
  const formatPlaceholder = (rawPath: string): string => {
    if (hasBackendSummary) return '';
    const fileName = rawPath.split(/[/\\]/).pop() || rawPath;
    return `\n\n📝 *Запись файла \`${fileName}\` в проект...*\n`;
  };

  let out = raw;
  out = out.replace(
    new RegExp(
      `<write_file\\s+${ATTR_SAFE}(?:path|file_path|filename)=["']([^"']+)["']${ATTR_SAFE}>[\\s\\S]*?<\\/write_file>`,
      'gi',
    ),
    (_m, p: string) => formatPlaceholder(p),
  );
  out = out.replace(
    new RegExp(
      `<write_file\\s+${ATTR_SAFE}(?:path|file_path|filename)=["']([^"']+)["'][\\s\\S]*?\\/>`,
      'gi',
    ),
    (_m, p: string) => formatPlaceholder(p),
  );
  out = out.replace(
    new RegExp(
      `<write_file\\s+${ATTR_SAFE}(?:path|file_path|filename)=["']([^"']+)["'][\\s\\S]*?(?=\\n---\\n\\*\\*Выполненные действия в проекте|$)`,
      'gi',
    ),
    (_m, p: string) => formatPlaceholder(p),
  );
  out = out.replace(
    new RegExp(
      `<edit_file\\s+${ATTR_SAFE}(?:path|file_path|filename)=["']([^"']+)["']${ATTR_SAFE}>[\\s\\S]*?(?:<\\/edit_file>|(?=\\n---\\n\\*\\*Выполненные действия в проекте)|$)`,
      'gi',
    ),
    (_m, p: string) => formatPlaceholder(p),
  );
  out = out.replace(
    new RegExp(
      `<create_skill\\s+${ATTR_SAFE}name=["']([^"']+)["']${ATTR_SAFE}>[\\s\\S]*?(?:<\\/create_skill>|(?=\\n---\\n\\*\\*Выполненные действия в проекте)|$)`,
      'gi',
    ),
    (_m, n: string) => (hasBackendSummary ? '' : `\n\n✨ *Создаю скилл \`/${n}\`...*\n`),
  );
  return out;
}

function stripMemoryAndSimpleToolTags(raw: string): string {
  let out = raw;
  out = out.replace(new RegExp(`<remember\\s+${ATTR_SAFE}\\/>`, 'gi'), '');
  out = out.replace(
    /<remember\s+(?:"[^"]*"|'[^']*'|[^>"'/]|\/+[^>"'/])*>[\s\S]*?<\/remember>/gi,
    '',
  );
  out = out.replace(new RegExp(`<remember\\s+${ATTR_SAFE}>`, 'gi'), '');
  out = out.replace(/<\/remember\s*>/gi, '');
  out = out.replace(SIMPLE_TOOL_OPEN_RE, '');
  out = out.replace(SIMPLE_TOOL_CLOSE_RE, '');
  return out;
}

/**
 * Strips raw internal LLM tool-call XML tags (`<write_file>`, `<edit_file>`, `<create_skill>`,
 * `<remember>`, `<web_search>`, `<run_command>`, `<delete_file>`, `<list_dir>`, `<read_file>`,
 * including closing tags and `>` inside quoted attribute values) so users never see raw XML.
 */
export function sanitizeToolTagsForDisplay(raw: string): string {
  const hasBackendSummary = raw.includes('Выполненные действия в проекте');
  const afterFileTags = stripFileAndSkillToolTags(raw, hasBackendSummary);
  const afterAllTags = stripMemoryAndSimpleToolTags(afterFileTags);
  return afterAllTags.replace(/\n{3,}/g, '\n\n').trim();
}
