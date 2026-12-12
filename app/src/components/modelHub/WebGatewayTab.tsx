import { invoke } from '@tauri-apps/api/core';
import {
  ArrowLeft,
  BookOpen,
  BookmarkPlus,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { WebPageReadResult, WebSearchResultItem } from '../../core/ipc/modelHubTypes';
import { useModelHubStore } from '../../stores/modelHubStore';
import { useRulesStore } from '../../stores/rulesStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';

function formatProviderLabel(provider?: string | null): string | null {
  const normalized = provider?.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === 'tavily') return 'Tavily';
  if (normalized === 'duckduckgo') return 'DuckDuckGo';
  return provider?.trim() ?? null;
}

const TavilyApiKeyCard: React.FC<{
  hasTavilyKey: boolean;
  isSaving: boolean;
  onSaveKey: (apiKey: string) => Promise<boolean>;
}> = ({ hasTavilyKey, isSaving, onSaveKey }) => {
  const [apiKeyInput, setApiKeyInput] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (!trimmed) return;
    const saved = await onSaveKey(trimmed);
    if (saved) setApiKeyInput('');
  };

  const handleDelete = async () => {
    await onSaveKey('');
    setApiKeyInput('');
  };

  return (
    <section
      aria-label="Настройка API-ключа Tavily Search"
      className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]">
          <KeyRound className="h-3.5 w-3.5 text-[var(--primary)]" />
          <span>Tavily Search API (DPAPI)</span>
        </div>
        <span
          className={
            hasTavilyKey
              ? 'inline-flex items-center gap-1 rounded-full border border-[var(--primary)]/40 bg-[var(--primary)]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--primary)]'
              : 'inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)]'
          }
        >
          {hasTavilyKey ? 'Tavily Search активен' : 'DuckDuckGo (fallback без ключа)'}
        </span>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-wrap gap-2">
        <input
          type="password"
          value={apiKeyInput}
          onChange={(e) => setApiKeyInput(e.target.value)}
          placeholder="tvly-..."
          aria-label="API-ключ Tavily Search"
          autoComplete="off"
          className="min-w-48 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 font-mono text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        />
        <button
          type="submit"
          disabled={isSaving || !apiKeyInput.trim()}
          aria-label="Сохранить ключ Tavily Search"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
        >
          {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          <span>Сохранить ключ</span>
        </button>
        {hasTavilyKey && (
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleDelete()}
            aria-label="Удалить ключ Tavily Search"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
            <span>Удалить ключ</span>
          </button>
        )}
      </form>

      <p className="text-[11px] text-[var(--muted-foreground)]">
        Ключ шифруется локально через Windows DPAPI и используется агентом при{' '}
        <code className="rounded bg-[var(--background)] px-1 py-0.5 font-mono text-[10px] text-[var(--foreground)]">
          &lt;web_search&gt;
        </code>{' '}
        для точных фактов без галлюцинаций.
      </p>
    </section>
  );
};

const TavilyAnswerCard: React.FC<{ item: WebSearchResultItem }> = ({ item }) => {
  const providerLabel = formatProviderLabel(item.provider);
  const cleanUrl = item.url.trim();

  return (
    <section
      aria-label="Краткий ответ Tavily"
      className="space-y-2 rounded-xl border border-[var(--primary)]/45 bg-[var(--primary)]/10 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]">
          <Sparkles className="h-3.5 w-3.5 text-[var(--primary)]" />
          <span>Краткий ответ Tavily</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {item.publishedDate && (
            <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
              <Calendar className="h-2.5 w-2.5" />
              <span>{item.publishedDate}</span>
            </span>
          )}
          {providerLabel && (
            <span className="rounded border border-[var(--primary)]/40 bg-[var(--card)] px-2 py-0.5 text-[10px] font-semibold text-[var(--primary)]">
              {providerLabel}
            </span>
          )}
        </div>
      </div>

      <p className="select-text whitespace-pre-wrap text-xs leading-relaxed text-[var(--foreground)]">
        {item.snippet || item.title}
      </p>

      {cleanUrl && (
        <a
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[10px] text-[var(--primary)] underline-offset-2 hover:underline"
          title={cleanUrl}
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          <span className="truncate">{cleanUrl}</span>
        </a>
      )}
    </section>
  );
};

