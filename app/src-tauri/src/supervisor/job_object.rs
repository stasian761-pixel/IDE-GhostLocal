use std::os::windows::io::RawHandle;
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};

/// Win32 Job Object supervisor ensuring that any registered child process
/// (LSP servers, sidecars, llama-server) is automatically terminated when
/// the parent process exits or crashes.
pub struct Win32JobSupervisor {
    job_handle: HANDLE,
}

unsafe impl Send for Win32JobSupervisor {}
unsafe impl Sync for Win32JobSupervisor {}

impl Win32JobSupervisor {
    /// Creates a new Win32 JobObject configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
    pub fn new() -> Result<Self, String> {
        unsafe {
            let handle = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null());
            if handle.is_null() || handle == INVALID_HANDLE_VALUE {
                return Err("Failed to create Win32 JobObject handle".to_string());
            }

            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

            let res = SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );

            if res == 0 {
                CloseHandle(handle);
                return Err("Failed to configure JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE".to_string());
            }

            Ok(Self { job_handle: handle })
        }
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
