use byteorder::{LittleEndian, WriteBytesExt};
use std::io::{Cursor, Write};
use std::path::Path;

use crate::model_hub::gguf_parser::{
    calculate_gguf_vram_fit, import_local_gguf_model, parse_gguf_file, parse_gguf_reader,
    GgufHeaderMetadata, GGUF_MAGIC, MAX_GGUF_ARRAY_DEPTH, MAX_GGUF_KV_COUNT,
};
use crate::storage::DatabaseManager;

fn write_gguf_str(buf: &mut Vec<u8>, s: &str) {
    buf.write_u64::<LittleEndian>(s.len() as u64).unwrap();
    buf.write_all(s.as_bytes()).unwrap();
}

fn write_kv_string(buf: &mut Vec<u8>, key: &str, value: &str) {
    write_gguf_str(buf, key);
    buf.write_u32::<LittleEndian>(8).unwrap(); // STRING
    write_gguf_str(buf, value);
}

fn write_kv_u32(buf: &mut Vec<u8>, key: &str, value: u32) {
    write_gguf_str(buf, key);
    buf.write_u32::<LittleEndian>(4).unwrap(); // UINT32
    buf.write_u32::<LittleEndian>(value).unwrap();
}

fn write_kv_f32_array(buf: &mut Vec<u8>, key: &str, values: &[f32]) {
    write_gguf_str(buf, key);
    buf.write_u32::<LittleEndian>(9).unwrap(); // ARRAY
    buf.write_u32::<LittleEndian>(6).unwrap(); // FLOAT32
    buf.write_u64::<LittleEndian>(values.len() as u64).unwrap();
    for &v in values {
        buf.write_f32::<LittleEndian>(v).unwrap();
    }
}

fn write_kv_string_array(buf: &mut Vec<u8>, key: &str, values: &[&str]) {
    write_gguf_str(buf, key);
    buf.write_u32::<LittleEndian>(9).unwrap(); // ARRAY
    buf.write_u32::<LittleEndian>(8).unwrap(); // STRING
    buf.write_u64::<LittleEndian>(values.len() as u64).unwrap();
    for &s in values {
        write_gguf_str(buf, s);
    }
}

fn build_mock_qwen2_gguf_v3(with_arrays: bool) -> (Vec<u8>, usize) {
    let mut buf = Vec::new();
    buf.write_u32::<LittleEndian>(GGUF_MAGIC).unwrap();
    buf.write_u32::<LittleEndian>(3).unwrap(); // v3
    buf.write_u64::<LittleEndian>(339).unwrap(); // tensor_count
    let kv_count = if with_arrays { 11 } else { 9 };
    buf.write_u64::<LittleEndian>(kv_count).unwrap();

    write_kv_string(&mut buf, "general.architecture", "qwen2");
    write_kv_string(&mut buf, "general.name", "Qwen2.5-Coder-7B-Instruct");
    write_kv_u32(&mut buf, "general.file_type", 15); // Q4_K_M
    write_kv_u32(&mut buf, "qwen2.block_count", 28);
    write_kv_u32(&mut buf, "qwen2.context_length", 16384);
    write_kv_u32(&mut buf, "qwen2.embedding_length", 3584);
    write_kv_u32(&mut buf, "qwen2.feed_forward_length", 18944);
    write_kv_u32(&mut buf, "qwen2.attention.head_count", 28);
    write_kv_u32(&mut buf, "qwen2.attention.head_count_kv", 4);

    if with_arrays {
        write_kv_string_array(&mut buf, "tokenizer.ggml.tokens", &["<s>", "fn", "main"]);
        write_kv_f32_array(&mut buf, "tokenizer.ggml.scores", &[0.0, -1.5, -2.25]);
    }

    let kv_end_offset = buf.len();
    // Append fake tensor block bytes that MUST NOT be read by the header parser
    buf.extend_from_slice(&[0xDE, 0xAD, 0xBE, 0xEF, 0xAA, 0xBB, 0xCC, 0xDD]);
    (buf, kv_end_offset)
}

