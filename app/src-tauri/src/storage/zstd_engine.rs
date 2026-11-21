/// High-performance compression engine utilizing Zstandard Level 3.
/// Used for atomic file snapshotting (TASK-004, TASK-016) in SQLite blobs.
pub struct ZstdCompressionEngine;

impl ZstdCompressionEngine {
    /// Compresses arbitrary byte data with Zstd level 3 (<20ms SLA, optimal ratio/speed).
    pub fn compress(data: &[u8]) -> Result<Vec<u8>, String> {
        zstd::encode_all(data, 3)
            .map_err(|e| format!("Zstd level 3 compression failed: {e}"))
    }

    /// Decompresses a Zstd-compressed buffer back into original bytes.
    pub fn decompress(compressed_data: &[u8]) -> Result<Vec<u8>, String> {
        zstd::decode_all(compressed_data)
            .map_err(|e| format!("Zstd decompression failed: {e}"))
    }
}
