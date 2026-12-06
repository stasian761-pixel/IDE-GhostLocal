use regex::Regex;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Instant;
use zip::ZipArchive;

use super::models::{
    ExtensionAuditResult, ExtensionPackageMetadata, ExtensionStatus, ShieldAuditVerdict,
};

/// Hard limit on total uncompressed VSIX archive size (100 MiB) to mitigate Zip Bombs.
pub const MAX_VSIX_UNCOMPRESSED_BYTES: u64 = 100 * 1024 * 1024;
const MAX_SINGLE_SCAN_FILE_BYTES: u64 = 10 * 1024 * 1024;
const MAX_FINDINGS_COLLECTED: usize = 64;

static NETWORK_CALL_REGEX: OnceLock<Option<Regex>> = OnceLock::new();
static FS_ESCAPE_REGEX: OnceLock<Option<Regex>> = OnceLock::new();

fn network_call_regex() -> Option<&'static Regex> {
    NETWORK_CALL_REGEX
        .get_or_init(|| {
            Regex::new(
                r"(?i)(\bfetch\s*\(|\baxios\b|https?://|\bnet\.connect\b|\bnet\.Socket\b|\bWebSocket\b|\bXMLHttpRequest\b|\bhttp\.request\b|\bhttps\.request\b)",
            )
            .ok()
        })
        .as_ref()
}

fn fs_escape_regex() -> Option<&'static Regex> {
    FS_ESCAPE_REGEX
        .get_or_init(|| {
            Regex::new(r"(?i)(\.\.[/\\]\.\.[/\\]|/etc/passwd|C:\\Windows\\System32)").ok()
        })
        .as_ref()
}

/// Scans a single source code string for forbidden network calls (Air-Gapped Shield Audit).
pub fn scan_code_for_network_calls(content: &str) -> ShieldAuditVerdict {
    let start = Instant::now();
    let mut findings = BTreeSet::new();
    if let Some(re) = network_call_regex() {
        for mat in re.find_iter(content) {
            if findings.len() >= MAX_FINDINGS_COLLECTED {
                break;
            }
            findings.insert(mat.as_str().trim().to_string());
        }
    }

    let requests_fs_escape = fs_escape_regex()
        .map(|re| re.is_match(content))
        .unwrap_or(false);
    let has_network = !findings.is_empty();
    let verdict_code = if has_network {
        "BLOCKED"
    } else if requests_fs_escape {
        "WARNING"
    } else {
        "CLEAN"
    };

    ShieldAuditVerdict {
        is_clean: !has_network,
        has_network_sockets: has_network,
        detected_socket_patterns: findings.into_iter().collect(),
        requests_filesystem_outside_sandbox: requests_fs_escape,
        contains_native_binaries: false,
        detected_binaries: Vec::new(),
        verdict_code: verdict_code.to_string(),
        scanned_files_count: 1,
        audit_elapsed_ms: start.elapsed().as_millis() as u64,
    }
}

/// Computes streaming SHA-256 hex digest and total byte size of a file on disk.
pub fn compute_file_sha256(file_path: &Path) -> Result<(String, u64), String> {
    let mut file = File::open(file_path).map_err(|e| {
        format!(
            "VSIX_OPEN_FAILED: cannot open '{}': {e}",
            file_path.display()
        )
    })?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total_bytes = 0u64;

    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("VSIX_READ_FAILED: error hashing file: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total_bytes = total_bytes.saturating_add(n as u64);
    }

    Ok((hex::encode(hasher.finalize()), total_bytes))
}

/// Validates a ZIP entry name against Zip Slip / Path Traversal attacks.
pub fn validate_zip_entry_path(
    raw_name: &str,
    enclosed: Option<PathBuf>,
) -> Result<PathBuf, String> {
    if raw_name.starts_with('/')
        || raw_name.starts_with('\\')
        || raw_name.contains("..")
        || raw_name.contains(':')
    {
        return Err(format!(
            "ZIP_SLIP_DETECTED: unsafe archive entry path '{raw_name}'"
        ));
    }
    enclosed.ok_or_else(|| format!("ZIP_SLIP_DETECTED: invalid enclosed path '{raw_name}'"))
}

fn is_script_entry(path_lower: &str) -> bool {
    path_lower.ends_with(".js")
        || path_lower.ends_with(".ts")
        || path_lower.ends_with(".mjs")
        || path_lower.ends_with(".cjs")
}

fn is_native_binary_entry(path_lower: &str) -> bool {
    path_lower.ends_with(".exe") || path_lower.ends_with(".dll") || path_lower.ends_with(".node")
}

