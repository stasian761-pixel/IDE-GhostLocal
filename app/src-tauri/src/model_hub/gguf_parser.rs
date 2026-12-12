use byteorder::{LittleEndian, ReadBytesExt};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::io::{self, BufReader, Read};
use std::path::Path;
use std::time::Instant;

use crate::hardware::vram_calculator::{
    ModelArchitectureSpecs, VramCalculationInput, VramCalculator,
};
use crate::model_hub::sha256_verifier::validate_path_no_traversal;
use crate::storage::DatabaseManager;

/// GGUF binary magic header: ASCII "GGUF" in little-endian.
pub const GGUF_MAGIC: u32 = 0x4655_4747;
/// Safety limit on KV metadata entries to prevent OOM on corrupted files.
pub const MAX_GGUF_KV_COUNT: u64 = 4096;
/// Safety limit on a single GGUF metadata key length (bytes).
pub const MAX_GGUF_KEY_BYTES: u64 = 1024;
/// Safety limit on a single GGUF string value length (bytes).
pub const MAX_GGUF_STRING_BYTES: u64 = 1024 * 1024;
/// Safety limit on array element count (supports large vocabularies up to 1M tokens).
pub const MAX_GGUF_ARRAY_LEN: u64 = 1_000_000;
/// Safety limit on nested GGUF array depth to prevent stack overflow DoS.
pub const MAX_GGUF_ARRAY_DEPTH: u8 = 8;
/// Total cumulative bytes allowed to skip across arrays/unneeded strings.
pub const MAX_TOTAL_SKIP_BYTES: u64 = 64 * 1024 * 1024;

const DEFAULT_RX580_VRAM_MB: u32 = 8192;
const USABLE_VRAM_1080P_MB: u32 = 7300;
const USABLE_VRAM_4K_MB: u32 = 6900;
const DEFAULT_XEON_CPU_THREADS: u32 = 10;

const UPSERT_MODEL_REGISTRY_SQL: &str = "INSERT INTO model_registry (
        id, model_name, gguf_path, parameter_size, quantization,
        context_length, n_gpu_layers, is_active,
        file_size_bytes, architecture, block_count, vram_usage_mb,
        created_at, updated_at, deleted_at
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, ?11, datetime('now'), datetime('now'), NULL)
    ON CONFLICT(id) DO UPDATE SET
        model_name = excluded.model_name,
        gguf_path = excluded.gguf_path,
        parameter_size = excluded.parameter_size,
        quantization = excluded.quantization,
        context_length = excluded.context_length,
        n_gpu_layers = excluded.n_gpu_layers,
        file_size_bytes = excluded.file_size_bytes,
        architecture = excluded.architecture,
        block_count = excluded.block_count,
        vram_usage_mb = excluded.vram_usage_mb,
        updated_at = datetime('now'),
        deleted_at = NULL";

/// Parsed GGUF v2/v3 header metadata extracted without loading model tensors.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GgufHeaderMetadata {
    pub magic: u32,
    pub version: u32,
    pub tensor_count: u64,
    pub metadata_kv_count: u64,
    pub architecture: String,
    pub model_name: String,
    pub block_count: u32,
    pub context_length: u32,
    pub embedding_length: u32,
    pub feed_forward_length: u32,
    pub head_count: u32,
    pub head_count_kv: u32,
    pub file_size_bytes: u64,
    pub quantization_type: String,
    pub parse_elapsed_ms: u64,
}

/// VRAM fit calculation result tailored for GGUF model cards (reuses `VramCalculator`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GgufVramFitDto {
    pub total_vram_mb: u32,
    pub usable_vram_mb: u32,
    pub system_headroom_mb: u32,
    pub weights_vram_mb: u32,
    pub kv_cache_vram_mb: u32,
    pub estimated_total_used_mb: u32,
    pub fit_category: String,
    pub recommended_ngl: u32,
    pub recommended_cpu_threads: u32,
    pub estimated_tokens_sec: f32,
}

/// DTO returned after importing a local `.gguf` file into `model_registry`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedGgufModelDto {
    pub model_id: String,
    pub model_name: String,
    pub gguf_path: String,
    pub metadata: GgufHeaderMetadata,
    pub vram_fit: GgufVramFitDto,
}

#[derive(Default)]
struct KvAccumulator {
    architecture: String,
    model_name: String,
    file_type: Option<u32>,
    numeric_fields: HashMap<String, u32>,
    skipped_bytes: u64,
}

