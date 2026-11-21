import {
  Clock,
  Cpu,
  FolderOpen,
  FolderPlus,
  GitBranch,
  HardDrive,
  Pin,
  Search,
  Settings,
  Sparkles,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useAppStore } from '../../stores/appStore';

interface RecentProject {
  id: string;
  name: string;
  path: string;
  branch: string;
  tech: string;
  lastOpened: string;
  isPinned: boolean;
}

const DEMO_PROJECTS: RecentProject[] = [
  {
    id: 'proj-1',
    name: 'BakeCost Pro (Mobile App)',
    path: 'K:\\Projects\\BakeCost-Pro',
    branch: 'main',
    tech: 'TypeScript',
    lastOpened: '15 минут назад',
    isPinned: true,
  },
  {
    id: 'proj-2',
    name: 'LocalGhost Core (IDE Backend)',
    path: 'K:\\New project IDE',
    branch: 'dev',
    tech: 'Rust',
    lastOpened: 'Сегодня, 14:20',
    isPinned: true,
  },
  {
    id: 'proj-3',
    name: 'ML Inference Pipeline',
    path: 'D:\\AI\\llama-vulkan-bench',
    branch: 'test',
    tech: 'Python',
    lastOpened: 'Вчера, 21:05',
    isPinned: false,
  },
];

