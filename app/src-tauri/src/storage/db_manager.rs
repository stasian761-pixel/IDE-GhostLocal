use parking_lot::RwLock;
use r2d2::{Pool, PooledConnection};
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::OpenFlags;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use super::migrations::{apply_global_migrations, apply_project_migrations};
use super::sqlite_vec_loader::try_load_sqlite_vec;

/// Central database manager maintaining connection pools for global app_state.db
/// and current project-level <project>/.localghost/project.db.
pub struct DatabaseManager {
    global_pool: Pool<SqliteConnectionManager>,
    active_project_pool: Arc<RwLock<Option<Pool<SqliteConnectionManager>>>>,
    active_project_dir: Arc<RwLock<Option<PathBuf>>>,
    app_data_dir: PathBuf,
}

impl DatabaseManager {
    /// Initializes DatabaseManager with the global database at `%APPDATA%\LocalGhost\app_state.db`
    /// or custom path for testing.
    pub fn init(app_data_dir: PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(&app_data_dir)
            .map_err(|e| format!("Failed to create app_data directory: {e}"))?;

        let global_db_path = app_data_dir.join("app_state.db");
        let manager = SqliteConnectionManager::file(&global_db_path)
            .with_flags(OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE)
            .with_init(|conn| {
                conn.execute_batch(
                    "
                    PRAGMA journal_mode = WAL;
                    PRAGMA synchronous = NORMAL;
                    PRAGMA foreign_keys = ON;
                    PRAGMA busy_timeout = 5000;
                    PRAGMA temp_store = MEMORY;
                    PRAGMA cache_size = -64000;
                    ",
                )
            });

        let pool = Pool::builder()
            .max_size(8)
            .build(manager)
            .map_err(|e| format!("Failed to build global connection pool: {e}"))?;

        // Run baseline migrations on global database
        {
            let mut conn = pool
                .get()
                .map_err(|e| format!("Failed to obtain initial global connection: {e}"))?;
            apply_global_migrations(&mut conn)?;
        }

        Ok(Self {
            global_pool: pool,
            active_project_pool: Arc::new(RwLock::new(None)),
            active_project_dir: Arc::new(RwLock::new(None)),
            app_data_dir,
        })
    }

    /// Attaches an active project directory, initializing `<project>/.localghost/project.db`.
    pub fn attach_project(&self, project_dir: &Path) -> Result<(), String> {
        let localghost_dir = project_dir.join(".localghost");
        std::fs::create_dir_all(&localghost_dir)
            .map_err(|e| format!("Failed to create .localghost directory: {e}"))?;

        let project_db_path = localghost_dir.join("project.db");
        let manager = SqliteConnectionManager::file(&project_db_path)
            .with_flags(OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE)
            .with_init(|conn| {
                // Attempt optional sqlite-vec extension loading (graceful if absent)
                let _ = try_load_sqlite_vec(conn);

                conn.execute_batch(
                    "
                    PRAGMA journal_mode = WAL;
                    PRAGMA synchronous = NORMAL;
                    PRAGMA foreign_keys = ON;
                    PRAGMA busy_timeout = 5000;
                    PRAGMA temp_store = MEMORY;
                    PRAGMA cache_size = -128000;
                    PRAGMA auto_vacuum = INCREMENTAL;
                    ",
                )
            });

        let pool = Pool::builder()
            .max_size(12)
            .build(manager)
            .map_err(|e| format!("Failed to build project connection pool: {e}"))?;

        // Run baseline migrations on project database
        {
            let mut conn = pool
                .get()
                .map_err(|e| format!("Failed to obtain initial project connection: {e}"))?;
            apply_project_migrations(&mut conn)?;
        }

        let mut lock = self.active_project_pool.write();
        *lock = Some(pool);
        let mut dir_lock = self.active_project_dir.write();
        *dir_lock = Some(project_dir.to_path_buf());

        Ok(())
    }

    /// Returns a pooled connection to the global app_state.db.
    pub fn get_global_conn(&self) -> Result<PooledConnection<SqliteConnectionManager>, String> {
        self.global_pool
            .get()
            .map_err(|e| format!("Failed to get global connection from pool: {e}"))
    }

    /// Returns a pooled connection to the project.db (if a project is attached).
    pub fn get_project_conn(&self) -> Result<PooledConnection<SqliteConnectionManager>, String> {
        let lock = self.active_project_pool.read();
        match &*lock {
            Some(pool) => pool
                .get()
                .map_err(|e| format!("Failed to get project connection from pool: {e}")),
            None => Err("No project currently attached to DatabaseManager".to_string()),
        }
    }

    /// Returns true if a project database is currently attached.
    pub fn is_project_attached(&self) -> bool {
        self.active_project_pool.read().is_some()
    }

    /// Returns the currently attached project directory path, if any.
    pub fn active_project_dir(&self) -> Option<PathBuf> {
        self.active_project_dir.read().clone()
    }

    /// Returns the app data directory path.
    pub fn app_data_dir(&self) -> &Path {
        &self.app_data_dir
    }
}
