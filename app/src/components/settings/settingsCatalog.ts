import type { SettingsCategory, ThemeId } from '@/core/ipc/settingsTypes';

export interface SettingsCategoryMeta {
  id: SettingsCategory;
  label: string;
  keyPrefix: string;
}

export interface SettingSearchItem {
  key: string;
  category: SettingsCategory;
  title: string;
  keywords: string;
}

export interface ThemeCardMeta {
  id: ThemeId;
  title: string;
  description: string;
}

export const SETTINGS_CATEGORIES: readonly SettingsCategoryMeta[] = [
  { id: 'appearance', label: 'Внешний вид', keyPrefix: 'appearance.' },
  { id: 'editor', label: 'Редактор', keyPrefix: 'editor.' },
  { id: 'ai', label: 'AI и Железо', keyPrefix: 'ai.' },
  { id: 'keybindings', label: 'Горячие клавиши', keyPrefix: 'keybindings.' },
  { id: 'advanced', label: 'Дополнительно', keyPrefix: 'advanced.' },
] as const;

export const THEME_CARDS: readonly ThemeCardMeta[] = [
  { id: 'dark-default', title: 'Тёмная', description: 'Баланс тёмного фона и мяты' },
  { id: 'deep-graphite', title: 'Графитовая', description: 'Глубокий графит для ночной работы' },
  { id: 'light-paper', title: 'Светлая', description: 'Чистый бумажный контраст днём' },
  { id: 'beige-gold-warm', title: 'Бежево-золотистая', description: 'Тёплый бежевый с золотом' },
  { id: 'custom', title: 'Пользовательская', description: 'Своя палитра и рандомайзер' },
] as const;

export const SETTING_SEARCH_ITEMS: readonly SettingSearchItem[] = [
  {
    key: 'appearance.themeId',
    category: 'appearance',
    title: 'Тема оформления',
    keywords: 'тема цвет темная графитовая светлая бежево золотистая пользовательская custom theme',
  },
  {
    key: 'appearance.customColors',
    category: 'appearance',
    title: 'Пользовательская палитра',
    keywords: 'палитра цвет фона текста кнопок контраст wcag случайная рандомайзер',
  },
  {
    key: 'appearance.wallpaper',
    category: 'appearance',
    title: 'Фоновые обои',
    keywords: 'обои фон изображение картинка затемнение размытие blur wallpaper',
  },
  {
    key: 'appearance.uiScale',
    category: 'appearance',
    title: 'Масштаб интерфейса',
    keywords: 'масштаб размер шрифта интерфейс scale zoom',
  },
  {
    key: 'appearance.compactMode',
    category: 'appearance',
    title: 'Компактный режим',
    keywords: 'компактный плотность отступы compact',
  },
  {
    key: 'editor.fontSize',
    category: 'editor',
    title: 'Размер шрифта редактора',
    keywords: 'шрифт размер monaco font size',
  },
  {
    key: 'editor.fontFamily',
    category: 'editor',
    title: 'Семейство моноширинного шрифта',
    keywords: 'шрифт моноширинный jetbrains consolas font family',
  },
  {
    key: 'editor.fontLigatures',
    category: 'editor',
    title: 'Лигатуры шрифта',
    keywords: 'лигатуры ligatures стрелки',
  },
  {
    key: 'editor.lineHeight',
    category: 'editor',
    title: 'Высота строки',
    keywords: 'высота строки интервал line height',
  },
  {
    key: 'editor.tabSize',
    category: 'editor',
    title: 'Размер табуляции',
    keywords: 'табуляция отступ пробелы tab size',
  },
  {
    key: 'editor.wordWrap',
    category: 'editor',
    title: 'Перенос строк',
    keywords: 'перенос строк word wrap',
  },
  {
    key: 'editor.minimapEnabled',
    category: 'editor',
    title: 'Миникарта кода',
    keywords: 'миникарта обзор minimap',
  },
  {
    key: 'editor.cursorBlinking',
    category: 'editor',
    title: 'Стиль мигания курсора',
    keywords: 'курсор мигание стиль cursor blinking',
  },
  {
    key: 'ai.gpuNglLayers',
    category: 'ai',
    title: 'Слои GPU (-ngl)',
    keywords: 'gpu ngl слои rx 580 vulkan vram видеокарта',
  },
  {
    key: 'ai.contextWindowTokens',
    category: 'ai',
    title: 'Контекстное окно (токены)',
    keywords: 'контекст токены окно context window',
  },
  {
    key: 'ai.cpuThreads',
    category: 'ai',
    title: 'Потоки CPU (Xeon)',
    keywords: 'потоки процессор cpu xeon avx2 threads',
  },
  {
    key: 'ai.flashAttention',
    category: 'ai',
    title: 'Flash Attention',
    keywords: 'flash attention ускорение vram',
  },
  {
    key: 'ai.temperature',
    category: 'ai',
    title: 'Температура генерации (Temperature)',
    keywords: 'температура креативность temperature',
  },
  {
    key: 'ai.topP',
    category: 'ai',
    title: 'Top-P выборка',
    keywords: 'top p top-p сэмплинг nucleus',
  },
  {
    key: 'keybindings.table',
    category: 'keybindings',
    title: 'Горячие клавиши',
    keywords: 'горячие клавиши хоткеи комбинации конфликты ctrl alt z keybindings',
  },
  {
    key: 'advanced.json',
    category: 'advanced',
    title: 'Режим JSON и конфигурация',
    keywords: 'json схема конфигурация файл дополнительно advanced',
  },
] as const;

export function matchesSearchQuery(query: string, ...haystacks: string[]): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  const combined = haystacks.join(' ').toLowerCase();
  return normalized.split(/\s+/).every((token) => combined.includes(token));
}

export function countMatchingSettings(query: string): number {
  if (!query.trim()) return SETTING_SEARCH_ITEMS.length;
  return SETTING_SEARCH_ITEMS.filter((item) =>
    matchesSearchQuery(query, item.title, item.keywords, item.key),
  ).length;
}

export function getMatchingCategories(query: string): SettingsCategory[] {
  if (!query.trim()) return SETTINGS_CATEGORIES.map((c) => c.id);
  const matched = new Set<SettingsCategory>();
  for (const item of SETTING_SEARCH_ITEMS) {
    if (matchesSearchQuery(query, item.title, item.keywords, item.key)) {
      matched.add(item.category);
    }
  }
  return SETTINGS_CATEGORIES.map((c) => c.id).filter((id) => matched.has(id));
}

export function countOverridesForCategory(
  overriddenKeys: string[],
  category: SettingsCategory,
): number {
  const meta = SETTINGS_CATEGORIES.find((c) => c.id === category);
  if (!meta) return 0;
  return overriddenKeys.filter((key) => key.startsWith(meta.keyPrefix)).length;
}
