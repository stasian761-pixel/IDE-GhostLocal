import os
import glob
import re

def analyze_all():
    features = sorted(glob.glob("docs/Features/FEAT-SCR0[6789]-*"))
    screens = [
        "docs/Screens/SCR-06-adaptive-memory.md",
        "docs/Screens/SCR-07-settings-modal.md",
        "docs/Screens/SCR-08-quick-open-palette.md",
        "docs/Screens/SCR-09-git-gui-panel.md"
    ]

    print("=== DEEP AUDIT OF SCR-06 .. SCR-09 ===")
    
    # Let's inspect each feature directory
    for feat_dir in features:
        feat_name = os.path.basename(feat_dir)
        readme_path = os.path.join(feat_dir, "README.md")
        details = [f for f in os.listdir(feat_dir) if f.startswith("detail-")]
        detail_path = os.path.join(feat_dir, details[0]) if details else None

        print(f"\n--- Checking Feature: {feat_name} ---")
        
        # Read files
        with open(readme_path, "r", encoding="utf-8") as f:
            readme_text = f.read()
        detail_text = ""
        if detail_path:
            with open(detail_path, "r", encoding="utf-8") as f:
                detail_text = f.read()

        full_text = readme_text + "\n" + detail_text
        
        # Check specific items per feature
        check_feature_specifics(feat_name, readme_path, detail_path, readme_text, detail_text, full_text)