#[test]
fn test_parse_gguf_v3_header_valid_bytes() {
    let (bytes, kv_end_offset) = build_mock_qwen2_gguf_v3(false);
    let mut cursor = Cursor::new(&bytes);
    let fake_file_size = 4_400 * 1024 * 1024_u64;

    let meta = parse_gguf_reader(&mut cursor, fake_file_size).unwrap();

    assert_eq!(meta.magic, GGUF_MAGIC);
    assert_eq!(meta.version, 3);
    assert_eq!(meta.tensor_count, 339);
    assert_eq!(meta.metadata_kv_count, 9);
    assert_eq!(meta.architecture, "qwen2");
    assert_eq!(meta.model_name, "Qwen2.5-Coder-7B-Instruct");
    assert_eq!(meta.quantization_type, "Q4_K_M");
    assert_eq!(meta.block_count, 28);
    assert_eq!(meta.context_length, 16384);
    assert_eq!(meta.embedding_length, 3584);
    assert_eq!(meta.feed_forward_length, 18944);
    assert_eq!(meta.head_count, 28);
    assert_eq!(meta.head_count_kv, 4);
    assert_eq!(meta.file_size_bytes, fake_file_size);
    assert!(meta.parse_elapsed_ms < 20);
    // Verify parser stopped strictly after KV section without touching tensor bytes
    assert_eq!(cursor.position() as usize, kv_end_offset);
}

#[test]
fn test_parse_gguf_invalid_magic_and_version_fails() {
    let bad_magic = vec![0x00, 0x01, 0x02, 0x03, 0x03, 0x00, 0x00, 0x00];
    let mut cursor = Cursor::new(&bad_magic);
    let err = parse_gguf_reader(&mut cursor, 8).unwrap_err();
    assert_eq!(err, "INVALID_GGUF_MAGIC");

    let mut bad_version = Vec::new();
    bad_version.write_u32::<LittleEndian>(GGUF_MAGIC).unwrap();
    bad_version.write_u32::<LittleEndian>(99).unwrap();
    let mut cursor_v = Cursor::new(&bad_version);
    let err_v = parse_gguf_reader(&mut cursor_v, 8).unwrap_err();
    assert_eq!(err_v, "UNSUPPORTED_GGUF_VERSION");
}

#[test]
fn test_parse_gguf_skips_arrays_and_rejects_oversized_kv_count() {
    // 1. Valid header with string & float32 arrays is parsed cleanly
    let (bytes, kv_end_offset) = build_mock_qwen2_gguf_v3(true);
    let mut cursor = Cursor::new(&bytes);
    let meta = parse_gguf_reader(&mut cursor, bytes.len() as u64).unwrap();
    assert_eq!(meta.architecture, "qwen2");
    assert_eq!(meta.block_count, 28);
    assert_eq!(cursor.position() as usize, kv_end_offset);

    // 2. Oversized KV count is rejected immediately without allocating memory
    let mut oversized = Vec::new();
    oversized.write_u32::<LittleEndian>(GGUF_MAGIC).unwrap();
    oversized.write_u32::<LittleEndian>(3).unwrap();
    oversized.write_u64::<LittleEndian>(10).unwrap();
    oversized
        .write_u64::<LittleEndian>(MAX_GGUF_KV_COUNT + 1)
        .unwrap();
    let mut cursor_ov = Cursor::new(&oversized);
    let err = parse_gguf_reader(&mut cursor_ov, 24).unwrap_err();
    assert!(err.starts_with("GGUF_KV_COUNT_EXCEEDED"));
}

