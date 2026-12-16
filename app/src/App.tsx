import type React from 'react';
import { useEffect } from 'react';
import { Toaster } from 'sonner';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { TitleBar } from './components/layout/TitleBar';
import { AirGappedConsentModal } from './components/modelHub/AirGappedConsentModal';
import { ModelHubModal } from './components/modelHub/ModelHubModal';
import { PluginManagerModal } from './components/plugins/PluginManagerModal';
import { ProjectWizardModal } from './components/projectWizard/ProjectWizardModal';
import { MainWorkspace } from './components/screens/MainWorkspace';
import { SetupWizard } from './components/screens/SetupWizard';
import { WelcomeScreen } from './components/screens/WelcomeScreen';
import { SettingsModal } from './components/settings/SettingsModal';
import { useAppStore } from './stores/appStore';
import { useDownloadStore } from './stores/downloadStore';
import { useModelHubStore } from './stores/modelHubStore';
import { usePluginStore } from './stores/pluginStore';
import { useProjectWizardStore } from './stores/projectWizardStore';
import { useSettingsStore } from './stores/settingsStore';

export const App: React.FC = () => {
  const currentScreen = useAppStore((state) => state.currentScreen);
  const isInitialized = useAppStore((state) => state.isInitialized);
  const activeProjectPath = useAppStore((state) => state.activeProjectPath);
  const initApp = useAppStore((state) => state.initApp);
  const pollTelemetry = useAppStore((state) => state.pollTelemetry);
  const activeTheme = useSettingsStore((state) => state.effectiveSettings?.appearance?.themeId);
  const toasterTheme =
    activeTheme === 'light-paper' || activeTheme === 'beige-gold-warm' ? 'light' : 'dark';

  useEffect(() => {
    initApp();

    const interval = setInterval(() => {
      pollTelemetry();
    }, 5000);

    return () => clearInterval(interval);
  }, [initApp, pollTelemetry]);

  useEffect(() => {
    void useSettingsStore.getState().loadSettings(activeProjectPath);
  }, [activeProjectPath]);

  useEffect(() => {
    let isMounted = true;
    let unlistenFn: (() => void) | undefined;
    void useModelHubStore
      .getState()
      .initConsentEventListener()
      .then((unlisten) => {
        if (isMounted) {
          unlistenFn = unlisten;
        } else {
          unlisten();
        }
      });
    return () => {
      isMounted = false;
      unlistenFn?.();
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    let unlistenDownloads: (() => void) | undefined;
    void useDownloadStore
      .getState()
      .initDownloadEventListeners()
      .then((unlisten) => {
        if (isMounted) {
          unlistenDownloads = unlisten;
        } else {
          unlisten();
        }
      });
    return () => {
      isMounted = false;
      unlistenDownloads?.();
    };
  }, []);

  useEffect(() => {
    const handleSettingsShortcut = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        (e.code === 'Comma' || e.key === ',' || e.key === 'б' || e.key === 'Б')
      ) {
        e.preventDefault();
        e.stopPropagation();
        const settingsState = useSettingsStore.getState();
        if (settingsState.isOpen) {
          settingsState.closeSettings();
        } else {
          void settingsState.openSettings(useAppStore.getState().activeProjectPath);
        }
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        (e.code === 'KeyX' || e.key.toLowerCase() === 'x' || e.key.toLowerCase() === 'ч')
      ) {
        e.preventDefault();
        e.stopPropagation();
        const pluginState = usePluginStore.getState();
        if (pluginState.isOpen) {
          pluginState.closePluginManager();
        } else {
          void pluginState.openPluginManager();
        }
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        (e.code === 'KeyN' || e.key.toLowerCase() === 'n' || e.key.toLowerCase() === 'т')
      ) {
        e.preventDefault();
        e.stopPropagation();
        const wizardState = useProjectWizardStore.getState();
        if (wizardState.isOpen) {
          wizardState.closeWizard();
        } else {
          void wizardState.openWizard();
        }
      }
    };
    window.addEventListener('keydown', handleSettingsShortcut, true);
    return () => window.removeEventListener('keydown', handleSettingsShortcut, true);
  }, []);

  if (!isInitialized) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[var(--background)] text-[var(--foreground)]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
          <p className="text-xs font-medium tracking-wide text-[var(--muted-foreground)]">
            Инициализация ядра LocalGhost IDE...
          </p>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary fallbackTitle="Сбой рабочего экрана LocalGhost IDE">
      <div className="localghost-wallpaper-layer" aria-hidden="true" />
      <div className="relative z-10 flex h-screen w-screen flex-col overflow-hidden bg-transparent text-[var(--foreground)] select-none">
        <TitleBar />
        <main className="flex-1 overflow-hidden relative">
          <ErrorBoundary fallbackTitle="Ошибка в активном представлении">
            {currentScreen === 'welcome' && <WelcomeScreen />}
            {currentScreen === 'workspace' && <MainWorkspace />}
            {currentScreen === 'wizard' && <SetupWizard />}
            {currentScreen !== 'welcome' &&
              currentScreen !== 'workspace' &&
              currentScreen !== 'wizard' && <WelcomeScreen />}
          </ErrorBoundary>
        </main>
        <SettingsModal />
        <ModelHubModal />
        <PluginManagerModal />
        <ProjectWizardModal />
        <AirGappedConsentModal />
        <Toaster position="bottom-right" theme={toasterTheme} />
      </div>
    </ErrorBoundary>
  );
};