/// Maps GGUF `general.file_type` enum code to a human-readable quantization string.
pub fn map_gguf_file_type(file_type: u32) -> &'static str {
    match file_type {
        0 => "F32",
        1 => "F16",
        2 => "Q4_0",
        3 => "Q4_1",
        7 => "Q8_0",
        8 => "Q5_0",
        9 => "Q5_1",
        10 => "Q2_K",
        11 => "Q3_K_S",
        12 => "Q3_K_M",
        13 => "Q3_K_L",
        14 => "Q4_K_S",
        15 => "Q4_K_M",
        16 => "Q5_K_S",
        17 => "Q5_K_M",
        18 => "Q6_K",
        32 => "BF16",
        _ => "UNKNOWN",
    }
}

fn scalar_type_size(val_type: u32) -> Option<u64> {
    match val_type {
        0 | 1 | 7 => Some(1),
        2 | 3 => Some(2),
        4..=6 => Some(4),
        10..=12 => Some(8),
        _ => None,
    }
}

fn charge_skipped_bytes(skipped_total: &mut u64, bytes: u64) -> Result<(), String> {
    let next_total = skipped_total
        .checked_add(bytes)
        .ok_or_else(|| "GGUF_SKIP_OVERFLOW".to_string())?;
    if next_total > MAX_TOTAL_SKIP_BYTES {
        return Err("GGUF_METADATA_TOO_LARGE".to_string());
    }
    *skipped_total = next_total;
    Ok(())
}

fn skip_exact_bytes<R: Read>(
    reader: &mut R,
    len: u64,
    skipped_total: &mut u64,
) -> Result<(), String> {
    charge_skipped_bytes(skipped_total, len)?;
    let copied = io::copy(&mut reader.take(len), &mut io::sink())
        .map_err(|e| format!("GGUF_IO_ERROR: {e}"))?;
    if copied != len {
        return Err("GGUF_UNEXPECTED_EOF".to_string());
    }
    Ok(())
}

fn read_gguf_string<R: Read>(reader: &mut R, max_len: u64) -> Result<String, String> {
    let len = reader
        .read_u64::<LittleEndian>()
        .map_err(|e| format!("GGUF_UNEXPECTED_EOF: {e}"))?;
    if len > max_len {
        return Err(format!("GGUF_STRING_TOO_LARGE: {len}"));
    }
    let mut buf = vec![0u8; len as usize];
    reader
        .read_exact(&mut buf)
        .map_err(|e| format!("GGUF_UNEXPECTED_EOF: {e}"))?;
    String::from_utf8(buf).map_err(|_| "GGUF_INVALID_UTF8".to_string())
}

fn skip_gguf_string<R: Read>(reader: &mut R, skipped_total: &mut u64) -> Result<(), String> {
    charge_skipped_bytes(skipped_total, 8)?;
    let len = reader
        .read_u64::<LittleEndian>()
        .map_err(|e| format!("GGUF_UNEXPECTED_EOF: {e}"))?;
    if len > MAX_GGUF_STRING_BYTES {
        return Err(format!("GGUF_STRING_TOO_LARGE: {len}"));
    }
    skip_exact_bytes(reader, len, skipped_total)
}

fn skip_gguf_array<R: Read>(
    reader: &mut R,
    skipped_total: &mut u64,
    depth: u8,
) -> Result<(), String> {
    if depth >= MAX_GGUF_ARRAY_DEPTH {
        return Err("GGUF_ARRAY_DEPTH_EXCEEDED".to_string());
    }
    charge_skipped_bytes(skipped_total, 12)?;
    let elem_type = reader
        .read_u32::<LittleEndian>()
        .map_err(|e| format!("GGUF_UNEXPECTED_EOF: {e}"))?;
    let count = reader
        .read_u64::<LittleEndian>()
        .map_err(|e| format!("GGUF_UNEXPECTED_EOF: {e}"))?;
    if count > MAX_GGUF_ARRAY_LEN {
        return Err(format!("GGUF_ARRAY_TOO_LARGE: {count}"));
    }

    if let Some(elem_size) = scalar_type_size(elem_type) {
        let total_bytes = count
            .checked_mul(elem_size)
            .ok_or_else(|| "GGUF_ARRAY_SIZE_OVERFLOW".to_string())?;
        return skip_exact_bytes(reader, total_bytes, skipped_total);
    }

    match elem_type {
        8 => {
            for _ in 0..count {
                skip_gguf_string(reader, skipped_total)?;
            }
            Ok(())
        }
        9 => {
            for _ in 0..count {
                skip_gguf_array(reader, skipped_total, depth + 1)?;
            }
            Ok(())
        }
        _ => Err(format!("UNSUPPORTED_GGUF_ARRAY_TYPE: {elem_type}")),
    }
}

