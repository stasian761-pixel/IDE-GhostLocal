import type { WallpaperSettings } from '@/core/ipc/settingsTypes';
import { invoke } from '@tauri-apps/api/core';
import { FolderOpen, Image as ImageIcon } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';

interface WallpaperControlsProps {
  wallpaper: WallpaperSettings;
  onUpdate: (path: string, value: unknown) => void;
}

export const WallpaperControls: React.FC<WallpaperControlsProps> = ({ wallpaper, onUpdate }) => {
  const [dimmingDraft, setDimmingDraft] = useState(wallpaper.dimmingOpacity);
  const [blurDraft, setBlurDraft] = useState(wallpaper.blurRadiusPx);
  const [pathDraft, setPathDraft] = useState(wallpaper.customImagePath ?? '');

  useEffect(() => {
    setDimmingDraft(wallpaper.dimmingOpacity);
    setBlurDraft(wallpaper.blurRadiusPx);
    setPathDraft(wallpaper.customImagePath ?? '');
  }, [wallpaper.dimmingOpacity, wallpaper.blurRadiusPx, wallpaper.customImagePath]);

  const handlePickImage = async () => {
    try {
      const files = await invoke<string[]>('cmd_dialog_pick_files');
      const selected = files[0];
      if (selected) {
        setPathDraft(selected);
        onUpdate('appearance.wallpaper.customImagePath', selected);
      }
    } catch {
      // Dialog cancelled or unavailable in preview mode
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)]/70 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ImageIcon className="h-4 w-4 text-[var(--primary)]" />
          <div>
            <h4 className="text-sm font-medium text-[var(--foreground)]">Фоновые обои</h4>
            <p className="text-xs text-[var(--muted-foreground)]">
              Локальное изображение под интерфейсом (только с диска, Air-Gapped)
            </p>
          </div>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--foreground)]">
          <input
            type="checkbox"
            checked={wallpaper.enabled}
            aria-label="Включить фоновые обои"
            onChange={(e) => onUpdate('appearance.wallpaper.enabled', e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span>{wallpaper.enabled ? 'Вкл' : 'Выкл'}</span>
        </label>
      </div>

      {wallpaper.enabled && (
        <div className="space-y-3 border-t border-[var(--border)] pt-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={pathDraft}
              placeholder="C:\Images\wallpaper.jpg"
              aria-label="Путь к локальному изображению обоев"
              onChange={(e) => setPathDraft(e.target.value)}
              onBlur={() =>
                onUpdate('appearance.wallpaper.customImagePath', pathDraft.trim() || null)
              }
              className="flex-1 rounded-lg border border-[var(--input)] bg-[var(--background)] px-3 py-1.5 font-mono text-xs text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            />
            <button
              type="button"
              onClick={() => void handlePickImage()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--secondary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Выбрать файл</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-[var(--foreground)]">
              <div className="flex justify-between">
                <span>Затемнение фона</span>
                <span className="font-mono text-[var(--muted-foreground)]">
                  {Math.round(dimmingDraft * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.5}
                step={0.01}
                value={dimmingDraft}
                aria-label="Затемнение фона"
                onChange={(e) => setDimmingDraft(Number(e.target.value))}
                onPointerUp={() => onUpdate('appearance.wallpaper.dimmingOpacity', dimmingDraft)}
                onKeyUp={() => onUpdate('appearance.wallpaper.dimmingOpacity', dimmingDraft)}
                className="w-full accent-[var(--primary)]"
              />
            </label>

            <label className="space-y-1 text-xs text-[var(--foreground)]">
              <div className="flex justify-between">
                <span>Размытие фона</span>
                <span className="font-mono text-[var(--muted-foreground)]">{blurDraft} px</span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={blurDraft}
                aria-label="Размытие фона"
                onChange={(e) => setBlurDraft(Number(e.target.value))}
                onPointerUp={() => onUpdate('appearance.wallpaper.blurRadiusPx', blurDraft)}
                onKeyUp={() => onUpdate('appearance.wallpaper.blurRadiusPx', blurDraft)}
                className="w-full accent-[var(--primary)]"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
