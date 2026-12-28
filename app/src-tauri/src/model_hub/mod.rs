pub mod catalog;
pub mod downloader;
pub mod downloader_repo;
pub mod dpapi;
pub mod gguf_parser;
pub mod recommendations;
pub mod sha256_verifier;
pub mod web_gateway;

#[cfg(test)]
mod downloader_tests;
#[cfg(test)]
mod gguf_parser_tests;
#[cfg(test)]
mod tests;

pub use catalog::{
    build_curated_catalog, load_curated_catalog_with_registry, CuratedModelMetadata,
    HardwareFitCategory, DEFAULT_TARGET_VRAM_MB,
};
pub use downloader::{
    compute_chunk_ranges, preallocate_part_file, ChunkState, DownloadManager, DownloadStartRequest,
    DownloadStatus, DownloadTaskState, MAX_MODEL_FILE_BYTES,
};
pub use dpapi::{
    has_hf_token, has_tavily_api_key, load_hf_token_internal, load_tavily_api_key,
    protect_secret_dpapi, save_hf_token, save_tavily_api_key, unprotect_secret_dpapi,
    validate_hf_token, validate_tavily_api_key,
};
pub use gguf_parser::{
    calculate_gguf_vram_fit, import_local_gguf_model, map_gguf_file_type, parse_gguf_file,
    parse_gguf_reader, GgufHeaderMetadata, GgufVramFitDto, ImportedGgufModelDto, GGUF_MAGIC,
    MAX_GGUF_ARRAY_DEPTH, MAX_GGUF_KV_COUNT,
};
pub use recommendations::{
    build_curated_hardware_recommendations, get_hardware_model_recommendations,
    parse_hf_trending_models, ModelRecommendationDto, RecommendationsResponseDto,
};
pub use sha256_verifier::{
    compute_file_sha256_streaming, verify_sha256_matches, HashProgressPayload, Sha256VerifyResult,
};
pub use web_gateway::{
    classify_tavily_http_error, extract_title_and_text, fetch_url_readonly, get_audit_log,
    parse_duckduckgo_html, parse_tavily_search_response, record_network_audit, search_web_readonly,
    search_web_tavily, validate_resolved_addrs, NetworkAuditEntry, NetworkConsentRequest,
    NetworkConsentResponse, TavilyHttpErrorContext, TavilyHttpErrorInfo, WebPageReadResult,
    WebSearchResultItem, DUCKDUCKGO_HOST, TAVILY_HOST,
};
