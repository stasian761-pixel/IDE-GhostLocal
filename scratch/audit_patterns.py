import os
import glob
import re

target_files = []
for d in glob.glob("docs/Features/FEAT-SCR0[6789]-*"):
    target_files.extend(glob.glob(os.path.join(d, "*.md")))

for scr in ["SCR-06-adaptive-memory.md", "SCR-07-settings-modal.md", "SCR-08-quick-open-palette.md", "SCR-09-git-gui-panel.md"]:
    p = os.path.join("docs", "Screens", scr)
    if os.path.exists(p):
        target_files.append(p)

print(f"Total files: {len(target_files)}")

def scan_file(filepath):
    with open(filepath, "r", encoding="utf-8") as f:
        content = f.read()
        lines = content.splitlines()

    issues = []
    
    # Check 1: Ctrl+Shift+H usage
    for i, line in enumerate(lines, 1):
        if "Ctrl+Shift+H" in line:
            # It should only refer to Hardware Auto-Tuner, NOT Git or Commit Graph
            if any(k in line.lower() for k in ["git", "граф", "коммит", "ветк", "branch", "commit"]):
                issues.append((i, "CRITICAL SHORTCUT COLLISION", f"Ctrl+Shift+H associated with Git/Commit instead of Hardware Auto-Tuner: {line.strip()}"))

    # Check 2: Git Commit Graph shortcut - should be Ctrl+Alt+G
    # Check if there are other shortcuts assigned to commit graph
    for i, line in enumerate(lines, 1):
        if ("граф коммитов" in line.lower() or "commit graph" in line.lower()) and "шорткат" in line.lower():
            if "ctrl+shift+h" in line.lower():
                issues.append((i, "REGRESSION NEW-DEF-62", f"Commit graph has Ctrl+Shift+H: {line.strip()}"))

    # Check 3: Check block_on_secret_detected (old field)
    for i, line in enumerate(lines, 1):
        if "block_on_secret_detected" in line:
            issues.append((i, "REGRESSION NEW-DEF-65", f"Outdated field block_on_secret_detected found: {line.strip()}"))

    # Check 4: Check background fetch phrasing
    for i, line in enumerate(lines, 1):
        if "фоновый опрос" in line.lower() and "отключен по умолчанию" in line.lower():
            issues.append((i, "REGRESSION NEW-DEF-66", f"Weak phrasing 'фоновый опрос отключен по умолчанию' instead of normative prohibition: {line.strip()}"))

    # Check 5: nomic-embed threads vs cores
    for i, line in enumerate(lines, 1):
        if "nomic-embed" in line.lower() or "nomic" in line.lower():
            if "ядра 8..11" in line.lower() or "ядрах 8..11" in line.lower() or "4 ядрах" in line.lower() or "4 ядра" in line.lower():
                issues.append((i, "REGRESSION NEW-DEF-73", f"Used 'ядра' instead of 'потоки 8..11': {line.strip()}"))

    # Check 6: Check for .sql in AST whitelist
    for i, line in enumerate(lines, 1):
        if "белый список" in line.lower() or "whitelist" in line.lower():
            if ".sql" in line.lower():
                issues.append((i, "NFR VIOLATION", f".sql found in AST whitelist: {line.strip()}"))

    # Check 7: Check Tree-Sitter file limit (should be 2 MB, not other values)
    for i, line in enumerate(lines, 1):
        if ("tree-sitter" in line.lower() or "ast" in line.lower()) and ("лимит" in line.lower() or "размер" in line.lower() or "превыш" in line.lower()):
            if re.search(r'\b[3-9]\s*М[БB]\b|\b1[0-9]\s*М[БB]\b', line):
                # Check if it's stating >2MB or if it says limit is 5MB / 10MB for tree-sitter
                if "лимит" in line.lower() or "макс" in line.lower():
                    issues.append((i, "POTENTIAL LIMIT MISMATCH", f"AST limit might not be 2 MB: {line.strip()}"))

    # Check 8: nucleo-matcher latency SLA
    for i, line in enumerate(lines, 1):
        if "nucleo" in line.lower() and ("мс" in line.lower() or "sla" in line.lower()):
            # check if numbers like 5 ms, 10 ms, 15 ms are mentioned as search latency for nucleo
            m = re.search(r'(\d+(?:\.\d+)?)\s*мс', line)
            # just report for review

    # Check 9: index.lock timeout
    for i, line in enumerate(lines, 1):
        if "index.lock" in line.lower():
            if re.search(r'\b[2-9]0\s*с|\b[3-9]\s*с|\b1[0-46-9]\s*с', line):
                # check if timeout is other than 15s
                if "старше" in line.lower() or "таймаут" in line.lower() or "timeout" in line.lower() or "сек" in line.lower():
                    issues.append((i, "LOCK TIMEOUT CHECK", f"Check lock timeout value: {line.strip()}"))

    # Check 10: VRAM for nomic-embed
    for i, line in enumerate(lines, 1):
        if "nomic" in line.lower() and "vram" in line.lower():
            if re.search(r'[1-9]\d*\s*М[БB]\s*VRAM', line, re.IGNORECASE):
                issues.append((i, "VRAM LEAK CHECK", f"nomic-embed uses VRAM > 0: {line.strip()}"))

    return issues

all_issues = {}
for tf in sorted(target_files):
    iss = scan_file(tf)
    if iss:
        all_issues[tf] = iss

print(f"Files with flagged issues: {len(all_issues)}")
for tf, iss in all_issues.items():
    print(f"\n=== {tf} ===")
    for line_num, cat, msg in iss:
        print(f"  Line {line_num} [{cat}]: {msg}")
