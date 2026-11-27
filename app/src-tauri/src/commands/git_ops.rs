use serde::{Deserialize, Serialize};
use std::process::Command;

/// Data transfer object for a Git commit summary.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitDto {
    pub hash: String,
    pub short_hash: String,
    pub message: String,
    pub author: String,
    pub date: String,
}

/// Data transfer object containing Git branch and commit telemetry.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitBranchesInfoDto {
    pub current_branch: String,
    pub branches: Vec<String>,
    pub dirty_count: usize,
    pub commits: Vec<GitCommitDto>,
}

/// Data transfer object for Git command execution outcome.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitActionResultDto {
    pub success: bool,
    pub message: String,
    pub action: String,
}

/// Fetches branch names, dirty status, and recent commit history for the project.
#[tauri::command]
pub async fn cmd_git_get_branches_info(
    project_path: Option<String>,
) -> Result<GitBranchesInfoDto, String> {
    let path = match project_path {
        Some(p) if !p.is_empty() => std::path::PathBuf::from(p),
        _ => match std::env::current_dir() {
            Ok(p) => p,
            Err(_) => {
                return Ok(GitBranchesInfoDto {
                    current_branch: "main".to_string(),
                    branches: vec!["main".to_string()],
                    dirty_count: 0,
                    commits: vec![],
                })
            }
        },
    };

    if !path.exists() {
        return Ok(GitBranchesInfoDto {
            current_branch: "main".to_string(),
            branches: vec!["main".to_string()],
            dirty_count: 0,
            commits: vec![],
        });
    }

    // 1. Current active branch
    let mut current_branch = "main".to_string();
    if let Ok(output) = Command::new("git")
        .arg("rev-parse")
        .arg("--abbrev-ref")
        .arg("HEAD")
        .current_dir(&path)
        .output()
    {
        if output.status.success() {
            let b = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !b.is_empty() && b != "HEAD" {
                current_branch = b;
            }
        }
    }

    // 2. Local branches list
    let mut branches = Vec::new();
    if let Ok(output) = Command::new("git")
        .arg("branch")
        .arg("--list")
        .current_dir(&path)
        .output()
    {
        if output.status.success() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            for line in stdout.lines() {
                let clean = line.trim().trim_start_matches('*').trim();
                if !clean.is_empty() && !clean.contains("->") {
                    branches.push(clean.to_string());
                }
            }
        }
    }
    if branches.is_empty() {
        branches.push(current_branch.clone());
    }

    // 3. Dirty files count
    let mut dirty_count = 0;
    if let Ok(output) = Command::new("git")
        .arg("status")
        .arg("--porcelain")
        .current_dir(&path)
        .output()
    {
        if output.status.success() {
            dirty_count = String::from_utf8_lossy(&output.stdout).lines().count();
        }
    }

    // 4. Recent commits (last 5)
    let mut commits = Vec::new();
    if let Ok(output) = Command::new("git")
        .arg("log")
        .arg("-n")
        .arg("5")
        .arg("--pretty=format:%H|%h|%s|%an|%cr")
        .current_dir(&path)
        .output()
    {
        if output.status.success() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            for line in stdout.lines() {
                let parts: Vec<&str> = line.split('|').collect();
                if parts.len() >= 5 {
                    commits.push(GitCommitDto {
                        hash: parts[0].to_string(),
                        short_hash: parts[1].to_string(),
                        message: parts[2].to_string(),
                        author: parts[3].to_string(),
                        date: parts[4].to_string(),
                    });
                }
            }
        }
    }

    Ok(GitBranchesInfoDto {
        current_branch,
        branches,
        dirty_count,
        commits,
    })
}

/// Switches active Git branch or creates it.
#[tauri::command]
pub async fn cmd_git_checkout_branch(
    project_path: Option<String>,
    branch: String,
) -> Result<String, String> {
    let path = match project_path {
        Some(p) if !p.is_empty() => std::path::PathBuf::from(p),
        _ => return Err("Путь к проекту не указан".to_string()),
    };

    let output = Command::new("git")
        .arg("checkout")
        .arg(&branch)
        .current_dir(&path)
        .output()
        .map_err(|e| format!("Не удалось выполнить git checkout: {e}"))?;

    if output.status.success() {
        Ok(format!("Ветка переключена на {}", branch))
    } else {
        let err_msg = String::from_utf8_lossy(&output.stderr);
        Err(format!("Ошибка checkout: {}", err_msg.trim()))
    }
}

/// Executes Git actions (pull, push, merge) on the active repository.
#[tauri::command]
pub async fn cmd_git_action(
    project_path: Option<String>,
    action: String,
    target_branch: Option<String>,
) -> Result<GitActionResultDto, String> {
    let path = match project_path {
        Some(p) if !p.is_empty() => std::path::PathBuf::from(p),
        _ => return Err("Путь к проекту не указан".to_string()),
    };

    match action.as_str() {
        "pull" => {
            let output = Command::new("git")
                .arg("pull")
                .current_dir(&path)
                .output()
                .map_err(|e| format!("Не удалось запустить git pull: {e}"))?;
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let msg = if output.status.success() {
                if stdout.is_empty() {
                    "Изменения успешно получены (Already up to date)".to_string()
                } else {
                    stdout
                }
            } else {
                format!("Git pull: {}", if stderr.is_empty() { stdout } else { stderr })
            };
            Ok(GitActionResultDto {
                success: output.status.success(),
                message: msg,
                action: "pull".to_string(),
            })
        }
        "push" => {
            let output = Command::new("git")
                .arg("push")
                .current_dir(&path)
                .output()
                .map_err(|e| format!("Не удалось запустить git push: {e}"))?;
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let msg = if output.status.success() {
                if stdout.is_empty() {
                    "Ветка успешно отправлена в remote".to_string()
                } else {
                    stdout
                }
            } else {
                format!("Git push: {}", if stderr.is_empty() { stdout } else { stderr })
            };
            Ok(GitActionResultDto {
                success: output.status.success(),
                message: msg,
                action: "push".to_string(),
            })
        }
        "merge" => {
            let branch = target_branch.ok_or_else(|| "Ветка для слияния не указана".to_string())?;
            let output = Command::new("git")
                .arg("merge")
                .arg(&branch)
                .current_dir(&path)
                .output()
                .map_err(|e| format!("Не удалось запустить git merge: {e}"))?;
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let msg = if output.status.success() {
                format!("Слияние ветки {} прошло успешно:\n{}", branch, stdout)
            } else {
                format!("Конфликт или ошибка слияния: {}", stderr)
            };
            Ok(GitActionResultDto {
                success: output.status.success(),
                message: msg,
                action: "merge".to_string(),
            })
        }
        other => Err(format!("Неизвестная операция Git: {other}")),
    }
}