fn is_manifest_entry(path_lower: &str) -> bool {
    path_lower == "extension/package.json" || path_lower == "package.json"
}

fn read_bounded_utf8<R: Read>(reader: R, limit: u64) -> Result<(String, u64), String> {
    let mut bytes = Vec::new();
    reader
        .take(limit.saturating_add(1))
        .read_to_end(&mut bytes)
        .map_err(|e| format!("VSIX_ENTRY_READ_FAILED: {e}"))?;
    if bytes.len() as u64 > limit {
        return Err(format!(
            "ZIP_BOMB_LIMIT_EXCEEDED: entry exceeds maximum allowed scan size ({limit} bytes)"
        ));
    }
    let len = bytes.len() as u64;
    Ok((String::from_utf8_lossy(&bytes).into_owned(), len))
}

struct ArchiveScanAccumulator {
    manifest_json: Option<String>,
    detected_sockets: BTreeSet<String>,
    detected_binaries: Vec<String>,
    requests_fs_escape: bool,
    scanned_files_count: usize,
    declared_uncompressed: u64,
    actual_read_bytes: u64,
}

impl ArchiveScanAccumulator {
    fn new() -> Self {
        Self {
            manifest_json: None,
            detected_sockets: BTreeSet::new(),
            detected_binaries: Vec::new(),
            requests_fs_escape: false,
            scanned_files_count: 0,
            declared_uncompressed: 0,
            actual_read_bytes: 0,
        }
    }

    fn record_declared_size(&mut self, size: u64) -> Result<(), String> {
        self.declared_uncompressed = self
            .declared_uncompressed
            .checked_add(size)
            .ok_or_else(|| "ZIP_BOMB_LIMIT_EXCEEDED: size overflow".to_string())?;
        if self.declared_uncompressed > MAX_VSIX_UNCOMPRESSED_BYTES {
            return Err(format!(
                "ZIP_BOMB_LIMIT_EXCEEDED: uncompressed archive exceeds {} bytes",
                MAX_VSIX_UNCOMPRESSED_BYTES
            ));
        }
        Ok(())
    }

    fn record_read_size(&mut self, bytes_read: u64) -> Result<(), String> {
        self.actual_read_bytes = self.actual_read_bytes.saturating_add(bytes_read);
        if self.actual_read_bytes > MAX_VSIX_UNCOMPRESSED_BYTES {
            return Err(format!(
                "ZIP_BOMB_LIMIT_EXCEEDED: actual decompressed bytes exceed {} bytes",
                MAX_VSIX_UNCOMPRESSED_BYTES
            ));
        }
        Ok(())
    }
}

fn scan_archive_entries(archive: &mut ZipArchive<File>) -> Result<ArchiveScanAccumulator, String> {
    let mut acc = ArchiveScanAccumulator::new();

    for idx in 0..archive.len() {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("VSIX_ARCHIVE_CORRUPT: cannot read entry #{idx}: {e}"))?;
        let raw_name = entry.name().to_string();
        let safe_path = validate_zip_entry_path(&raw_name, entry.enclosed_name())?;
        acc.record_declared_size(entry.size())?;

        if entry.is_dir() {
            continue;
        }

        let normalized = safe_path
            .to_string_lossy()
            .replace('\\', "/")
            .to_lowercase();
        if is_native_binary_entry(&normalized) {
            acc.detected_binaries.push(raw_name);
            continue;
        }

        if is_manifest_entry(&normalized) && acc.manifest_json.is_none() {
            let (content, read_len) = read_bounded_utf8(entry, MAX_SINGLE_SCAN_FILE_BYTES)?;
            acc.record_read_size(read_len)?;
            acc.manifest_json = Some(content);
            continue;
        }

        if is_script_entry(&normalized) {
            let (content, read_len) = read_bounded_utf8(entry, MAX_SINGLE_SCAN_FILE_BYTES)?;
            acc.record_read_size(read_len)?;
            acc.scanned_files_count += 1;
            let file_verdict = scan_code_for_network_calls(&content);
            acc.requests_fs_escape |= file_verdict.requests_filesystem_outside_sandbox;
            for pattern in file_verdict.detected_socket_patterns {
                if acc.detected_sockets.len() < MAX_FINDINGS_COLLECTED {
                    acc.detected_sockets
                        .insert(format!("{raw_name}: {pattern}"));
                }
            }
        }
    }

    Ok(acc)
}

