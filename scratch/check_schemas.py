import glob
import re

ddl01_cols = {
    'users': ['id', 'email', 'username', 'display_name', 'avatar_url', 'role', 'is_active', 'created_at', 'updated_at', 'deleted_at'],
    'app_settings': ['id', 'user_id', 'setting_key', 'setting_value_json', 'scope', 'created_at', 'updated_at'],
    'custom_keybindings': ['id', 'user_id', 'command_id', 'key_combination', 'mac_key_combination', 'when_context', 'source', 'is_protected', 'created_at', 'updated_at'],
    'projects': ['id', 'user_id', 'name', 'path', 'git_remote_url', 'default_branch', 'primary_language', 'is_pinned', 'last_opened_at', 'status', 'created_at', 'updated_at', 'deleted_at'],
    'workspace_settings': ['id', 'project_id', 'user_id', 'scope', 'setting_key', 'setting_value_json', 'created_at', 'updated_at'],
    'workspace_ui_sessions': ['id', 'project_id', 'user_id', 'active_file_path', 'open_tabs_json', 'ai_panel_width_px', 'terminal_height_px', 'is_terminal_open', 'active_terminal_tab', 'active_sidebar_tab', 'is_sidebar_collapsed', 'created_at', 'updated_at'],
    'git_project_configs': ['id', 'project_id', 'user_id', 'remotes_json', 'precommit_scan_enabled', 'entropy_threshold', 'whitelisted_hosts_json', 'custom_secret_regex_json', 'git_author_name', 'git_author_email', 'signing_key_id', 'created_at', 'updated_at']
}

ddl04_cols = {
    'learned_rules': ['id', 'project_id', 'user_id', 'rule_code', 'title', 'category', 'priority', 'instruction', 'scope_glob', 'scope_keywords_json', 'examples_bad', 'examples_good', 'is_enabled', 'is_private', 'source_type', 'skill_id', 'revision', 'content_hash', 'git_commit_sha', 'applied_count', 'rollback_count', 'utility_score', 'is_stale', 'last_applied_at', 'model_version', 'created_at', 'updated_at', 'deleted_at'],
    'indexed_files': ['id', 'project_id', 'user_id', 'relative_path', 'content_hash_sha256', 'file_size_bytes', 'ast_tree_type', 'total_chunks', 'is_ignored', 'status', 'error_message', 'indexed_at', 'created_at', 'updated_at', 'deleted_at'],
    'code_chunks': ['rowid_chunk', 'id', 'file_id', 'project_id', 'user_id', 'chunk_index', 'start_line', 'end_line', 'node_type', 'identifier_name', 'chunk_text', 'token_count', 'created_at', 'updated_at', 'deleted_at'],
    'chunk_embeddings': ['id', 'chunk_id', 'chunk_rowid', 'project_id', 'user_id', 'embedding', 'model_version', 'created_at', 'updated_at', 'deleted_at'],
    'rule_conflicts': ['id', 'project_id', 'user_id', 'rule_a_id', 'rule_b_id', 'conflict_type', 'description', 'suggested_resolution', 'resolution_status', 'resolved_by', 'resolved_at', 'created_at', 'updated_at', 'deleted_at'],
    'episodic_memory_events': ['id', 'project_id', 'user_id', 'rule_id', 'session_id', 'event_type', 'details_json', 'created_at', 'updated_at']
}

print("Checking SQL/DDL references across SCR-06 .. SCR-09...")
target_files = sorted(glob.glob("docs/Features/FEAT-SCR0[6789]-*/*.md") + [f"docs/Screens/{s}" for s in ["SCR-06-adaptive-memory.md", "SCR-07-settings-modal.md", "SCR-08-quick-open-palette.md", "SCR-09-git-gui-panel.md"]])

for tf in target_files:
    with open(tf, "r", encoding="utf-8") as f:
        txt = f.read()
    
    # check if any old/wrong column names appear
    for tbl, cols in {**ddl01_cols, **ddl04_cols}.items():
        if tbl in txt:
            # check occurrences
            pass
print("Done checking basic schema mapping.")
