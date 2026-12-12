import { FileCode2, Zap } from 'lucide-react';
import type React from 'react';
import type { GgufHeaderMetadata } from '../../core/ipc/ggufTypes';
import { formatFileSize } from './modelHubFormatters';

export interface GgufInspectorCardProps {
  metadata: GgufHeaderMetadata;
}

interface MetricCell {
  label: string;
  value: string;
}

function buildMetadataCells(metadata: GgufHeaderMetadata): MetricCell[] {
  return [
    { label: 'Архитектура', value: metadata.architecture || '—' },
    { label: 'Квантование', value: metadata.quantizationType || 'UNKNOWN' },
    { label: 'Число слоёв (blocks)', value: `${metadata.blockCount}` },
    { label: 'Контекст модели', value: `${metadata.contextLength.toLocaleString('ru-RU')} ток.` },
    {
      label: 'Attention Heads (Q / KV)',
      value: `${metadata.headCount} / ${metadata.headCountKv || metadata.headCount}`,
    },
    { label: 'Размер файла', value: formatFileSize(metadata.fileSizeBytes) },
    {
      label: 'Тензоры / KV-записи',
      value: `${metadata.tensorCount} / ${metadata.metadataKvCount}`,
    },
    {
      label: 'Embedding / FFN',
      value: `${metadata.embeddingLength} / ${metadata.feedForwardLength}`,
    },
  ];
}

export const GgufInspectorCard: React.FC<GgufInspectorCardProps> = ({ metadata }) => {
  const cells = buildMetadataCells(metadata);
  const isFastParse = metadata.parseElapsedMs < 20;

  return (
    <section
      aria-label="Метаданные заголовка GGUF"
      className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)]/15 text-[var(--accent)]">
            <FileCode2 className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-[var(--foreground)]">
              {metadata.modelName || 'Локальная GGUF-модель'}
            </h4>
            <p className="font-mono text-[11px] text-[var(--muted-foreground)]">
              GGUF v{metadata.version} • Zero-Load Header Parser
            </p>
          </div>
        </div>
        <span
          title="Время чтения бинарного заголовка GGUF без загрузки весов в RAM"
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
            isFastParse
              ? 'border-[var(--primary)]/40 bg-[var(--primary)]/15 text-[var(--primary)]'
              : 'border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--accent)]'
          }`}
        >
          <Zap className="h-3 w-3" aria-hidden="true" />
          <span>{metadata.parseElapsedMs} мс</span>
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cells.map((cell) => (
          <div
            key={cell.label}
            className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/35 px-2.5 py-2"
          >
            <dt className="text-[10px] text-[var(--muted-foreground)]">{cell.label}</dt>
            <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-[var(--foreground)]">
              {cell.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
};
