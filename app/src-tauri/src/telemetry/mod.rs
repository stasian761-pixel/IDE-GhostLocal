use std::sync::OnceLock;
use std::time::Instant;

static PROCESS_START_TIME: OnceLock<Instant> = OnceLock::new();

/// Initializes telemetry start time.
pub fn init_telemetry() {
    let _ = PROCESS_START_TIME.get_or_init(Instant::now);
}

/// Returns the uptime of the host application in seconds.
pub fn get_uptime_seconds() -> u64 {
    PROCESS_START_TIME
        .get_or_init(Instant::now)
        .elapsed()
        .as_secs()
}

/// Retrieves the working set (RSS) memory of the current process in megabytes.
#[cfg(target_os = "windows")]
pub fn get_current_process_memory_mb() -> f64 {
    use windows_sys::Win32::System::ProcessStatus::{
        GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
    };
    use windows_sys::Win32::System::Threading::GetCurrentProcess;

    unsafe {
        let process = GetCurrentProcess();
        let mut pmc: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
        let cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
        if GetProcessMemoryInfo(process, &mut pmc, cb) != 0 {
            (pmc.WorkingSetSize as f64) / (1024.0 * 1024.0)
        } else {
            0.0
        }
    }
}

/// Fallback for non-Windows targets.
#[cfg(not(target_os = "windows"))]
pub fn get_current_process_memory_mb() -> f64 {
    0.0
}
