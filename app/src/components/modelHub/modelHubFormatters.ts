import type { GatewayProfile, HardwareFitCategory } from '../../core/ipc/modelHubTypes';

export function formatFileSize(bytes: number): string {
  if (bytes <= 0) {
    return '—';
  }
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toFixed(2)} ГБ`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} МБ`;
}

export function getGatewayProfileLabel(profile: GatewayProfile | string): string {
  switch (profile) {
    case 'modelHubHf':
    case 'model_hub_hf':
      return 'Model Hub (Hugging Face)';
    case 'webSearchReader':
    case 'web_search_reader':
      return 'Web Search & URL Reader';
    case 'gitRemote':
    case 'git_remote':
      return 'Git Remote';
    default:
      return profile;
  }
}

export interface FitBadgeMeta {
  label: string;
  hint: string;
  toneClass: string;
}

export function getHardwareFitMeta(category: HardwareFitCategory): FitBadgeMeta {
  switch (category) {
    case 'gpuFullFit':
      return {
        label: '100% GPU VRAM (RX 580)',
        hint: 'Полностью помещается в 8 ГБ видеопамяти RX 580',
        toneClass: 'border-[var(--primary)]/50 bg-[var(--primary)]/15 text-[var(--primary)]',
      };
    case 'gpuCpuHybrid':
      return {
        label: 'Гибрид GPU + CPU',
        hint: 'Часть слоёв на RX 580, остаток на Xeon AVX2',
        toneClass: 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)]',
      };
    case 'cpuOnly':
      return {
        label: 'CPU RAG (0 МБ VRAM)',
        hint: 'Выполняется строго на CPU Xeon AVX2 без расхода VRAM',
        toneClass: 'border-[var(--border)] bg-[var(--muted)] text-[var(--foreground)]',
      };
    case 'oomHazard':
      return {
        label: 'Риск OOM (> 8 ГБ VRAM)',
        hint: 'Превышает безопасный лимит видеопамяти RX 580',
        toneClass:
          'border-[var(--destructive)]/50 bg-[var(--destructive)]/15 text-[var(--destructive)]',
      };
  }
}
