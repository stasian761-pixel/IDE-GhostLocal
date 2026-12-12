use std::os::windows::io::RawHandle;
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT_PROCESS_MEMORY,
};

/// Win32 Job Object supervisor ensuring that any registered child process
/// (LSP servers, sidecars, llama-server) is automatically terminated when
/// the parent process exits or crashes.
pub struct Win32JobSupervisor {
    job_handle: HANDLE,
    memory_limit_mb: Option<u64>,
}

unsafe impl Send for Win32JobSupervisor {}
unsafe impl Sync for Win32JobSupervisor {}

impl Win32JobSupervisor {
    /// Creates a new Win32 JobObject configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`
    /// and NO memory limit (`Job_Core_Inference` pool for `llama-server.exe` and ConPTY).
    pub fn new() -> Result<Self, String> {
        Self::create_internal(None)
    }

    /// Creates a new Win32 JobObject configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`
    /// and `JOB_OBJECT_LIMIT_PROCESS_MEMORY` (`limit_mb` in megabytes) for worker pools
    /// (`Job_Workers_LSP` <= 2048 MB, `Job_Workers_Aux` <= 1024 MB).
    pub fn with_memory_limit_mb(limit_mb: u64) -> Result<Self, String> {
        if limit_mb == 0 {
            return Err("Win32 JobObject memory limit must be greater than 0 MB".to_string());
        }
        Self::create_internal(Some(limit_mb))
    }

    fn create_internal(memory_limit_mb: Option<u64>) -> Result<Self, String> {
        unsafe {
            let handle = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null());
            if handle.is_null() || handle == INVALID_HANDLE_VALUE {
                return Err("Failed to create Win32 JobObject handle".to_string());
            }

            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

            if let Some(limit_mb) = memory_limit_mb {
                info.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_PROCESS_MEMORY;
                info.ProcessMemoryLimit = (limit_mb as usize).saturating_mul(1024 * 1024);
            }

            let res = SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );

            if res == 0 {
                CloseHandle(handle);
                return Err("Failed to configure Win32 JobObject limits".to_string());
            }

            Ok(Self {
                job_handle: handle,
                memory_limit_mb,
            })
        }
    }

    /// Returns the configured per-process memory limit in megabytes, if any.
    pub fn memory_limit_mb(&self) -> Option<u64> {
        self.memory_limit_mb
    }

    /// Assigns a child process handle to this JobObject.
    pub fn assign_process(&self, process_handle: RawHandle) -> Result<(), String> {
        if self.job_handle.is_null() || self.job_handle == INVALID_HANDLE_VALUE {
            return Err("Invalid JobObject handle".to_string());
        }

        unsafe {
            let res = AssignProcessToJobObject(self.job_handle, process_handle as HANDLE);
            if res == 0 {
                return Err("Failed to assign process to JobObject".to_string());
            }
            Ok(())
        }
    }

    /// Returns true if the internal JobObject handle is valid.
    pub fn is_valid(&self) -> bool {
        !self.job_handle.is_null() && self.job_handle != INVALID_HANDLE_VALUE
    }

    /// Returns the raw Windows HANDLE.
    pub fn raw_handle(&self) -> HANDLE {
        self.job_handle
    }
}

impl Drop for Win32JobSupervisor {
    fn drop(&mut self) {
        unsafe {
            if !self.job_handle.is_null() && self.job_handle != INVALID_HANDLE_VALUE {
                CloseHandle(self.job_handle);
            }
        }
    }
}