def check_feature_specifics(feat_name, readme_path, detail_path, readme_text, detail_text, full_text):
    # 1. SCR06
    if "SCR06" in feat_name:
        # Check nomic-embed threads: must be threads 8..11 (not cores, not threads 0..7 or other)
        if "nomic" in full_text.lower():
            m_cores = re.findall(r'(?:ядра|ядрах)\s*8\.\.11|4\s*(?:ядра|ядрах)', full_text, re.IGNORECASE)
            if m_cores:
                print(f"  [DEFECT/SCR06] {feat_name}: mentions cores instead of threads: {m_cores}")
            
            # Check VRAM
            m_vram = re.findall(r'(\d+)\s*(?:МБ|ГБ|MB|GB)\s*VRAM', full_text, re.IGNORECASE)
            for v in m_vram:
                if v != '0':
                    # verify context
                    print(f"  [CHECK/SCR06] {feat_name}: VRAM mention: {v} MB/GB VRAM")
            
        if "FEAT-SCR06-012" in feat_name:
            # Check SLA: P50 < 1200, P95 1800, timeout 4000
            if "1200" not in full_text or "1800" not in full_text or "4000" not in full_text:
                print(f"  [DEFECT/SCR06-012] SLA quantiles (1200 ms, 1800 ms, 4000 ms) missing or incomplete in {feat_name}")
            # Check AST 2 MB limit
            if "2 МБ" not in full_text and "2MB" not in full_text:
                print(f"  [CHECK/SCR06-012] AST 2 MB limit not explicitly found in {feat_name}")
            # Check .sql in whitelist
            if ".sql" in full_text.lower():
                print(f"  [DEFECT/SCR06-012] .sql mentioned in {feat_name}")
            # Check 3 triggers
            for trg in ["trg_code_chunks_vec_sync", "trg_code_chunks_soft_delete", "trg_indexed_files_soft_delete"]:
                if trg not in full_text:
                    print(f"  [DEFECT/SCR06-012] Trigger {trg} missing in {feat_name}")

        if "FEAT-SCR06-011" in feat_name:
            # Check learned_rules table, STRICT/PREFERRED/ADVISORY
            for p in ["STRICT", "PREFERRED", "ADVISORY"]:
                if p not in full_text:
                    print(f"  [CHECK/SCR06-011] Priority {p} missing in {feat_name}")

        if "FEAT-SCR06-014" in feat_name:
            # Check rule_conflicts, TRIZ
            if "rule_conflicts" not in full_text:
                print(f"  [CHECK/SCR06-014] rule_conflicts table missing in {feat_name}")

        if "FEAT-SCR06-015" in feat_name:
            # Check episodic_memory_events
            if "episodic_memory_events" not in full_text:
                print(f"  [CHECK/SCR06-015] episodic_memory_events table missing in {feat_name}")

    # 2. SCR07
    if "SCR07" in feat_name:
        if "FEAT-SCR07-011" in feat_name:
            # Check app_settings and workspace_settings cascade
            if "app_settings" not in full_text or "workspace_settings" not in full_text:
                print(f"  [DEFECT/SCR07-011] Missing app_settings or workspace_settings in {feat_name}")
            if "DPAPI" not in full_text and "CryptProtectData" not in full_text:
                print(f"  [CHECK/SCR07-011] DPAPI / CryptProtectData missing in {feat_name}")

        if "FEAT-SCR07-014" in feat_name:
            # Check custom_keybindings table
            if "custom_keybindings" not in full_text:
                print(f"  [DEFECT/SCR07-014] custom_keybindings table missing in {feat_name}")
            # Check shortcuts
            if "Ctrl+Shift+H" in full_text:
                print(f"  [CHECK/SCR07-014] Ctrl+Shift+H mentioned in {feat_name}")
            if "Ctrl+Alt+G" in full_text:
                print(f"  [INFO/SCR07-014] Ctrl+Alt+G mentioned in {feat_name}")

        if "FEAT-SCR07-016" in feat_name:
            # Hardware configurator: thread allocation, VRAM
            if "Xeon" not in full_text:
                print(f"  [CHECK/SCR07-016] Xeon not mentioned in {feat_name}")

    # 3. SCR08
    if "SCR08" in feat_name:
        if "FEAT-SCR08-018" in feat_name:
            # Check nucleo-matcher SLA: 50 000 files, P50 <= 1.5 ms, P95 <= 2.0 ms, 4 Rayon threads (12..15), max 50 items
            if "50 000" not in full_text and "50000" not in full_text:
                print(f"  [CHECK/SCR08-018] 50 000 files not found in {feat_name}")
            if "1.5" not in full_text or "2.0" not in full_text:
                print(f"  [DEFECT/SCR08-018] SLA quantiles (1.5 ms, 2.0 ms) missing in {feat_name}")
            if "12..15" not in full_text and "12-15" not in full_text:
                print(f"  [CHECK/SCR08-018] Threads 12..15 missing in {feat_name}")
            if "50" not in full_text:
                print(f"  [CHECK/SCR08-018] 50 items limit missing in {feat_name}")

        if "FEAT-SCR08-019" in feat_name:
            # Check command dispatcher: shortcuts Ctrl+Shift+H (Auto-Tuner), Ctrl+Alt+G (Git Graph), Ctrl+Alt+C (AI Commit)
            for sc in ["Ctrl+Shift+H", "Ctrl+Alt+G", "Ctrl+Alt+C"]:
                if sc not in full_text:
                    print(f"  [CHECK/SCR08-019] Shortcut {sc} missing in {feat_name}")

        if "FEAT-SCR08-020" in feat_name:
            # Semantic RAG search engine: nomic-embed, 4 CPU threads (8..11)
            if "8..11" not in full_text:
                print(f"  [CHECK/SCR08-020] Threads 8..11 missing in {feat_name}")
            if "ядра" in full_text.lower():
                m_cores = re.findall(r'(?:ядра|ядрах)\s*8\.\.11|4\s*(?:ядра|ядрах)', full_text, re.IGNORECASE)
                if m_cores:
                    print(f"  [DEFECT/SCR08-020] mentions cores instead of threads: {m_cores}")

    # 4. SCR09
    if "SCR09" in feat_name:
        if "FEAT-SCR09-018" in feat_name:
            # AI commit: Ctrl+Alt+C
            if "Ctrl+Alt+C" not in full_text:
                print(f"  [DEFECT/SCR09-018] Shortcut Ctrl+Alt+C missing in {feat_name}")

        if "FEAT-SCR09-019" in feat_name:
            # Commit graph: Ctrl+Alt+G (NOT Ctrl+Shift+H!)
            if "Ctrl+Shift+H" in full_text:
                print(f"  [DEFECT/SCR09-019] Ctrl+Shift+H found in {feat_name}!")
            if "Ctrl+Alt+G" not in full_text:
                print(f"  [DEFECT/SCR09-019] Shortcut Ctrl+Alt+G missing in {feat_name}")

        if "FEAT-SCR09-021" in feat_name:
            # Check git_project_configs fields
            for fld in ["precommit_scan_enabled", "whitelisted_hosts_json", "custom_secret_regex_json"]:
                if fld not in full_text:
                    print(f"  [DEFECT/SCR09-021] Field {fld} missing in {feat_name}")
            if "block_on_secret_detected" in full_text:
                print(f"  [DEFECT/SCR09-021] Outdated field block_on_secret_detected found in {feat_name}")
            # Check prohibition of background fetch
            if "фонов" in full_text.lower() and "fetch" in full_text.lower():
                print(f"  [INFO/SCR09-021] Found background fetch text: checking exact wording...")

        if "FEAT-SCR09-022" in feat_name:
            # Check git lock supervisor: index.lock, 15 seconds, interactive dialog
            if "index.lock" not in full_text:
                print(f"  [DEFECT/SCR09-022] index.lock missing in {feat_name}")
            if "15" not in full_text:
                print(f"  [CHECK/SCR09-022] 15s timeout missing in {feat_name}")

analyze_all()