enum IntReadOutcome {
    Value(u32),
    OutOfRange,
    NotInteger,
}

fn read_u32_compatible<R: Read>(reader: &mut R, val_type: u32) -> Result<IntReadOutcome, String> {
    match val_type {
        0 => Ok(IntReadOutcome::Value(
            reader.read_u8().map_err(|e| format!("GGUF_EOF: {e}"))? as u32,
        )),
        1 => {
            let v = reader.read_i8().map_err(|e| format!("GGUF_EOF: {e}"))?;
            Ok(u32::try_from(v).map_or(IntReadOutcome::OutOfRange, IntReadOutcome::Value))
        }
        2 => Ok(IntReadOutcome::Value(
            reader
                .read_u16::<LittleEndian>()
                .map_err(|e| format!("GGUF_EOF: {e}"))? as u32,
        )),
        3 => {
            let v = reader
                .read_i16::<LittleEndian>()
                .map_err(|e| format!("GGUF_EOF: {e}"))?;
            Ok(u32::try_from(v).map_or(IntReadOutcome::OutOfRange, IntReadOutcome::Value))
        }
        4 => Ok(IntReadOutcome::Value(
            reader
                .read_u32::<LittleEndian>()
                .map_err(|e| format!("GGUF_EOF: {e}"))?,
        )),
        5 => {
            let v = reader
                .read_i32::<LittleEndian>()
                .map_err(|e| format!("GGUF_EOF: {e}"))?;
            Ok(u32::try_from(v).map_or(IntReadOutcome::OutOfRange, IntReadOutcome::Value))
        }
        10 => {
            let v = reader
                .read_u64::<LittleEndian>()
                .map_err(|e| format!("GGUF_EOF: {e}"))?;
            Ok(u32::try_from(v).map_or(IntReadOutcome::OutOfRange, IntReadOutcome::Value))
        }
        11 => {
            let v = reader
                .read_i64::<LittleEndian>()
                .map_err(|e| format!("GGUF_EOF: {e}"))?;
            Ok(u32::try_from(v).map_or(IntReadOutcome::OutOfRange, IntReadOutcome::Value))
        }
        _ => Ok(IntReadOutcome::NotInteger),
    }
}

fn is_tracked_numeric_key(key: &str) -> bool {
    key == "general.file_type"
        || key.ends_with(".block_count")
        || key.ends_with(".context_length")
        || key.ends_with(".embedding_length")
        || key.ends_with(".feed_forward_length")
        || key.ends_with(".attention.head_count")
        || key.ends_with(".attention.head_count_kv")
}

fn read_and_record_kv<R: Read>(reader: &mut R, acc: &mut KvAccumulator) -> Result<(), String> {
    let key = read_gguf_string(reader, MAX_GGUF_KEY_BYTES)?;
    let val_type = reader
        .read_u32::<LittleEndian>()
        .map_err(|e| format!("GGUF_UNEXPECTED_EOF: {e}"))?;

    if val_type == 8 {
        if key == "general.architecture" {
            acc.architecture = read_gguf_string(reader, MAX_GGUF_STRING_BYTES)?;
        } else if key == "general.name" {
            acc.model_name = read_gguf_string(reader, MAX_GGUF_STRING_BYTES)?;
        } else {
            skip_gguf_string(reader, &mut acc.skipped_bytes)?;
        }
        return Ok(());
    }

    if val_type == 9 {
        return skip_gguf_array(reader, &mut acc.skipped_bytes, 0);
    }

    if is_tracked_numeric_key(&key) {
        match read_u32_compatible(reader, val_type)? {
            IntReadOutcome::Value(val) => {
                if key == "general.file_type" {
                    acc.file_type = Some(val);
                } else {
                    acc.numeric_fields.insert(key, val);
                }
                return Ok(());
            }
            IntReadOutcome::OutOfRange => return Ok(()),
            IntReadOutcome::NotInteger => {}
        }
    }

    let size = scalar_type_size(val_type)
        .ok_or_else(|| format!("UNSUPPORTED_GGUF_VALUE_TYPE: {val_type}"))?;
    skip_exact_bytes(reader, size, &mut acc.skipped_bytes)
}

struct GgufPreamble {
    magic: u32,
    version: u32,
    tensor_count: u64,
    metadata_kv_count: u64,
}