fn map_manifest_category(manifest: &Value) -> String {
    let categories = manifest
        .get("categories")
        .and_then(|v| v.as_array())
        .into_iter()
        .flatten()
        .filter_map(|v| v.as_str())
        .map(|s| s.to_lowercase())
        .collect::<Vec<_>>();

    if categories.iter().any(|c| c.contains("theme")) {
        return "themes".to_string();
    }
    if categories
        .iter()
        .any(|c| c.contains("language") || c.contains("lsp") || c.contains("linter"))
    {
        return "lsp".to_string();
    }
    if categories
        .iter()
        .any(|c| c.contains("ai") || c.contains("skill"))
    {
        return "ai-skills".to_string();
    }
    "tools".to_string()
}

fn manifest_str_or<'a>(manifest: &'a Value, key: &str, default: &'a str) -> String {
    manifest
        .get(key)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(default)
        .to_string()
}

fn parse_manifest_metadata(
    manifest_raw: &str,
    sha256: String,
    file_size_bytes: u64,
    verdict: &ShieldAuditVerdict,
) -> Result<ExtensionPackageMetadata, String> {
    let manifest: Value = serde_json::from_str(manifest_raw)
        .map_err(|e| format!("INVALID_VSIX_MANIFEST: malformed package.json: {e}"))?;

    let name = manifest_str_or(&manifest, "name", "");
    if name.is_empty() {
        return Err("INVALID_VSIX_MANIFEST: missing required 'name' field".to_string());
    }
    let publisher = manifest
        .get("publisher")
        .or_else(|| manifest.get("author"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("local")
        .to_string();
    let identifier = format!("{publisher}.{name}");
    let status = if verdict.is_clean {
        ExtensionStatus::AwaitingApproval
    } else {
        ExtensionStatus::BlockedByShield
    };

    Ok(ExtensionPackageMetadata {
        id: identifier.clone(),
        identifier,
        display_name: manifest_str_or(&manifest, "displayName", &name),
        name,
        version: manifest_str_or(&manifest, "version", "0.0.0"),
        description: manifest_str_or(&manifest, "description", ""),
        author: publisher,
        category: map_manifest_category(&manifest),
        entry_point: manifest
            .get("main")
            .and_then(|v| v.as_str())
            .map(String::from),
        install_path: String::new(),
        status,
        is_enabled: false,
        is_shield_verified: verdict.is_clean,
        package_sha256: sha256,
        pre_install_checkpoint_id: None,
        manifest_json: manifest_raw.to_string(),
        file_size_bytes,
        created_at: String::new(),
        updated_at: String::new(),
    })
}

/// Performs a full in-memory Air-Gapped Shield Audit of a `.vsix` package without writing to disk.
pub fn audit_vsix_file(file_path: &Path) -> Result<ExtensionAuditResult, String> {
    let start = Instant::now();
    if !file_path.exists() || !file_path.is_file() {
        return Err(format!(
            "VSIX_NOT_FOUND: file '{}' does not exist",
            file_path.display()
        ));
    }

    let (sha256, file_size_bytes) = compute_file_sha256(file_path)?;
    let file = File::open(file_path).map_err(|e| {
        format!(
            "VSIX_OPEN_FAILED: cannot open '{}': {e}",
            file_path.display()
        )
    })?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| format!("VSIX_INVALID_ARCHIVE: not a valid ZIP/VSIX archive: {e}"))?;

    let acc = scan_archive_entries(&mut archive)?;
    let manifest_raw = acc.manifest_json.ok_or_else(|| {
        "INVALID_VSIX_MANIFEST: archive does not contain extension/package.json".to_string()
    })?;

    let has_network = !acc.detected_sockets.is_empty();
    let contains_binaries = !acc.detected_binaries.is_empty();
    let verdict_code = if has_network {
        "BLOCKED"
    } else if contains_binaries || acc.requests_fs_escape {
        "WARNING"
    } else {
        "CLEAN"
    };

    let verdict = ShieldAuditVerdict {
        is_clean: !has_network,
        has_network_sockets: has_network,
        detected_socket_patterns: acc.detected_sockets.into_iter().collect(),
        requests_filesystem_outside_sandbox: acc.requests_fs_escape,
        contains_native_binaries: contains_binaries,
        detected_binaries: acc.detected_binaries,
        verdict_code: verdict_code.to_string(),
        scanned_files_count: acc.scanned_files_count,
        audit_elapsed_ms: start.elapsed().as_millis() as u64,
    };

    let metadata = parse_manifest_metadata(&manifest_raw, sha256, file_size_bytes, &verdict)?;
    Ok(ExtensionAuditResult { metadata, verdict })
}