export const WelcomeScreen: React.FC = () => {
  const setActiveProject = useAppStore((state) => state.setActiveProject);
  const setCurrentScreen = useAppStore((state) => state.setCurrentScreen);

  const handleOpenFolder = () => {
    setActiveProject('proj-default');
  };

  const handleOpenProject = (id: string) => {
    setActiveProject(id);
  };

  return (
    <div className="flex h-full w-full flex-col justify-between overflow-y-auto bg-[var(--background)] p-6 text-[var(--foreground)]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        {/* Banner Section */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary)] text-2xl text-[var(--primary-foreground)] shadow-lg shadow-[var(--primary)]/20">
              👻
            </div>
            <div>
              <h1 className="text-xl font-bold font-[var(--font-display)] text-[var(--foreground)]">
                LocalGhost IDE
              </h1>
              <p className="text-xs text-[var(--muted-foreground)]">
                Автономная среда разработки с локальным интеллектом • 100% Offline-First
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 px-3.5 py-2">
            <Zap className="h-4 w-4 text-[var(--primary)]" />
            <div className="text-xs">
              <span className="font-semibold text-[var(--foreground)]">
                AMD RX 580 + Vulkan 1.3
              </span>
              <div className="text-[10px] text-[var(--primary)]">
                🟢 Инференс активен • 31.8 т/с
              </div>
            </div>
          </div>
        </div>

        {/* Main Grid: Quick Start & Recent Projects */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Quick Actions Panel */}
          <div className="md:col-span-5 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <span>Быстрый старт</span>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={handleOpenFolder}
                aria-label="Открыть папку с диска (горячая клавиша Ctrl+O)"
                className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--primary)]/50 hover:bg-[var(--card)]/80 focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--muted)] text-[var(--primary)]">
                  <FolderOpen className="h-4 w-4" />
                </div>
                <div className="flex-1">
                  <div className="text-xs font-medium text-[var(--foreground)]">
                    Открыть папку с диска...
                  </div>
                  <div className="text-[10px] text-[var(--muted-foreground)]">
                    Горячая клавиша: Ctrl+O
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCurrentScreen('wizard')}
                aria-label="Мастер настройки оборудования и создание проекта"
                className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--accent)]/50 hover:bg-[var(--card)]/80 focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--muted)] text-[var(--accent)]">
                  <FolderPlus className="h-4 w-4" />
                </div>
                <div className="flex-1">
                  <div className="text-xs font-medium text-[var(--foreground)]">
                    Создать проект по шаблону
                  </div>
                  <div className="text-[10px] text-[var(--muted-foreground)]">
                    Мастер генерации (SCR-13)
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleOpenFolder}
                aria-label="Клонировать локальный репозиторий Git"
                className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--border)] hover:bg-[var(--card)]/80 focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--muted)] text-[var(--muted-foreground)]">
                  <GitBranch className="h-4 w-4" />
                </div>
                <div className="flex-1">
                  <div className="text-xs font-medium text-[var(--foreground)]">
                    Клонировать репозиторий...
                  </div>
                  <div className="text-[10px] text-[var(--muted-foreground)]">
                    Git Clone по локальному пути
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCurrentScreen('wizard')}
                aria-label="Настройки среды и оборудования"
                className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--border)] hover:bg-[var(--card)]/80 focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--muted)] text-[var(--muted-foreground)]">
                  <Settings className="h-4 w-4" />
                </div>
                <div className="flex-1">
                  <div className="text-xs font-medium text-[var(--foreground)]">
                    Настройки оборудования (SCR-07)
                  </div>
                  <div className="text-[10px] text-[var(--muted-foreground)]">
                    Тюнинг VRAM, лимиты CPU, профили
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Recent Projects List */}
          <div className="md:col-span-7 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                <Clock className="h-4 w-4 text-[var(--primary)]" />
                <span>Недавние проекты</span>
              </div>
              <div className="flex items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] text-[var(--muted-foreground)]">
                <Search className="h-3 w-3" />
                <span>Фильтр (Ctrl+F)</span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {DEMO_PROJECTS.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => handleOpenProject(project.id)}
                  aria-label={`Открыть проект ${project.name}`}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-left transition-all hover:border-[var(--primary)]/40 hover:bg-[var(--card)]/80 focus-visible:ring-1 focus-visible:ring-[var(--primary)]"
                >
                  <div className="flex items-center gap-3">
                    {project.isPinned ? (
                      <Pin className="h-3.5 w-3.5 text-[var(--primary)]" />
                    ) : (
                      <Clock className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                    )}
                    <div>
                      <div className="text-xs font-medium text-[var(--foreground)]">
                        {project.name}
                      </div>
                      <div className="font-mono text-[10px] text-[var(--muted-foreground)]">
                        {project.path} • 🌿 {project.branch}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="rounded bg-[var(--muted)] px-2 py-0.5 text-[10px] text-[var(--primary)]">
                      {project.tech}
                    </span>
                    <span className="text-[10px] text-[var(--muted-foreground)]">
                      {project.lastOpened}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Hardware Status & Auto-Tuner Card */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="mb-3 flex items-center justify-between border-b border-[var(--border)] pb-2 text-xs font-semibold text-[var(--foreground)]">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[var(--accent)]" />
              <span>Статус готовности железа (Hardware Auto-Tuner & Local Model)</span>
            </div>
            <span className="text-[10px] text-[var(--muted-foreground)]">
              Профиль: AMD RX 580 + Vulkan 1.3
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="rounded-lg bg-[var(--muted)]/40 p-3">
              <div className="flex items-center gap-2 font-medium text-[var(--foreground)]">
                <Zap className="h-3.5 w-3.5 text-[var(--primary)]" />
                <span>Видеокарта (GPU)</span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                AMD Radeon RX 580 (8192 MB GDDR5)
              </div>
              <div className="mt-2 text-[10px] text-[var(--primary)] font-mono">
                VRAM: [████████████░░░░] 5.4 / 8.0 GB
              </div>
            </div>

            <div className="rounded-lg bg-[var(--muted)]/40 p-3">
              <div className="flex items-center gap-2 font-medium text-[var(--foreground)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Активная нейросеть</span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                Qwen2.5-Coder-7B-Instruct (Q4_K_M)
              </div>
              <div className="mt-2 text-[10px] text-[var(--accent)] font-mono">
                Слоев в GPU: 99 из 99 (-ngl 99)
              </div>
            </div>

            <div className="rounded-lg bg-[var(--muted)]/40 p-3">
              <div className="flex items-center gap-2 font-medium text-[var(--foreground)]">
                <HardDrive className="h-3.5 w-3.5 text-[var(--foreground)]" />
                <span>Процессор и память</span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                Intel Xeon E5-2630 v4 (AVX2 • 10C/20T)
              </div>
              <div className="mt-2 text-[10px] text-[var(--muted-foreground)] font-mono">
                ОЗУ: [████░░░░░░░░░░] 4.8 / 24.0 GB
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Status Bar */}
      <footer className="mt-4 flex items-center justify-between border-t border-[var(--border)] pt-2 text-[11px] text-[var(--muted-foreground)]">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 text-[var(--primary)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--primary)]" />
            Vulkan 1.3 Ready
          </span>
          <span>•</span>
          <span>Модель: Qwen-2.5-7B</span>
          <span>•</span>
          <span className="font-mono">127.0.0.1:8080</span>
        </div>
        <div className="flex items-center gap-3">
          <span>🛡️ 100% Offline-First</span>
          <span>•</span>
          <span>LocalGhost IDE v1.0.0-alpha</span>
        </div>
      </footer>
    </div>
  );
};
