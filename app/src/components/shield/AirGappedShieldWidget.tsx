import { listen } from '@tauri-apps/api/event';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';

interface BlockedEventPayload {
  targetUrl: string;
  sourceComponent: string;
  blockReason?: string;
}

export const AirGappedShieldWidget: React.FC = () => {
  const [isAlert, setIsAlert] = useState(false);
  const [blockedCount, setBlockedCount] = useState(0);

  useEffect(() => {
    let isMounted = true;
    let unlistenFn: (() => void) | null = null;
    let alertTimer: ReturnType<typeof setTimeout> | null = null;

    const setup = async () => {
      try {
        const unlisten = await listen<BlockedEventPayload>('shield-blocked-event', () => {
          if (!isMounted) return;
          setIsAlert(true);
          setBlockedCount((c) => c + 1);
          if (alertTimer !== null) clearTimeout(alertTimer);
          alertTimer = setTimeout(() => {
            if (isMounted) setIsAlert(false);
          }, 3000);
        });
        if (!isMounted) {
          unlisten();
          return;
        }
        unlistenFn = unlisten;
      } catch {
        // Fallback in test/web environments
      }
    };

    void setup();

    return () => {
      isMounted = false;
      if (alertTimer !== null) clearTimeout(alertTimer);
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

  return (
    <div
      data-testid="air-gapped-shield-widget"
      title={
        isAlert
          ? 'Внимание! Обнаружена и заблокирована попытка внешнего соединения'
          : 'Сетевая изоляция активна. Разрешен только loopback 127.0.0.1'
      }
      className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs select-none transition-all cursor-help hover:border-[var(--primary)]/50"
    >
      {isAlert ? (
        <ShieldAlert
          data-testid="shield-alert-icon"
          className="h-3.5 w-3.5 text-amber-400 animate-pulse"
        />
      ) : (
        <ShieldCheck
          data-testid="shield-check-icon"
          className="h-3.5 w-3.5 text-[var(--primary)]"
        />
      )}

      <span
        className={
          isAlert
            ? 'text-[11px] font-medium text-amber-300'
            : 'text-[11px] font-medium text-[var(--foreground)]'
        }
      >
        Air-Gapped Shield: {isAlert ? 'Утечка блокирована' : '100% Local'}
      </span>

      {blockedCount > 0 && (
        <span
          data-testid="shield-blocked-badge"
          className="rounded-full bg-amber-500/20 px-1.5 py-0.2 font-mono text-[10px] font-bold text-amber-300 border border-amber-500/30"
        >
          {blockedCount}
        </span>
      )}
    </div>
  );
};