#[test]
fn test_calculate_gguf_vram_fit_rx580_full_and_hybrid() {
    let meta_7b = GgufHeaderMetadata {
        magic: GGUF_MAGIC,
        version: 3,
        tensor_count: 339,
        metadata_kv_count: 9,
        architecture: "qwen2".to_string(),
        model_name: "Qwen2.5-Coder-7B".to_string(),
        block_count: 28,
        context_length: 16384,
        embedding_length: 3584,
        feed_forward_length: 18944,
        head_count: 28,
        head_count_kv: 4,
        file_size_bytes: 4_400 * 1024 * 1024,
        quantization_type: "Q4_K_M".to_string(),
        parse_elapsed_ms: 1,
    };

    let fit_7b = calculate_gguf_vram_fit(&meta_7b, Some(16384), Some("1080p"));
    assert_eq!(fit_7b.fit_category, "gpuFull");
    assert_eq!(fit_7b.recommended_ngl, 28);
    assert_eq!(fit_7b.usable_vram_mb, 7300);
    assert!(fit_7b.estimated_total_used_mb <= 7300);
    assert!(fit_7b.estimated_tokens_sec >= 25.0);

    let meta_14b = GgufHeaderMetadata {
        magic: GGUF_MAGIC,
        version: 3,
        tensor_count: 579,
        metadata_kv_count: 9,
        architecture: "qwen2".to_string(),
        model_name: "Qwen2.5-Coder-14B".to_string(),
        block_count: 48,
        context_length: 16384,
        embedding_length: 5120,
        feed_forward_length: 13824,
        head_count: 40,
        head_count_kv: 8,
        file_size_bytes: 9_200 * 1024 * 1024,
        quantization_type: "Q4_K_M".to_string(),
        parse_elapsed_ms: 1,
    };

    let fit_14b = calculate_gguf_vram_fit(&meta_14b, Some(16384), Some("1080p"));
    assert_eq!(fit_14b.fit_category, "hybrid");
    assert!(fit_14b.recommended_ngl > 0);
    assert!(fit_14b.recommended_ngl < 48);
    assert!(fit_14b.estimated_total_used_mb <= 7300);
}