fn read_gguf_preamble<R: Read>(reader: &mut R) -> Result<GgufPreamble, String> {
    let magic = reader
        .read_u32::<LittleEndian>()
        .map_err(|_| "INVALID_GGUF_MAGIC".to_string())?;
    if magic != GGUF_MAGIC {
        return Err("INVALID_GGUF_MAGIC".to_string());
    }

    let version = reader
        .read_u32::<LittleEndian>()
        .map_err(|_| "UNSUPPORTED_GGUF_VERSION".to_string())?;
    if version != 2 && version != 3 {
        return Err("UNSUPPORTED_GGUF_VERSION".to_string());
    }

    let tensor_count = reader
        .read_u64::<LittleEndian>()
        .map_err(|e| format!("GGUF_UNEXPECTED_EOF: {e}"))?;
    let metadata_kv_count = reader
        .read_u64::<LittleEndian>()
        .map_err(|e| format!("GGUF_UNEXPECTED_EOF: {e}"))?;
    if metadata_kv_count > MAX_GGUF_KV_COUNT {
        return Err(format!("GGUF_KV_COUNT_EXCEEDED: {metadata_kv_count}"));
    }

    Ok(GgufPreamble {
        magic,
        version,
        tensor_count,
        metadata_kv_count,
    })
}

fn lookup_arch_field(fields: &HashMap<String, u32>, arch: &str, suffix: &str) -> u32 {
    if !arch.is_empty() {
        let exact = format!("{arch}.{suffix}");
        if let Some(&val) = fields.get(&exact) {
            return val;
        }
    }
    let dot_suffix = format!(".{suffix}");
    fields
        .iter()
        .find(|(k, _)| k.ends_with(&dot_suffix))
        .map(|(_, &v)| v)
        .unwrap_or(0)
}