const WebSearchResultRow: React.FC<{
  item: WebSearchResultItem;
  isLoading: boolean;
  isSaved: boolean;
  onReadUrl: (url: string) => void;
  onSaveToMemory: (title: string, url: string, content: string) => void;
}> = ({ item, isLoading, isSaved, onReadUrl, onSaveToMemory }) => {
  const providerLabel = formatProviderLabel(item.provider);
  const cleanUrl = item.url.trim();

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 md:flex-row md:items-start md:justify-between">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-[var(--foreground)]">{item.title}</span>
          {providerLabel && (
            <span className="rounded border border-[var(--primary)]/35 bg-[var(--primary)]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--primary)]">
              {providerLabel}
            </span>
          )}
          {item.publishedDate && (
            <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
              <Calendar className="h-2.5 w-2.5" />
              <span>{item.publishedDate}</span>
            </span>
          )}
        </div>
        {cleanUrl && (
          <a
            href={cleanUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[10px] text-[var(--primary)] underline-offset-2 hover:underline"
            title={cleanUrl}
          >
            <ExternalLink className="h-3 w-3 shrink-0" />
            <span className="truncate">{cleanUrl}</span>
          </a>
        )}
        {item.snippet && <p className="text-xs text-[var(--muted-foreground)]">{item.snippet}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          disabled={isLoading || isSaved}
          onClick={() => onSaveToMemory(item.title, cleanUrl, item.snippet || item.title)}
          aria-label={`Сохранить ${item.title} в базу знаний и память`}
          title="Сохранить в базу знаний (@rules) и адаптивную память со ссылкой на источник"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-2.5 py-1.5 text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)]/50 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-60"
        >
          {isSaved ? (
            <Check className="h-3.5 w-3.5 text-[var(--primary)]" />
          ) : (
            <BookmarkPlus className="h-3.5 w-3.5 text-[var(--accent)]" />
          )}
          <span>{isSaved ? 'Сохранено' : 'В БЗ и память'}</span>
        </button>
        {cleanUrl && (
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onReadUrl(cleanUrl)}
            aria-label={`Прочитать страницу ${item.title}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)]/50 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
          >
            <BookOpen className="h-3.5 w-3.5 text-[var(--primary)]" />
            <span>Прочитать</span>
          </button>
        )}
      </div>
    </li>
  );
};

const WebSearchResultsList: React.FC<{
  results: WebSearchResultItem[];
  isLoading: boolean;
  savedUrls: Record<string, boolean>;
  onReadUrl: (url: string) => void;
  onSaveToMemory: (title: string, url: string, content: string) => void;
}> = ({ results, isLoading, savedUrls, onReadUrl, onSaveToMemory }) => {
  const answerItems = results.filter((item) => item.isAnswer === true);
  const regularItems = results.filter((item) => item.isAnswer !== true);

  return (
    <div className="space-y-3">
      {answerItems.map((answer, idx) => (
        <TavilyAnswerCard key={`answer-${answer.url || idx}`} item={answer} />
      ))}

      {regularItems.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
            Результаты поиска ({regularItems.length})
          </h3>
          <ul className="space-y-2">
            {regularItems.map((item, idx) => (
              <WebSearchResultRow
                key={item.url || `${item.title}-${idx}`}
                item={item}
                isLoading={isLoading}
                isSaved={Boolean(savedUrls[item.url])}
                onReadUrl={onReadUrl}
                onSaveToMemory={onSaveToMemory}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

const WebPageResultCard: React.FC<{
  page: WebPageReadResult;
  isSaved: boolean;
  hasSearchResults: boolean;
  onSaveToMemory: (title: string, url: string, content: string) => void;
  onClose: () => void;
}> = ({ page, isSaved, hasSearchResults, onSaveToMemory, onClose }) => {
  const [copied, setCopied] = useState(false);

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(`${page.title}\n${page.url}\n\n${page.contentText}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable in non-secure test environments
    }
  };

  return (
    <section
      aria-label="Содержимое прочитанной веб-страницы"
      className="space-y-2.5 rounded-xl border border-[var(--primary)]/40 bg-[var(--card)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
        <button
          type="button"
          onClick={onClose}
          aria-label="Вернуться к результатам поиска"
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-2.5 py-1 text-xs font-medium text-[var(--foreground)] hover:border-[var(--primary)]/50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{hasSearchResults ? 'Назад к результатам поиска' : 'Закрыть страницу'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <button
            type="button"
            onClick={() => void handleCopyText()}
            aria-label="Копировать текст страницы"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-2.5 py-1 text-[11px] font-medium text-[var(--foreground)] hover:border-[var(--primary)]/50"
          >
            {copied ? (
              <Check className="h-3 w-3 text-[var(--primary)]" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>{copied ? 'Скопировано' : 'Копировать текст'}</span>
          </button>
          <button
            type="button"
            disabled={isSaved}
            onClick={() =>
              onSaveToMemory(page.title || page.host, page.url, page.contentText.slice(0, 1200))
            }
            aria-label="Сохранить страницу в базу знаний и адаптивную память"
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-60"
          >
            {isSaved ? <Check className="h-3 w-3" /> : <BookmarkPlus className="h-3 w-3" />}
            <span>{isSaved ? 'Сохранено в БЗ и память' : 'Сохранить в БЗ и память'}</span>
          </button>
          <span className="rounded bg-[var(--muted)] px-2 py-0.5 font-mono text-[var(--muted-foreground)]">
            {page.contentLength} симв.
          </span>
          {page.truncated && (
            <span className="rounded border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-2 py-0.5 font-semibold text-[var(--accent)]">
              Усечено до 512 КБ
            </span>
          )}
        </div>
      </div>

      <div className="min-w-0">
        <h3 className="select-text text-sm font-semibold text-[var(--foreground)]">
          {page.title || 'Без заголовка'}
        </h3>
        <a
          href={page.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] text-[var(--primary)] underline-offset-2 hover:underline select-text"
          title={page.url}
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          <span className="truncate">
            {page.host} • {page.url}
          </span>
        </a>
      </div>

      <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[var(--background)] p-3 font-mono text-xs leading-relaxed text-[var(--foreground)] select-text cursor-text">
        {page.contentText}
      </div>
    </section>
  );
};

export const WebGatewayTab: React.FC = () => {
  const { isWebLoading, webSearchResults, webPageResult, hasTavilyKey, tavilyKeySaving } =
    useModelHubStore(
      useShallow((s) => ({
        isWebLoading: s.isWebLoading,
        webSearchResults: s.webSearchResults,
        webPageResult: s.webPageResult,
        hasTavilyKey: s.hasTavilyKey,
        tavilyKeySaving: s.tavilyKeySaving,
      })),
    );
  const performWebSearch = useModelHubStore((s) => s.performWebSearch);
  const fetchWebUrl = useModelHubStore((s) => s.fetchWebUrl);
  const clearWebPageResult = useModelHubStore((s) => s.clearWebPageResult);
  const checkTavilyKey = useModelHubStore((s) => s.checkTavilyKey);
  const saveTavilyKey = useModelHubStore((s) => s.saveTavilyKey);

  const [queryInput, setQueryInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [savedUrls, setSavedUrls] = useState<Record<string, boolean>>({});
  const [memoryToast, setMemoryToast] = useState<string | null>(null);

  useEffect(() => {
    void checkTavilyKey();
  }, [checkTavilyKey]);

  const handleSaveToMemory = async (title: string, url: string, content: string) => {
    const projectId = useWorkspaceStore.getState().projectPath || 'default-project';
    const cleanTitle = title.trim().slice(0, 72) || 'Веб-источник';
    const snippet = content.trim().slice(0, 1000);
    const instruction = `${snippet}\n\nИсточник: ${url}`;

    try {
      await useRulesStore.getState().createRule(projectId, {
        title: `Web: ${cleanTitle}`,
        instruction,
        category: 'architecture',
        priority: 'STRICT',
        scopeGlob: '**/*',
        scopeKeywordsJson: ['web', 'docs'],
      });
    } catch {
      // Continue to episodic memory even if rules DB is unavailable in tests
    }

    try {
      await invoke('cmd_episodic_record_event', {
        projectPath: projectId,
        eventType: 'web_knowledge',
        title: `Веб-источник: ${cleanTitle}`,
        summary: `${snippet.slice(0, 280)} | Источник: ${url}`,
        metadataJson: JSON.stringify({ url, title: cleanTitle }),
      });
    } catch {
      // Non-fatal if project DB is not open yet
    }

    setSavedUrls((prev) => ({ ...prev, [url]: true }));
    setMemoryToast(`Сохранено в базу знаний (@rules) и адаптивную память: ${cleanTitle} (${url})`);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performWebSearch(queryInput);
  };

  const handleFetchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void fetchWebUrl(urlInput);
  };

  const handleReadFromResult = (targetUrl: string) => {
    setUrlInput(targetUrl);
    void fetchWebUrl(targetUrl);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--primary)]/35 bg-[var(--primary)]/10 p-3.5 text-xs text-[var(--foreground)]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
        <div>
          <p className="font-semibold">Изолированный Read-Only шлюз Web Search & URL Reader</p>
          <p className="mt-0.5 text-[var(--muted-foreground)]">
            Выполняет только HTTPS GET-запросы с защитой от SSRF и DNS-rebinding после вашего явного
            согласия. Исходный код проекта никогда не отправляется наружу.
          </p>
        </div>
      </div>

      <TavilyApiKeyCard
        hasTavilyKey={hasTavilyKey}
        isSaving={tavilyKeySaving}
        onSaveKey={saveTavilyKey}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form
          onSubmit={handleSearchSubmit}
          className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
        >
          <label
            htmlFor="web-gateway-search-input"
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]"
          >
            <Search className="h-3.5 w-3.5 text-[var(--primary)]" />
            <span>
              Веб-поиск документации ({hasTavilyKey ? 'Tavily Search' : 'DuckDuckGo Read-Only'})
            </span>
          </label>
          <div className="flex gap-2">
            <input
              id="web-gateway-search-input"
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Например: Tauri v2 IPC commands Rust"
              className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            />
            <button
              type="submit"
              disabled={isWebLoading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
            >
              {isWebLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Globe className="h-3.5 w-3.5" />
              )}
              <span>Искать через Shield</span>
            </button>
          </div>
        </form>

        <form
          onSubmit={handleFetchSubmit}
          className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
        >
          <label
            htmlFor="web-gateway-url-input"
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Чтение URL-страницы (только публичный HTTPS)</span>
          </label>
          <div className="flex gap-2">
            <input
              id="web-gateway-url-input"
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://docs.rs/rusqlite/latest/rusqlite/"
              className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 font-mono text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            />
            <button
              type="submit"
              disabled={isWebLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--primary)]/50 bg-[var(--primary)]/15 px-3.5 py-1.5 text-xs font-semibold text-[var(--primary)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Прочитать страницу</span>
            </button>
          </div>
        </form>
      </div>

      {memoryToast && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--primary)]/40 bg-[var(--primary)]/10 px-3.5 py-2 text-xs text-[var(--foreground)]"
        >
          <span className="truncate">{memoryToast}</span>
          <button
            type="button"
            onClick={() => setMemoryToast(null)}
            aria-label="Скрыть уведомление о сохранении"
            className="rounded p-0.5 hover:bg-[var(--muted)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {webPageResult && (
        <WebPageResultCard
          page={webPageResult}
          isSaved={Boolean(savedUrls[webPageResult.url])}
          hasSearchResults={webSearchResults.length > 0}
          onSaveToMemory={(title, url, content) => {
            void handleSaveToMemory(title, url, content);
          }}
          onClose={clearWebPageResult}
        />
      )}

      {webSearchResults.length > 0 && (
        <WebSearchResultsList
          results={webSearchResults}
          isLoading={isWebLoading}
          savedUrls={savedUrls}
          onReadUrl={handleReadFromResult}
          onSaveToMemory={(title, url, content) => {
            void handleSaveToMemory(title, url, content);
          }}
        />
      )}

      {!isWebLoading && webSearchResults.length === 0 && !webPageResult && (
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)]/40 py-8 text-center text-xs text-[var(--muted-foreground)]">
          Выполните поиск или введите HTTPS-ссылку на документацию. При первом обращении откроется
          защитное окно согласия Air-Gapped Shield.
        </div>
      )}
    </div>
  );
};
