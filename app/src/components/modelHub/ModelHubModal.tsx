import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  Download,
  Globe,
  HardDrive,
  Shield,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ModelHubTab } from '../../core/ipc/modelHubTypes';
import { selectBadgeDownloadCount, useDownloadStore } from '../../stores/downloadStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { DownloadsTab } from './DownloadsTab';
import { LocalModelsTab } from './LocalModelsTab';
import { ModelCatalogTab } from './ModelCatalogTab';
import { ShieldAuditTab } from './ShieldAuditTab';
import { WebGatewayTab } from './WebGatewayTab';

const HUB_TABS: {
  id: ModelHubTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'catalog', label: 'Каталог моделей (RX 580 / Xeon)', icon: CloudDownload },
  { id: 'local', label: 'Локальные модели', icon: HardDrive },
  { id: 'downloads', label: 'Загрузки', icon: Download },
  { id: 'webGateway', label: 'Web-поиск и URL Reader (Shield)', icon: Globe },
  { id: 'audit', label: 'Журнал Shield & HF Token', icon: Shield },
];

const ModelHubBanners: React.FC<{
  error: string | null;
  statusMessage: string | null;
  onClearError: () => void;
}> = ({ error, statusMessage, onClearError }) => (
  <>
    {error && (
      <div
        role="alert"
        className="flex items-center justify-between gap-2 border-b border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-5 py-2.5 text-xs text-[var(--destructive)]"
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={onClearError}
          aria-label="Скрыть сообщение об ошибке"
          className="rounded p-1 hover:bg-[var(--destructive)]/20 focus-visible:ring-2 focus-visible:ring-[var(--destructive)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    )}
    {statusMessage && !error && (
      <div
        role="status"
        className="flex items-center gap-2 border-b border-[var(--primary)]/30 bg-[var(--primary)]/10 px-5 py-2 text-xs text-[var(--foreground)]"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary)]" />
        <span>{statusMessage}</span>
      </div>
    )}
  </>
);

const ModelHubContent: React.FC = () => {
  const { activeTab, error, statusMessage } = useModelHubStore(
    useShallow((s) => ({
      activeTab: s.activeTab,
      error: s.error,
      statusMessage: s.statusMessage,
    })),
  );
  const closeModelHub = useModelHubStore((s) => s.closeModelHub);
  const setActiveTab = useModelHubStore((s) => s.setActiveTab);
  const clearError = useModelHubStore((s) => s.clearError);
  const downloadBadgeCount = useDownloadStore((s) => selectBadgeDownloadCount(s.tasks));

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') {
        return;
      }
      if (useModelHubStore.getState().consentRequest !== null) {
        return;
      }
      e.preventDefault();
      closeModelHub();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeModelHub]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-hub-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--background)] shadow-2xl">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary)]/15 text-[var(--primary)]">
              <CloudDownload className="h-4 w-4" />
            </div>
            <div>
              <h2 id="model-hub-title" className="text-sm font-semibold text-[var(--foreground)]">
                Model Hub и Web-шлюз
              </h2>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Кураторский каталог GGUF (RX 580 8GB / Xeon AVX2) • Защита Air-Gapped Shield
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModelHub}
            aria-label="Закрыть Model Hub"
            className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Tabs */}
        <nav
          role="tablist"
          aria-label="Разделы Model Hub"
          className="flex flex-wrap gap-1 border-b border-[var(--border)] bg-[var(--card)]/70 px-5 pt-2"
        >
          {HUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                  selected
                    ? 'border-[var(--primary)] text-[var(--primary)]'
                    : 'border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>
                  {tab.id === 'downloads' && downloadBadgeCount > 0
                    ? `${tab.label} (${downloadBadgeCount})`
                    : tab.label}
                </span>
              </button>
            );
          })}
        </nav>

        <ModelHubBanners error={error} statusMessage={statusMessage} onClearError={clearError} />

        {/* Active Tab Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'catalog' && <ModelCatalogTab />}
          {activeTab === 'local' && <LocalModelsTab />}
          {activeTab === 'downloads' && <DownloadsTab />}
          {activeTab === 'webGateway' && <WebGatewayTab />}
          {activeTab === 'audit' && <ShieldAuditTab />}
        </div>
      </div>
    </div>
  );
};

export const ModelHubModal: React.FC = () => {
  const isOpen = useModelHubStore((s) => s.isOpen);
  if (!isOpen) {
    return null;
  }
  return <ModelHubContent />;
};