/// Parses a GGUF v2/v3 header from any `Read` stream and stops immediately after the KV section.
pub fn parse_gguf_reader<R: Read>(
    reader: &mut R,
    file_size_bytes: u64,
) -> Result<GgufHeaderMetadata, String> {
    let started = Instant::now();
    let preamble = read_gguf_preamble(reader)?;

    let mut acc = KvAccumulator::default();
    for _ in 0..preamble.metadata_kv_count {
        read_and_record_kv(reader, &mut acc)?;
    }

    let arch = acc.architecture;
    let quantization_type = acc
        .file_type
        .map(|ft| map_gguf_file_type(ft).to_string())
        .unwrap_or_else(|| "UNKNOWN".to_string());

    Ok(GgufHeaderMetadata {
        magic: preamble.magic,
        version: preamble.version,
        tensor_count: preamble.tensor_count,
        metadata_kv_count: preamble.metadata_kv_count,
        block_count: lookup_arch_field(&acc.numeric_fields, &arch, "block_count"),
        context_length: lookup_arch_field(&acc.numeric_fields, &arch, "context_length"),
        embedding_length: lookup_arch_field(&acc.numeric_fields, &arch, "embedding_length"),
        feed_forward_length: lookup_arch_field(&acc.numeric_fields, &arch, "feed_forward_length"),
        head_count: lookup_arch_field(&acc.numeric_fields, &arch, "attention.head_count"),
        head_count_kv: lookup_arch_field(&acc.numeric_fields, &arch, "attention.head_count_kv"),
        architecture: arch,
        model_name: acc.model_name,
        file_size_bytes,
        quantization_type,
        parse_elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

/// Validates path safety and `.gguf` extension, then parses GGUF header metadata without loading tensors.
pub fn parse_gguf_file(file_path: &Path) -> Result<GgufHeaderMetadata, String> {
    validate_path_no_traversal(file_path)?;

    let is_gguf = file_path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("gguf"));
    if !is_gguf {
        return Err("INVALID_FILE_EXTENSION: ожидается файл с расширением .gguf".to_string());
    }
    if !file_path.is_file() {
        return Err(format!(
            "NOT_A_FILE: путь '{}' не является существующим файлом",
            file_path.display()
        ));
    }

    let file = File::open(file_path).map_err(|e| {
        format!(
            "Не удалось открыть GGUF файл '{}': {e}",
            file_path.display()
        )
    })?;
    let file_size_bytes = file
        .metadata()
        .map_err(|e| format!("Не удалось прочитать метаданные файла: {e}"))?
        .len();

    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut meta = parse_gguf_reader(&mut reader, file_size_bytes)?;

    if meta.model_name.trim().is_empty() {
        meta.model_name = file_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("local-gguf-model")
            .to_string();
    }

    Ok(meta)
}

fn build_model_specs(meta: &GgufHeaderMetadata) -> ModelArchitectureSpecs {
    let total_layers = meta.block_count.max(1);
    let hidden_size = if meta.embedding_length > 0 {
        meta.embedding_length
    } else {
        4096
    };
    let num_attention_heads = if meta.head_count > 0 {
        meta.head_count
    } else {
        32
    };
    let num_kv_heads = if meta.head_count_kv > 0 {
        meta.head_count_kv
    } else {
        num_attention_heads
    };
    let weight_size_mb = (meta.file_size_bytes / (1024 * 1024)).max(1);

    ModelArchitectureSpecs {
        name: if meta.model_name.is_empty() {
            meta.architecture.clone()
        } else {
            meta.model_name.clone()
        },
        total_layers,
        hidden_size,
        num_attention_heads,
        num_kv_heads,
        weight_size_mb,
    }
}

fn find_safe_hybrid_ngl(
    specs: &ModelArchitectureSpecs,
    context_size: u32,
    usable_vram_mb: u32,
    initial_ngl: u32,
) -> u32 {
    let mut ngl = initial_ngl.min(specs.total_layers);
    while ngl > 0 {
        let calc = VramCalculator::calculate(&VramCalculationInput {
            model_specs: specs.clone(),
            offloaded_layers: ngl,
            context_size,
            kv_cache_quant: "q8_0".to_string(),
            total_vram_mb: DEFAULT_RX580_VRAM_MB as u64,
        });
        if calc.total_estimated_vram_mb <= usable_vram_mb as u64 {
            return ngl;
        }
        ngl -= 1;
    }
    0
}

fn build_gpu_full_fit(
    specs: &ModelArchitectureSpecs,
    full_calc: &crate::hardware::vram_calculator::VramCalculationResult,
    usable_vram_mb: u32,
    system_headroom_mb: u32,
) -> GgufVramFitDto {
    let tps = (132_000.0 / specs.weight_size_mb.max(500) as f32).clamp(15.0, 80.0);
    GgufVramFitDto {
        total_vram_mb: DEFAULT_RX580_VRAM_MB,
        usable_vram_mb,
        system_headroom_mb,
        weights_vram_mb: full_calc.weights_vram_mb as u32,
        kv_cache_vram_mb: full_calc.kv_cache_vram_mb as u32,
        estimated_total_used_mb: full_calc.total_estimated_vram_mb as u32,
        fit_category: "gpuFull".to_string(),
        recommended_ngl: specs.total_layers,
        recommended_cpu_threads: DEFAULT_XEON_CPU_THREADS,
        estimated_tokens_sec: (tps * 10.0).round() / 10.0,
    }
}

fn build_hybrid_or_oom_fit(
    specs: &ModelArchitectureSpecs,
    context_size: u32,
    usable_vram_mb: u32,
    system_headroom_mb: u32,
    initial_ngl: u32,
) -> GgufVramFitDto {
    let hybrid_ngl = find_safe_hybrid_ngl(specs, context_size, usable_vram_mb, initial_ngl);
    let hybrid_calc = VramCalculator::calculate(&VramCalculationInput {
        model_specs: specs.clone(),
        offloaded_layers: hybrid_ngl,
        context_size,
        kv_cache_quant: "q8_0".to_string(),
        total_vram_mb: DEFAULT_RX580_VRAM_MB as u64,
    });

    let (fit_category, estimated_tokens_sec) = if hybrid_ngl > 0 {
        let ratio = hybrid_ngl as f32 / specs.total_layers.max(1) as f32;
        (
            "hybrid".to_string(),
            ((ratio * 10.0).clamp(2.5, 14.0) * 10.0).round() / 10.0,
        )
    } else {
        ("oomHazard".to_string(), 1.5)
    };

    GgufVramFitDto {
        total_vram_mb: DEFAULT_RX580_VRAM_MB,
        usable_vram_mb,
        system_headroom_mb,
        weights_vram_mb: hybrid_calc.weights_vram_mb as u32,
        kv_cache_vram_mb: hybrid_calc.kv_cache_vram_mb as u32,
        estimated_total_used_mb: hybrid_calc.total_estimated_vram_mb as u32,
        fit_category,
        recommended_ngl: hybrid_ngl,
        recommended_cpu_threads: DEFAULT_XEON_CPU_THREADS,
        estimated_tokens_sec,
    }
}

/// Calculates VRAM Fit for a parsed GGUF header by reusing `VramCalculator::calculate`.
pub fn calculate_gguf_vram_fit(
    meta: &GgufHeaderMetadata,
    target_context_tokens: Option<u32>,
    display_resolution: Option<&str>,
) -> GgufVramFitDto {
    let specs = build_model_specs(meta);
    let context_size = target_context_tokens.unwrap_or_else(|| {
        if meta.context_length > 0 {
            meta.context_length.clamp(2048, 16384)
        } else {
            8192
        }
    });
    let usable_vram_mb = match display_resolution {
        Some(res) if res.eq_ignore_ascii_case("4k") => USABLE_VRAM_4K_MB,
        _ => USABLE_VRAM_1080P_MB,
    };
    let system_headroom_mb = DEFAULT_RX580_VRAM_MB.saturating_sub(usable_vram_mb);

    let full_calc = VramCalculator::calculate(&VramCalculationInput {
        model_specs: specs.clone(),
        offloaded_layers: specs.total_layers,
        context_size,
        kv_cache_quant: "q8_0".to_string(),
        total_vram_mb: DEFAULT_RX580_VRAM_MB as u64,
    });

    if full_calc.total_estimated_vram_mb <= usable_vram_mb as u64 {
        return build_gpu_full_fit(&specs, &full_calc, usable_vram_mb, system_headroom_mb);
    }

    build_hybrid_or_oom_fit(
        &specs,
        context_size,
        usable_vram_mb,
        system_headroom_mb,
        full_calc.recommended_layers,
    )
}

fn infer_parameter_size_label(meta: &GgufHeaderMetadata) -> String {
    let mb = meta.file_size_bytes / (1024 * 1024);
    if mb < 2500 {
        "1.5B".to_string()
    } else if mb < 6500 {
        "7B".to_string()
    } else if mb < 12000 {
        "14B".to_string()
    } else {
        "32B+".to_string()
    }
}

fn upsert_model_registry_row(
    tx: &rusqlite::Transaction<'_>,
    model_id: &str,
    gguf_path: &str,
    metadata: &GgufHeaderMetadata,
    vram_fit: &GgufVramFitDto,
) -> Result<(), String> {
    let parameter_size = infer_parameter_size_label(metadata);
    let context_length = if metadata.context_length > 0 {
        metadata.context_length
    } else {
        8192
    };

    tx.execute(
        UPSERT_MODEL_REGISTRY_SQL,
        rusqlite::params![
            model_id,
            &metadata.model_name,
            gguf_path,
            &parameter_size,
            &metadata.quantization_type,
            context_length as i64,
            vram_fit.recommended_ngl as i64,
            metadata.file_size_bytes as i64,
            &metadata.architecture,
            metadata.block_count as i64,
            vram_fit.estimated_total_used_mb as i64,
        ],
    )
    .map_err(|e| format!("Ошибка записи модели в model_registry: {e}"))?;
    Ok(())
}

/// Parses a local GGUF file header (<20 ms), computes VRAM Fit, and atomically upserts `model_registry`.
pub fn import_local_gguf_model(
    db: &DatabaseManager,
    file_path: &Path,
) -> Result<ImportedGgufModelDto, String> {
    let metadata = parse_gguf_file(file_path)?;
    let vram_fit = calculate_gguf_vram_fit(&metadata, None, None);
    let gguf_path = file_path.to_string_lossy().to_string();

    let mut conn = db
        .get_global_conn()
        .map_err(|e| format!("Ошибка подключения к глобальной БД: {e}"))?;
    let tx = conn
        .transaction()
        .map_err(|e| format!("Не удалось открыть транзакцию импорта модели: {e}"))?;

    let existing_id: Option<String> = tx
        .query_row(
            "SELECT id FROM model_registry WHERE gguf_path = ?1 COLLATE NOCASE AND deleted_at IS NULL LIMIT 1",
            rusqlite::params![&gguf_path],
            |row| row.get(0),
        )
        .ok();
    let model_id = existing_id.unwrap_or_else(|| format!("local-{}", uuid::Uuid::new_v4()));

    upsert_model_registry_row(&tx, &model_id, &gguf_path, &metadata, &vram_fit)?;
    tx.commit()
        .map_err(|e| format!("Ошибка фиксации транзакции импорта модели: {e}"))?;

    Ok(ImportedGgufModelDto {
        model_id,
        model_name: metadata.model_name.clone(),
        gguf_path,
        metadata,
        vram_fit,
    })
}
