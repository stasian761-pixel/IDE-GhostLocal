use rusqlite::{params, Connection};
use uuid::Uuid;

const HF_SERVICE_NAME: &str = "huggingface";
const HF_ACCOUNT_KEY: &str = "hf_token";
const TAVILY_SERVICE_NAME: &str = "tavily";
const TAVILY_ACCOUNT_KEY: &str = "tavily_api_key";

/// Validates the format of a Tavily Search API key.
pub fn validate_tavily_api_key(api_key: &str) -> Result<(), String> {
    let trimmed = api_key.trim();
    if trimmed.len() < 8 {
        return Err("API-ключ Tavily слишком короткий (минимум 8 символов)".to_string());
    }
    if trimmed.len() > 256 {
        return Err("API-ключ Tavily превышает допустимую длину (256 символов)".to_string());
    }
    if !trimmed.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("API-ключ Tavily содержит недопустимые символы".to_string());
    }
    Ok(())
}

/// Validates the format of a Hugging Face access token (`hf_...`).
pub fn validate_hf_token(token: &str) -> Result<(), String> {
    let trimmed = token.trim();
    if !trimmed.starts_with("hf_") {
        return Err("Неверный формат Hugging Face токена (ожидался префикс hf_...)".to_string());
    }
    if trimmed.len() < 10 {
        return Err("Токен Hugging Face слишком короткий (минимум 10 символов)".to_string());
    }
    if trimmed.len() > 256 {
        return Err("Токен Hugging Face превышает допустимую длину (256 символов)".to_string());
    }
    if !trimmed.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("Токен Hugging Face содержит недопустимые символы".to_string());
    }
    Ok(())
}

#[cfg(target_os = "windows")]
struct LocalFreeGuard(*mut core::ffi::c_void);

#[cfg(target_os = "windows")]
impl Drop for LocalFreeGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: pointer was allocated by Win32 DPAPI (`CryptProtectData` / `CryptUnprotectData`).
            unsafe {
                windows_sys::Win32::Foundation::LocalFree(self.0);
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn extract_and_free_blob(
    out_blob: windows_sys::Win32::Security::Cryptography::CRYPT_INTEGER_BLOB,
) -> Result<Vec<u8>, String> {
    let _guard = LocalFreeGuard(out_blob.pbData as *mut core::ffi::c_void);
    if out_blob.pbData.is_null() || out_blob.cbData == 0 {
        return Err("Windows DPAPI вернул пустой буфер".to_string());
    }
    // SAFETY: DPAPI succeeded and allocated `cbData` bytes at `pbData`; `_guard` frees it on drop.
    let slice = unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
    Ok(slice.to_vec())
}

/// Encrypts a plaintext secret using Windows DPAPI (`CryptProtectData`) bound to the current user.
#[cfg(target_os = "windows")]
pub fn protect_secret_dpapi(plaintext: &str) -> Result<Vec<u8>, String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    if plaintext.is_empty() {
        return Err("Нельзя зашифровать пустой секрет".to_string());
    }

    let mut input_bytes = plaintext.as_bytes().to_vec();
    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(input_bytes.len())
            .map_err(|_| "Размер секрета превышает u32::MAX".to_string())?,
        pbData: input_bytes.as_mut_ptr(),
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };

    // SAFETY: `in_blob` points to valid memory for the call; `out_blob` is owned by `extract_and_free_blob`.
    let ok = unsafe {
        CryptProtectData(
            &in_blob,
            null(),
            null(),
            null_mut(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
    };
    if ok == 0 {
        return Err("Ошибка шифрования Windows DPAPI (CryptProtectData)".to_string());
    }
    extract_and_free_blob(out_blob)
}

#[cfg(not(target_os = "windows"))]
pub fn protect_secret_dpapi(_plaintext: &str) -> Result<Vec<u8>, String> {
    Err("Windows DPAPI недоступен на данной платформе".to_string())
}

/// Decrypts a DPAPI-protected blob using Windows `CryptUnprotectData`.
#[cfg(target_os = "windows")]
pub fn unprotect_secret_dpapi(blob: &[u8]) -> Result<String, String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    if blob.is_empty() {
        return Err("Зашифрованный DPAPI-блок пуст".to_string());
    }

    let mut input_bytes = blob.to_vec();
    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(input_bytes.len())
            .map_err(|_| "Размер DPAPI-блока превышает u32::MAX".to_string())?,
        pbData: input_bytes.as_mut_ptr(),
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };

    // SAFETY: `in_blob` points to valid memory; `out_blob` is freed via RAII `LocalFreeGuard`.
    let ok = unsafe {
        CryptUnprotectData(
            &in_blob,
            null_mut(),
            null(),
            null_mut(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
    };
    if ok == 0 {
        return Err("Ошибка расшифровки Windows DPAPI (CryptUnprotectData)".to_string());
    }
    let decrypted = extract_and_free_blob(out_blob)?;
    String::from_utf8(decrypted)
        .map_err(|_| "Расшифрованный DPAPI-секрет не является валидной UTF-8 строкой".to_string())
}

#[cfg(not(target_os = "windows"))]
pub fn unprotect_secret_dpapi(_blob: &[u8]) -> Result<String, String> {
    Err("Windows DPAPI недоступен на данной платформе".to_string())
}

fn persist_dpapi_credential(
    conn: &Connection,
    service_name: &str,
    account_key: &str,
    secret_opt: Option<&str>,
) -> Result<(), String> {
    let encrypted_blob = match secret_opt {
        Some(secret) => Some(protect_secret_dpapi(secret)?),
        None => None,
    };

    let tx = conn
        .unchecked_transaction()
        .map_err(|e| format!("Failed to start credential transaction: {e}"))?;

    tx.execute(
        "UPDATE app_credentials
         SET deleted_at = datetime('now'), updated_at = datetime('now')
         WHERE service_name = ?1 AND account_key = ?2 AND deleted_at IS NULL",
        params![service_name, account_key],
    )
    .map_err(|e| format!("Failed to soft-delete previous credential: {e}"))?;

    if let Some(blob) = encrypted_blob {
        let id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO app_credentials (id, service_name, account_key, encrypted_blob)
             VALUES (?1, ?2, ?3, ?4)",
            params![id, service_name, account_key, blob],
        )
        .map_err(|e| format!("Failed to persist DPAPI-encrypted credential: {e}"))?;
    }

    tx.commit()
        .map_err(|e| format!("Failed to commit credential transaction: {e}"))?;
    Ok(())
}

