import {
  Atom,
  CheckCircle2,
  Folder,
  Hexagon,
  Layers,
  Loader2,
  Monitor,
  PackageCheck,
  Server,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type React from 'react';
import type {
  ProjectTemplateMetadata,
  TemplateCategoryFilter,
} from '../../core/ipc/projectWizardTypes';
import { selectFilteredTemplates } from '../../stores/projectWizardStore';

const CATEGORY_TABS: ReadonlyArray<{ id: TemplateCategoryFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'web', label: 'Web' },
  { id: 'desktop', label: 'Desktop' },
  { id: 'rust', label: 'Rust' },
  { id: 'python', label: 'Python' },
  { id: 'blank', label: 'Пустой' },
];

function renderTemplateIcon(icon: string): React.ReactNode {
  switch (icon) {
    case 'atom':
      return <Atom className="h-4 w-4" />;
    case 'monitor':
      return <Monitor className="h-4 w-4" />;
    case 'terminal':
      return <Terminal className="h-4 w-4" />;
    case 'server':
      return <Server className="h-4 w-4" />;
    case 'sparkles':
      return <Sparkles className="h-4 w-4" />;
    case 'hexagon':
      return <Hexagon className="h-4 w-4" />;
    case 'layers':
      return <Layers className="h-4 w-4" />;
    default:
      return <Folder className="h-4 w-4" />;
  }
}

interface TemplateCardProps {
  template: ProjectTemplateMetadata;
  isSelected: boolean;
  onSelect: (templateId: string) => void;
}

const TemplateCard: React.FC<TemplateCardProps> = ({ template, isSelected, onSelect }) => (
  <button
    type="button"
    onClick={() => onSelect(template.id)}
    aria-pressed={isSelected}
    className={`flex flex-col justify-between gap-3 rounded-xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer ${
      isSelected
        ? 'border-[var(--primary)] bg-[var(--primary)]/10 shadow-sm'
        : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]/50 hover:bg-[var(--muted)]/50'
    }`}
  >
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--muted)] text-[var(--primary)]">
            {renderTemplateIcon(template.icon)}
          </div>
          <div>
            <div className="text-xs font-semibold text-[var(--foreground)]">
              {template.displayName}
            </div>
            <div className="text-[10px] font-mono text-[var(--muted-foreground)]">
              {template.defaultEntryFile}
            </div>
          </div>
        </div>
        {isSelected && (
          <CheckCircle2
            aria-label="Выбранный шаблон"
            className="h-4 w-4 shrink-0 text-[var(--primary)]"
          />
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">
        {template.description}
      </p>
    </div>

    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {template.stackTags.map((tag) => (
          <span
            key={tag}
            className="rounded bg-[var(--muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--foreground)]"
          >
            {tag}
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px]">
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)]/15 px-2 py-0.5 font-medium text-[var(--primary)]">
          <PackageCheck className="h-3 w-3" />
          100% Offline (tar.zst)
        </span>
        {template.hasPreconfiguredTests && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)]/15 px-2 py-0.5 font-medium text-[var(--accent)]">
            Тесты включены
          </span>
        )}
      </div>
    </div>
  </button>
);

export interface TemplateCatalogGridProps {
  templates: ProjectTemplateMetadata[];
  activeCategory: TemplateCategoryFilter;
  selectedTemplateId: string | null;
  isLoading: boolean;
  onSelectCategory: (category: TemplateCategoryFilter) => void;
  onSelectTemplate: (templateId: string) => void;
}

export const TemplateCatalogGrid: React.FC<TemplateCatalogGridProps> = ({
  templates,
  activeCategory,
  selectedTemplateId,
  isLoading,
  onSelectCategory,
  onSelectTemplate,
}) => {
  const filtered = selectFilteredTemplates(templates, activeCategory);

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[var(--foreground)]">
            Выберите стартовый оффлайн-шаблон
          </h3>
          <p className="text-xs text-[var(--muted-foreground)]">
            Все 8 шаблонов встроены в дистрибутив — распаковка в памяти без выхода в сеть.
          </p>
        </div>

        <nav
          role="tablist"
          aria-label="Категории шаблонов проекта"
          className="flex flex-wrap gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] p-1"
        >
          {CATEGORY_TABS.map((tab) => {
            const selected = activeCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onSelectCategory(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer ${
                  selected
                    ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      {isLoading ? (
        <div
          role="status"
          className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-[var(--muted-foreground)]"
        >
          <Loader2 className="h-5 w-5 animate-spin text-[var(--primary)]" />
          <span>Загрузка каталога шаблонов...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-xs text-[var(--muted-foreground)]">
          <Folder className="mb-2 h-6 w-6 opacity-60" />
          <p className="font-medium text-[var(--foreground)]">В этой категории нет шаблонов</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
          {filtered.map((tpl) => (
            <TemplateCard
              key={tpl.id}
              template={tpl}
              isSelected={tpl.id === selectedTemplateId}
              onSelect={onSelectTemplate}
            />
          ))}
        </div>
      )}
    </div>
  );
};
