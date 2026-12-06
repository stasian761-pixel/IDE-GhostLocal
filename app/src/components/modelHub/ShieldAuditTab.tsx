import { CheckCircle2, KeyRound, RefreshCw, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useModelHubStore } from '../../stores/modelHubStore';
import { getGatewayProfileLabel } from './modelHubFormatters';

export const ShieldAuditTab: React.FC = () => {
  const { hasHfToken, auditLog } = useModelHubStore(
    useShallow((s) => ({
      hasHfToken: s.hasHfToken,
      auditLog: s.auditLog,
    })),
  );
  const saveHfToken = useModelHubStore((s) => s.saveHfToken);
  const loadAuditLog = useModelHubStore((s) => s.loadAuditLog);
  const clearAuditLog = useModelHubStore((s) => s.clearAuditLog);

  const [tokenInput, setTokenInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSaveToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) {
      return;
    }
    setIsSaving(true);
    const saved = await saveHfToken(tokenInput);
    setIsSaving(false);
    if (saved) {
      setTokenInput('');
    }
  };

  return (
    <div className="space-y-5">
      {/* HF_TOKEN DPAPI Form */}
      <section className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--primary)]" />
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
              Токен Hugging Face (HF_TOKEN)
            </h3>
          </div>
          {hasHfToken ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--primary)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Токен защищён Windows DPAPI
            </span>
          ) : (
            <span className="rounded-full border border-[var(--border)] bg-[var(--muted)] px-2.5 py-0.5 text-[11px] text-[var(--muted-foreground)]">
              Токен не задан (опционально для закрытых репозиториев)
            </span>
          )}
        </div>

        <p className="text-xs text-[var(--muted-foreground)]">
          Секрет шифруется системным ключом текущего пользователя Windows (DPAPI) и никогда не
          возвращается во фронтенд в открытом виде.
        </p>

        <form onSubmit={(e) => void handleSaveToken(e)} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="hf_xxxxxxxxxxxxxxxxxxxxxxxx"
            autoComplete="off"
            aria-label="Токен доступа Hugging Face"
            className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 font-mono text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-lg bg-[var(--primary)] px-4 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
          >
            {isSaving ? 'Шифрование...' : 'Сохранить токен (DPAPI)'}
          </button>
        </form>
      </section>

      {/* Network Audit Log Table */}
      <section className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
              Журнал аудита Air-Gapped Shield
            </h3>
            <p className="text-xs text-[var(--muted-foreground)]">
              Все разрешённые и заблокированные попытки выхода за пределы 127.0.0.1
            </p>
          </div>
          <div className="flex items-center gap-2">
            {auditLog.length > 0 && (
              <button
                type="button"
                onClick={() => void clearAuditLog()}
                aria-label="Очистить журнал аудита Shield"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-1.5 text-xs font-medium text-[var(--destructive)] hover:bg-[var(--destructive)]/20 focus-visible:ring-2 focus-visible:ring-[var(--destructive)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Очистить журнал</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadAuditLog()}
              aria-label="Обновить журнал аудита Shield"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Обновить</span>
            </button>
          </div>
        </div>

        {auditLog.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--muted-foreground)]">
            Журнал аудита пуст. Внешних сетевых обращений не зафиксировано (100% Air-Gapped).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[11px] text-[var(--muted-foreground)]">
                  <th className="py-2 pr-3 font-medium">Профиль шлюза</th>
                  <th className="py-2 pr-3 font-medium">Хост</th>
                  <th className="py-2 pr-3 font-medium">Статус</th>
                  <th className="py-2 pr-3 font-medium">Причина / Действие</th>
                  <th className="py-2 font-medium">Время</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]/60">
                {auditLog.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[var(--muted)]/30">
                    <td className="py-2 pr-3 font-medium text-[var(--foreground)]">
                      {getGatewayProfileLabel(entry.profile)}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--foreground)]">
                      {entry.domain}
                    </td>
                    <td className="py-2 pr-3">
                      {entry.allowed ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--primary)]">
                          <CheckCircle2 className="h-3 w-3" />
                          Разрешено
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--destructive)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--destructive)]">
                          <ShieldOff className="h-3 w-3" />
                          Заблокировано
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--muted-foreground)]">
                      {entry.reason ? `${entry.action} (${entry.reason})` : entry.action}
                    </td>
                    <td className="py-2 font-mono text-[10px] text-[var(--muted-foreground)]">
                      {entry.createdAt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
