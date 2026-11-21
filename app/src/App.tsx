import type React from 'react';
import { useEffect } from 'react';
import { Toaster } from 'sonner';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { TitleBar } from './components/layout/TitleBar';
import { MainWorkspace } from './components/screens/MainWorkspace';
import { SetupWizard } from './components/screens/SetupWizard';
import { WelcomeScreen } from './components/screens/WelcomeScreen';
import { useAppStore } from './stores/appStore';

export const App: React.FC = () => {
  const currentScreen = useAppStore((state) => state.currentScreen);
  const isInitialized = useAppStore((state) => state.isInitialized);
  const initApp = useAppStore((state) => state.initApp);
  const pollTelemetry = useAppStore((state) => state.pollTelemetry);

  useEffect(() => {
    initApp();

    const interval = setInterval(() => {
      pollTelemetry();
    }, 5000);

    return () => clearInterval(interval);
  }, [initApp, pollTelemetry]);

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
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--background)] text-[var(--foreground)] select-none">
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
        <Toaster position="bottom-right" theme="dark" />
      </div>
    </ErrorBoundary>
  );
};
