import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  GitBranch,
  History,
  RotateCcw,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useEpisodicStore } from '../../stores/episodicStore';

interface EpisodicMemoryChronicleTabProps {
  projectId: string;
}

export const EpisodicMemoryChronicleTab: React.FC<EpisodicMemoryChronicleTabProps> = ({
  projectId,
}) => {
  const { events, isLoading, error, syncStatus, fetchEvents, voteRule, syncGit } =
    useEpisodicStore();

  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    fetchEvents(projectId);
  }, [projectId, fetchEvents]);

  const handleSyncGit = async () => {
    setIsSyncing(true);
    try {
      await syncGit(projectId);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#0E141C] text-[#E2E8F0]">
      {/* Top Controls Ribbon */}
      <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#141B24] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#9B77F5]/10 text-[#9B77F5]">
            <History className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-wide text-[#E2E8F0]">
                Журнал автообучения и эпизодическая хроника
              </h2>
              <span className="rounded bg-[#9B77F5]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#9B77F5]">
                Active Adaptive Memory
              </span>
            </div>
            <p className="text-xs text-[#94A3B8]">
              Фиксация триггеров, динамический расчет полезности utility_score и мост синхронизации
              правил
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleSyncGit}
            aria-label="Синхронизировать правила с Git"
            className="flex items-center gap-1.5 rounded border border-[#9B77F5]/40 bg-[#9B77F5]/10 px-3 py-1.5 text-xs font-semibold text-[#9B77F5] transition-colors hover:bg-[#9B77F5]/20 disabled:opacity-50"
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span>{isSyncing ? 'Синхронизация...' : 'Экспорт в Git (.json)'}</span>
          </button>
        </div>
      </div>

      {syncStatus && (
        <div className="border-b border-[#1E293B] bg-[#5BF0B8]/10 px-4 py-2 text-xs text-[#5BF0B8] flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{syncStatus}</span>
        </div>
      )}

      {error && (
        <div className="border-b border-[#1E293B] bg-[#EF4444]/10 px-4 py-2 text-xs text-[#EF4444] flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Chronicle Timeline Feed */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {isLoading && (events ?? []).length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            Загрузка эпизодической хроники...
          </div>
        ) : (events ?? []).length === 0 ? (
          <div className="rounded border border-[#1E293B] bg-[#141B24]/40 p-8 text-center text-[#64748B]">
            <History className="mx-auto h-8 w-8 text-[#9B77F5] opacity-40 mb-2" />
            <p className="text-xs text-[#E2E8F0]">Журнал автообучения пока пуст</p>
            <p className="text-[11px] text-[#64748B] mt-1">
              События применения правил, откатов чекпоинтов и ручных правок будут фиксироваться
              здесь автоматически.
            </p>
          </div>
        ) : (
          events.map((evt) => {
            const isApplied = evt.event_type === 'rule_applied';
            const isRollback = evt.event_type === 'rule_rollback';
            const isUpvote = evt.event_type === 'rule_upvoted';

            return (
              <div
                key={evt.id}
                className="relative rounded border border-[#1E293B] bg-[#141B24] p-3 text-xs transition-colors hover:border-[#334155]"
              >
                <div className="flex items-center justify-between border-b border-[#1E293B]/60 pb-2 mb-2">
                  <div className="flex items-center gap-2">
                    {isApplied && (
                      <span className="flex items-center gap-1 rounded bg-[#5BF0B8]/15 px-2 py-0.5 text-[10px] font-bold text-[#5BF0B8]">
                        <ArrowUpRight className="h-3 w-3" />
                        Правило применено (+1)
                      </span>
                    )}
                    {isRollback && (
                      <span className="flex items-center gap-1 rounded bg-[#EF4444]/15 px-2 py-0.5 text-[10px] font-bold text-[#EF4444]">
                        <RotateCcw className="h-3 w-3" />
                        Откат кода (-2)
                      </span>
                    )}
                    {isUpvote && (
                      <span className="flex items-center gap-1 rounded bg-[#9B77F5]/15 px-2 py-0.5 text-[10px] font-bold text-[#9B77F5]">
                        <ThumbsUp className="h-3 w-3" />
                        Одобрено разработчиком
                      </span>
                    )}
                    {!isApplied && !isRollback && !isUpvote && (
                      <span className="rounded bg-[#1E293B] px-2 py-0.5 text-[10px] text-[#94A3B8]">
                        {evt.event_type}
                      </span>
                    )}

                    {evt.rule_title && (
                      <span className="font-semibold text-[#E2E8F0]">{evt.rule_title}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                    {evt.source_ref && (
                      <span className="rounded bg-[#0E141C] px-1.5 py-0.5 font-mono text-[10px] text-[#38BDF8]">
                        {evt.source_ref}
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {new Date(evt.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-[#CBD5E1]">{evt.details}</p>

                {evt.rule_id && (
                  <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-[#1E293B]/40 pt-2">
                    <span className="text-[10px] text-[#64748B]">Оценить пользу правила:</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (evt.rule_id) voteRule(projectId, evt.rule_id, true);
                      }}
                      aria-label="Повысить полезность правила"
                      className="flex items-center gap-1 rounded bg-[#1E293B] px-2 py-0.5 text-[10px] text-[#94A3B8] transition-colors hover:text-[#5BF0B8]"
                    >
                      <ThumbsUp className="h-3 w-3" />
                      <span>Полезно</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (evt.rule_id) voteRule(projectId, evt.rule_id, false);
                      }}
                      aria-label="Понизить полезность правила"
                      className="flex items-center gap-1 rounded bg-[#1E293B] px-2 py-0.5 text-[10px] text-[#94A3B8] transition-colors hover:text-[#EF4444]"
                    >
                      <ThumbsDown className="h-3 w-3" />
                      <span>Бесполезно</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