#[test]
fn test_import_local_gguf_model_persists_in_model_registry() {
    let temp_dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::init(temp_dir.path().to_path_buf()).unwrap();

    // Path Traversal Guard must reject paths containing `..`
    let traversal_err = parse_gguf_file(Path::new("../secret/model.gguf")).unwrap_err();
    assert!(traversal_err.contains("PATH_TRAVERSAL_BLOCKED"));

    // Non-.gguf extension must be rejected
    let non_gguf = temp_dir.path().join("notes.txt");
    std::fs::write(&non_gguf, b"not a gguf").unwrap();
    let ext_err = parse_gguf_file(&non_gguf).unwrap_err();
    assert!(ext_err.starts_with("INVALID_FILE_EXTENSION"));

    // Write valid mock GGUF v3 file and import into SQLite model_registry
    let gguf_path = temp_dir.path().join("qwen2.5-coder-7b-q4_k_m.gguf");
    let (bytes, _) = build_mock_qwen2_gguf_v3(true);
    std::fs::write(&gguf_path, &bytes).unwrap();

    let imported = import_local_gguf_model(&db, &gguf_path).unwrap();
    assert_eq!(imported.model_name, "Qwen2.5-Coder-7B-Instruct");
    assert_eq!(imported.metadata.architecture, "qwen2");
    assert_eq!(imported.metadata.block_count, 28);
    assert_eq!(imported.vram_fit.fit_category, "gpuFull");

    // Verify persisted v1 + v2 columns in SQLite `model_registry`
    let conn = db.get_global_conn().unwrap();
    let (arch, blocks, size_bytes, quant, ngl): (String, i64, i64, String, i64) = conn
        .query_row(
            "SELECT architecture, block_count, file_size_bytes, quantization, n_gpu_layers
             FROM model_registry WHERE id = ?1",
            rusqlite::params![&imported.model_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .unwrap();

    assert_eq!(arch, "qwen2");
    assert_eq!(blocks, 28);
    assert_eq!(size_bytes, bytes.len() as i64);
    assert_eq!(quant, "Q4_K_M");
    assert_eq!(ngl, 28);

    // Re-importing the same path updates the existing record instead of duplicating
    let reimported = import_local_gguf_model(&db, &gguf_path).unwrap();
    assert_eq!(reimported.model_id, imported.model_id);
}

#[test]
fn test_parse_gguf_v2_header_supported() {
    let mut buf = Vec::new();
    buf.write_u32::<LittleEndian>(GGUF_MAGIC).unwrap();
    buf.write_u32::<LittleEndian>(2).unwrap(); // GGUF v2
    buf.write_u64::<LittleEndian>(201).unwrap();
    buf.write_u64::<LittleEndian>(4).unwrap();

    write_kv_string(&mut buf, "general.architecture", "llama");
    write_kv_string(&mut buf, "general.name", "Llama-3-8B-Q5_K_M");
    write_kv_u32(&mut buf, "general.file_type", 17); // Q5_K_M
    write_kv_u32(&mut buf, "llama.block_count", 32);

    let mut cursor = Cursor::new(&buf);
    let meta = parse_gguf_reader(&mut cursor, 5_600 * 1024 * 1024).unwrap();
    assert_eq!(meta.version, 2);
    assert_eq!(meta.architecture, "llama");
    assert_eq!(meta.quantization_type, "Q5_K_M");
    assert_eq!(meta.block_count, 32);
}

#[test]
fn test_parse_gguf_rejects_excessive_array_nesting_depth() {
    let mut buf = Vec::new();
    buf.write_u32::<LittleEndian>(GGUF_MAGIC).unwrap();
    buf.write_u32::<LittleEndian>(3).unwrap();
    buf.write_u64::<LittleEndian>(0).unwrap();
    buf.write_u64::<LittleEndian>(1).unwrap();

    write_gguf_str(&mut buf, "evil.nested_array");
    buf.write_u32::<LittleEndian>(9).unwrap(); // ARRAY value type
                                               // Nest MAX_GGUF_ARRAY_DEPTH + 1 arrays of length 1
    for _ in 0..=MAX_GGUF_ARRAY_DEPTH {
        buf.write_u32::<LittleEndian>(9).unwrap(); // elem_type = ARRAY
        buf.write_u64::<LittleEndian>(1).unwrap(); // count = 1
    }
    buf.write_u32::<LittleEndian>(4).unwrap(); // innermost UINT32
    buf.write_u64::<LittleEndian>(0).unwrap();

    let mut cursor = Cursor::new(&buf);
    let err = parse_gguf_reader(&mut cursor, buf.len() as u64).unwrap_err();
    assert_eq!(err, "GGUF_ARRAY_DEPTH_EXCEEDED");
}

#[test]
fn test_parse_gguf_out_of_range_int_does_not_desync_stream() {
    let mut buf = Vec::new();
    buf.write_u32::<LittleEndian>(GGUF_MAGIC).unwrap();
    buf.write_u32::<LittleEndian>(3).unwrap();
    buf.write_u64::<LittleEndian>(10).unwrap();
    buf.write_u64::<LittleEndian>(4).unwrap();

    write_kv_string(&mut buf, "general.architecture", "qwen2");
    // Out-of-range UINT64 (> u32::MAX) for tracked numeric key
    write_gguf_str(&mut buf, "qwen2.context_length");
    buf.write_u32::<LittleEndian>(10).unwrap(); // UINT64
    buf.write_u64::<LittleEndian>((u32::MAX as u64) + 42)
        .unwrap();
    // Negative INT32 for tracked numeric key
    write_gguf_str(&mut buf, "qwen2.embedding_length");
    buf.write_u32::<LittleEndian>(5).unwrap(); // INT32
    buf.write_i32::<LittleEndian>(-128).unwrap();
    // Valid key immediately after: must parse cleanly without stream desync
    write_kv_u32(&mut buf, "qwen2.block_count", 28);

    let mut cursor = Cursor::new(&buf);
    let meta = parse_gguf_reader(&mut cursor, buf.len() as u64).unwrap();
    assert_eq!(meta.architecture, "qwen2");
    assert_eq!(meta.context_length, 0);
    assert_eq!(meta.embedding_length, 0);
    assert_eq!(meta.block_count, 28);
    assert_eq!(cursor.position() as usize, buf.len());
}

#[test]
fn test_calculate_gguf_vram_fit_oom_hazard_and_4k_resolution() {
    // 1. 4K resolution lowers usable VRAM to 6900 MB and raises system headroom to 1292 MB
    let meta_7b = GgufHeaderMetadata {
        magic: GGUF_MAGIC,
        version: 3,
        tensor_count: 339,
        metadata_kv_count: 9,
        architecture: "qwen2".to_string(),
        model_name: "Qwen2.5-Coder-7B".to_string(),
        block_count: 28,
        context_length: 16384,
        embedding_length: 3584,
        feed_forward_length: 18944,
        head_count: 28,
        head_count_kv: 4,
        file_size_bytes: 4_400 * 1024 * 1024,
        quantization_type: "Q4_K_M".to_string(),
        parse_elapsed_ms: 1,
    };
    let fit_4k = calculate_gguf_vram_fit(&meta_7b, Some(16384), Some("4k"));
    assert_eq!(fit_4k.usable_vram_mb, 6900);
    assert_eq!(fit_4k.system_headroom_mb, 1292);
    assert_eq!(fit_4k.fit_category, "gpuFull");

    // 2. Massive model where even 1 layer exceeds 8 GB RX 580 budget -> oomHazard
    let meta_huge = GgufHeaderMetadata {
        magic: GGUF_MAGIC,
        version: 3,
        tensor_count: 100,
        metadata_kv_count: 4,
        architecture: "llama".to_string(),
        model_name: "Massive-405B-F16".to_string(),
        block_count: 10,
        context_length: 32768,
        embedding_length: 16384,
        feed_forward_length: 53248,
        head_count: 128,
        head_count_kv: 16,
        file_size_bytes: 120_000 * 1024 * 1024,
        quantization_type: "F16".to_string(),
        parse_elapsed_ms: 1,
    };
    let fit_oom = calculate_gguf_vram_fit(&meta_huge, Some(16384), Some("1080p"));
    assert_eq!(fit_oom.fit_category, "oomHazard");
    assert_eq!(fit_oom.recommended_ngl, 0);
}

#[test]
fn test_parse_gguf_v3_qwen35_qwythos_architecture() {
    let mut buf = Vec::new();
    buf.write_u32::<LittleEndian>(GGUF_MAGIC).unwrap();
    buf.write_u32::<LittleEndian>(3).unwrap();
    buf.write_u64::<LittleEndian>(420).unwrap();
    buf.write_u64::<LittleEndian>(7).unwrap();

    write_kv_string(&mut buf, "general.architecture", "qwen35");
    write_kv_string(&mut buf, "general.name", "Qwythos-9B-v2");
    write_kv_u32(&mut buf, "general.file_type", 15); // Q4_K_M
    write_kv_u32(&mut buf, "qwen35.block_count", 36);
    write_kv_u32(&mut buf, "qwen35.context_length", 32768);
    write_kv_u32(&mut buf, "qwen35.embedding_length", 4096);
    write_kv_u32(&mut buf, "qwen35.attention.head_count", 32);

    let mut cursor = Cursor::new(&buf);
    let meta = parse_gguf_reader(&mut cursor, 5_640_000_000).expect("must parse qwen35");
    assert_eq!(meta.architecture, "qwen35");
    assert_eq!(meta.model_name, "Qwythos-9B-v2");
    assert_eq!(meta.quantization_type, "Q4_K_M");
    assert_eq!(meta.block_count, 36);
    assert_eq!(meta.context_length, 32768);
}
