import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  CloudDownload,
  Copy,
  Cpu,
  FolderPlus,
  Globe,
  Minimize2,
  Minus,
  Puzzle,
  Search,
  Settings,
  Square,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useAppStore } from '../../stores/appStore';
import { useModelHubStore } from '../../stores/modelHubStore';
import { usePluginStore } from '../../stores/pluginStore';
import { useProjectWizardStore } from '../../stores/projectWizardStore';
import { useQuickOpenStore } from '../../stores/quickOpenStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { AirGappedShieldWidget } from '../shield/AirGappedShieldWidget';

export const TitleBar: React.FC = () => {
  const appMemoryMb = useAppStore((state) => state.appMemoryMb);
  const activeProjectPath = useAppStore((state) => state.activeProjectPath);
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const init = async () => {
      try {
        const win = getCurrentWindow();
        const max = await win.isMaximized();
        setIsMaximized(max);
        unlisten = await win.onResized(async () => {
          setIsMaximized(await win.isMaximized());
        });
      } catch {
        // web fallback
      }
    };
    init();
    return () => {
      unlisten?.();
    };
  }, []);

  const handleMinimize = async () => {
    try {
      const win = getCurrentWindow();
      await win.minimize();
    } catch {
      // In web/preview environment
    }
  };

  const handleToggleMaximize = async () => {
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      const max = await win.isMaximized();
      setIsMaximized(max);
    } catch {
      setIsMaximized((prev) => !prev);
    }
  };

  const handleMinimizeToTray = async () => {
    try {
      await invoke('cmd_minimize_to_tray');
    } catch {
      // In web/preview environment
    }
  };

  const handleQuit = async () => {
    try {
      await invoke('cmd_quit_application');
    } catch {
      window.close();
    }
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={handleToggleMaximize}
      className="flex h-9 w-full items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-3 text-xs select-none cursor-default"
    >
      {/* Left: App Branding */}
      <div className="flex items-center gap-2 pointer-events-none" data-tauri-drag-region>
        <div className="flex h-5 w-5 items-center justify-center rounded bg-[var(--primary)] text-[var(--primary-foreground)] font-bold text-xs">
          👻
        </div>
        <span className="font-semibold tracking-wide text-[var(--foreground)] font-[var(--font-display)]">
          LocalGhost IDE
        </span>
        <span className="rounded bg-[var(--muted)] px-1.5 py-0.5 text-[10px] text-[var(--muted-foreground)]">
          v1.0.0-alpha
        </span>
      </div>

      {/* Center: Air-Gapped Shield Status */}
      <AirGappedShieldWidget />

      {/* Right: Telemetry & Window Actions */}
      <div className="flex items-center gap-2">
        {/* RAM Usage Indicator */}
        <div
          title="Потребление памяти ядром IDE"
          className="flex items-center gap-1 rounded bg-[var(--muted)] px-2 py-0.5 text-[10px] text-[var(--muted-foreground)]"
        >
          <Cpu className="h-3 w-3 text-[var(--accent)]" />
          <span>RAM: {appMemoryMb > 0 ? `${appMemoryMb.toFixed(1)} MB` : '< 80 MB'}</span>
        </div>

        {/* Project Search (Ctrl+P) Button */}
        <button
          type="button"
          onClick={() => useQuickOpenStore.getState().open('')}
          aria-label="Поиск по проекту (Ctrl+P)"
          title="Поиск по проекту (Ctrl+P)"
          className="flex h-6 w-7 items-center justify-center rounded text-[var(--primary)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
        >
          <Search className="h-3.5 w-3.5" />
        </button>

        {/* Agent Web Search (Shield) Button */}
        <button
          type="button"
          onClick={() => void useModelHubStore.getState().openModelHub('webGateway')}
          aria-label="Web-поиск агента (Shield)"
          title="Web-поиск агента (Shield)"
          className="flex h-6 w-7 items-center justify-center rounded text-[var(--primary)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
        >
          <Globe className="h-3.5 w-3.5" />
        </button>

        {/* New Project Wizard Button */}
        <button
          type="button"
          onClick={() => void useProjectWizardStore.getState().openWizard()}
          aria-label="Новый проект (Ctrl+Shift+N)"
          title="Новый проект (Ctrl+Shift+N)"
          className="flex h-6 w-7 items-center justify-center rounded text-[var(--primary)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <FolderPlus className="h-3.5 w-3.5" />
        </button>

        {/* Model Hub & Web Gateway Button */}
        <button
          type="button"
          onClick={() => void useModelHubStore.getState().openModelHub()}
          aria-label="Model Hub и Web-шлюз"
          title="Model Hub и Web-шлюз"
          className="flex h-6 w-7 items-center justify-center rounded text-[var(--primary)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <CloudDownload className="h-3.5 w-3.5" />
        </button>

        {/* Plugin Manager Button */}
        <button
          type="button"
          onClick={() => void usePluginStore.getState().openPluginManager()}
          aria-label="Расширения (Ctrl+Shift+X)"
          title="Расширения (Ctrl+Shift+X)"
          className="flex h-6 w-7 items-center justify-center rounded text-[var(--primary)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <Puzzle className="h-3.5 w-3.5" />
        </button>

        {/* Settings Button */}
        <button
          type="button"
          onClick={() => void useSettingsStore.getState().openSettings(activeProjectPath)}
          aria-label="Настройки (Ctrl+,)"
          title="Настройки (Ctrl+,)"
          className="flex h-6 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        {/* Window controls */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Свернуть окно"
            title="Свернуть окно"
            className="flex h-6 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleMinimizeToTray}
            aria-label="Свернуть в системный трей"
            title="Свернуть в трей"
            className="flex h-6 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--accent)] focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label={isMaximized ? 'Восстановить окно' : 'Развернуть окно'}
            title={isMaximized ? 'Восстановить окно' : 'Развернуть окно'}
            className="flex h-6 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
          >
            {isMaximized ? <Copy className="h-3 w-3 rotate-180" /> : <Square className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={handleQuit}
            aria-label="Закрыть приложение"
            title="Закрыть приложение"
            className="flex h-6 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--destructive)] hover:text-[var(--destructive-foreground)] focus-visible:ring-1 focus-visible:ring-[var(--destructive)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