fn has_dpapi_credential(
    conn: &Connection,
    service_name: &str,
    account_key: &str,
) -> Result<bool, String> {
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(1) FROM app_credentials
             WHERE service_name = ?1 AND account_key = ?2 AND deleted_at IS NULL",
            params![service_name, account_key],
            |row| row.get(0),
        )
        .map_err(|e| format!("Failed to check credential presence: {e}"))?;
    Ok(count > 0)
}

fn load_dpapi_credential(
    conn: &Connection,
    service_name: &str,
    account_key: &str,
) -> Result<Option<String>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT encrypted_blob FROM app_credentials
             WHERE service_name = ?1 AND account_key = ?2 AND deleted_at IS NULL
             ORDER BY created_at DESC, rowid DESC LIMIT 1",
        )
        .map_err(|e| format!("Failed to prepare credential query: {e}"))?;

    let mut rows = stmt
        .query(params![service_name, account_key])
        .map_err(|e| format!("Failed to query credential: {e}"))?;

    let Some(row) = rows
        .next()
        .map_err(|e| format!("Failed to fetch credential row: {e}"))?
    else {
        return Ok(None);
    };

    let blob: Vec<u8> = row
        .get(0)
        .map_err(|e| format!("Failed to read encrypted_blob: {e}"))?;
    let decrypted = unprotect_secret_dpapi(&blob)?;
    Ok(Some(decrypted))
}

/// Validates, DPAPI-encrypts, and atomically persists the Hugging Face token in `app_credentials`.
pub fn save_hf_token(conn: &Connection, token: &str) -> Result<(), String> {
    let trimmed = token.trim();
    validate_hf_token(trimmed)?;
    persist_dpapi_credential(conn, HF_SERVICE_NAME, HF_ACCOUNT_KEY, Some(trimmed))
}

/// Checks whether a DPAPI-encrypted Hugging Face token is present in `app_credentials`
/// without ever exposing the decrypted secret to the frontend.
pub fn has_hf_token(conn: &Connection) -> Result<bool, String> {
    has_dpapi_credential(conn, HF_SERVICE_NAME, HF_ACCOUNT_KEY)
}

/// Internal Rust-only helper to load and decrypt the stored HF token for authorized downloads.
pub fn load_hf_token_internal(conn: &Connection) -> Result<Option<String>, String> {
    load_dpapi_credential(conn, HF_SERVICE_NAME, HF_ACCOUNT_KEY)
}

/// Validates, DPAPI-encrypts, and atomically persists the Tavily Search API key in `app_credentials`.
/// Passing an empty or whitespace-only string clears (soft-deletes) any stored key.
pub fn save_tavily_api_key(conn: &Connection, api_key: &str) -> Result<(), String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return persist_dpapi_credential(conn, TAVILY_SERVICE_NAME, TAVILY_ACCOUNT_KEY, None);
    }
    validate_tavily_api_key(trimmed)?;
    persist_dpapi_credential(conn, TAVILY_SERVICE_NAME, TAVILY_ACCOUNT_KEY, Some(trimmed))
}

/// Checks whether a DPAPI-encrypted Tavily API key is present in `app_credentials`
/// without ever exposing the decrypted secret to the frontend.
pub fn has_tavily_api_key(conn: &Connection) -> Result<bool, String> {
    has_dpapi_credential(conn, TAVILY_SERVICE_NAME, TAVILY_ACCOUNT_KEY)
}

/// Internal Rust-only helper to load and decrypt the stored Tavily Search API key.
pub fn load_tavily_api_key(conn: &Connection) -> Result<Option<String>, String> {
    load_dpapi_credential(conn, TAVILY_SERVICE_NAME, TAVILY_ACCOUNT_KEY)
}
