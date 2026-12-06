import { Check, Lock, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NetworkConsentRequest } from '../../core/ipc/modelHubTypes';
import { useModelHubStore } from '../../stores/modelHubStore';
import { formatFileSize, getGatewayProfileLabel } from './modelHubFormatters';

const ConsentDetailsList: React.FC<{ request: NetworkConsentRequest }> = ({ request }) => (
  <dl className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 p-3 text-xs">
    <div className="flex items-start justify-between gap-3">
      <dt className="text-[var(--muted-foreground)] shrink-0">Профиль шлюза:</dt>
      <dd className="font-semibold text-[var(--primary)] text-right">
        {getGatewayProfileLabel(request.gatewayProfile)}
      </dd>
    </div>
    <div className="flex items-start justify-between gap-3">
      <dt className="text-[var(--muted-foreground)] shrink-0">Целевой хост:</dt>
      <dd className="font-mono text-[var(--foreground)] text-right break-all">
        {request.targetHost}
      </dd>
    </div>
    <div className="flex items-start justify-between gap-3">
      <dt className="text-[var(--muted-foreground)] shrink-0">Целевой URL:</dt>
      <dd className="font-mono text-[11px] text-[var(--muted-foreground)] text-right break-all">
        {request.targetUrl}
      </dd>
    </div>
    <div className="flex items-start justify-between gap-3">
      <dt className="text-[var(--muted-foreground)] shrink-0">Назначение:</dt>
      <dd className="text-[var(--foreground)] text-right">{request.purpose}</dd>
    </div>
    {request.fileName && (
      <div className="flex items-start justify-between gap-3">
        <dt className="text-[var(--muted-foreground)] shrink-0">Файл:</dt>
        <dd className="font-mono text-[var(--foreground)] text-right break-all">
          {request.fileName}
        </dd>
      </div>
    )}
    {request.fileSizeBytes > 0 && (
      <div className="flex items-start justify-between gap-3">
        <dt className="text-[var(--muted-foreground)] shrink-0">Размер:</dt>
        <dd className="font-mono text-[var(--foreground)] text-right">
          {formatFileSize(request.fileSizeBytes)}
        </dd>
      </div>
    )}
    {request.sha256Checksum && (
      <div className="flex items-start justify-between gap-3">
        <dt className="text-[var(--muted-foreground)] shrink-0">SHA-256:</dt>
        <dd className="font-mono text-[10px] text-[var(--muted-foreground)] text-right break-all">
          {request.sha256Checksum}
        </dd>
      </div>
    )}
  </dl>
);

const ConsentModalContent: React.FC<{ request: NetworkConsentRequest }> = ({ request }) => {
  const isSubmitting = useModelHubStore((s) => s.isSubmittingConsent);
  const submitConsent = useModelHubStore((s) => s.submitConsent);
  const [rememberForSession, setRememberForSession] = useState(false);
  const rejectBtnRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const handleReject = useCallback(() => {
    if (!isSubmitting) {
      void submitConsent(false, false);
    }
  }, [isSubmitting, submitConsent]);

  const handleApprove = useCallback(() => {
    if (!isSubmitting) {
      void submitConsent(true, rememberForSession);
    }
  }, [isSubmitting, rememberForSession, submitConsent]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        handleReject();
        return;
      }
      if (
        e.key === 'Enter' &&
        document.activeElement !== rejectBtnRef.current &&
        document.activeElement !== closeBtnRef.current
      ) {
        e.preventDefault();
        e.stopPropagation();
        handleApprove();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [handleApprove, handleReject]);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="airgapped-consent-title"
      aria-describedby="airgapped-consent-desc"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary)]/15 text-[var(--primary)]">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="airgapped-consent-title"
                className="text-sm font-semibold text-[var(--foreground)]"
              >
                Запрос сетевого шлюза Air-Gapped Shield
              </h2>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Требуется ваше явное подтверждение для выхода за пределы 127.0.0.1
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleReject}
            disabled={isSubmitting}
            aria-label="Отклонить и закрыть окно согласия"
            className="rounded-md p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div id="airgapped-consent-desc" className="space-y-4 px-5 py-4">
          <ConsentDetailsList request={request} />

          <div className="flex items-start gap-2.5 rounded-lg border border-[var(--primary)]/35 bg-[var(--primary)]/10 p-3 text-xs text-[var(--foreground)]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
            <p>
              <strong className="font-semibold">Гарантия приватности:</strong> Ваш исходный код,
              промпты и ключи не покидают компьютер. Соединение выполняется строго в рамках
              выбранного профиля шлюза.
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[var(--foreground)] select-none">
            <input
              type="checkbox"
              checked={rememberForSession}
              onChange={(e) => setRememberForSession(e.target.checked)}
              disabled={isSubmitting}
              className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            />
            <span>Запомнить на текущую сессию для хоста {request.targetHost}</span>
          </label>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--muted)]/20 px-5 py-3.5">
          <span className="flex items-center gap-1.5 text-[11px] text-[var(--muted-foreground)]">
            <Lock className="h-3.5 w-3.5 text-[var(--primary)]" />
            Esc — Отклонить • Enter — Разрешить
          </span>
          <div className="flex items-center gap-2">
            <button
              ref={rejectBtnRef}
              type="button"
              onClick={handleReject}
              disabled={isSubmitting}
              aria-label="Отклонить сетевой запрос"
              className="rounded-lg border border-[var(--border)] bg-[var(--muted)] px-3.5 py-1.5 text-xs font-medium text-[var(--foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
            >
              Отклонить
            </button>
            <button
              type="button"
              onClick={handleApprove}
              disabled={isSubmitting}
              aria-label="Разрешить сетевой запрос"
              className="flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{isSubmitting ? 'Отправка...' : 'Разрешить'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const AirGappedConsentModal: React.FC = () => {
  const consentRequest = useModelHubStore((s) => s.consentRequest);
  if (!consentRequest) {
    return null;
  }
  return <ConsentModalContent key={consentRequest.requestId} request={consentRequest} />;
};
