/**
 * Isolated outbound gateway profiles enforced by Air-Gapped Shield (Regulation 01).
 * Matches `GatewayProfile` in `src-tauri/src/security/network_shield.rs`.
 */
export type GatewayProfile = 'modelHubHf' | 'gitRemote' | 'webSearchReader';

/**
 * Hardware compatibility tier computed against AMD RX 580 8GB / Xeon E5-2630 v4.
 * Matches `HardwareFitCategory` in `src-tauri/src/model_hub/catalog.rs`.
 */
export type HardwareFitCategory = 'gpuFullFit' | 'gpuCpuHybrid' | 'cpuOnly' | 'oomHazard';

/**
 * Curated offline model entry returned by `cmd_model_hub_get_catalog`.
 */
export interface CuratedModelMetadata {
  id: string;
  name: string;
  author: string;
  quantization: string;
  parameterSize: string;
  fileSizeBytes: number;
  sha256: string;
  downloadUrl: string;
  contextLengthDefault: number;
  recommendedNgl: number;
  fitCategory: HardwareFitCategory;
  estimatedVramMb: number;
  vramMarginMb: number;
  expectedTps: string;
  tags: string[];
  descriptionRu: string;
  hfRepoUrl: string;
  isInstalled: boolean;
  isActive: boolean;
}

/**
 * Input payload for `cmd_model_hub_request_consent`.
 */
export interface RequestConsentPayload {
  gatewayProfile: GatewayProfile;
  targetUrl: string;
  purpose: string;
  fileName?: string | null;
  fileSizeBytes?: number | null;
  sha256Checksum?: string | null;
}

/**
 * Consent request payload emitted via `shield://show-consent-modal`.
 */
export interface NetworkConsentRequest {
  requestId: string;
  gatewayProfile: GatewayProfile;
  targetHost: string;
  targetUrl: string;
  resolvedIp: string | null;
  fileName: string | null;
  fileSizeBytes: number;
  sha256Checksum: string | null;
  purpose: string;
  timestamp: number;
}

/**
 * User decision submitted to `cmd_model_hub_submit_consent`.
 */
export interface NetworkConsentResponse {
  requestId: string;
  granted: boolean;
  rememberForSession: boolean;
}

/**
 * Persisted audit entry from `network_audit_log` (`cmd_model_hub_get_audit_log`).
 */
export interface NetworkAuditEntry {
  id: string;
  domain: string;
  profile: string;
  action: string;
  allowed: boolean;
  reason: string | null;
  createdAt: string;
}

/**
 * Sanitized read-only web page content returned by `cmd_web_gateway_fetch_url`.
 */
export interface WebPageReadResult {
  url: string;
  host: string;
  title: string;
  contentText: string;
  contentLength: number;
  truncated: boolean;
  fetchedAt: string;
}

/**
 * Single search hit returned by `cmd_web_gateway_search`.
 */
export interface WebSearchResultItem {
  title: string;
  url: string;
  snippet: string;
  publishedDate?: string | null;
  provider?: string | null;
  isAnswer?: boolean | null;
}

export type ModelHubFilter = 'all' | 'gpuFullFit' | 'gpuCpuHybrid' | 'cpuOnly';

export type ModelHubTab = 'catalog' | 'local' | 'downloads' | 'webGateway' | 'audit';
