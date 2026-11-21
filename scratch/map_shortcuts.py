import glob
import re

shortcut_map = {}

# Patterns for shortcuts
sc_regex = re.compile(r'(Ctrl\+[A-Za-z0-9+]+|Ctrl\s*\+\s*[A-Za-z0-9+]+)', re.IGNORECASE)

target_files = sorted(glob.glob("docs/Features/FEAT-SCR0[6789]-*/*.md") + [f"docs/Screens/{s}" for s in ["SCR-06-adaptive-memory.md", "SCR-07-settings-modal.md", "SCR-08-quick-open-palette.md", "SCR-09-git-gui-panel.md"]])

for fpath in target_files:
    with open(fpath, "r", encoding="utf-8") as f:
        lines = f.readlines()
    for idx, line in enumerate(lines, 1):
        matches = sc_regex.findall(line)
        for m in matches:
            norm_sc = re.sub(r'\s+', '', m).upper()
            # Normalize e.g. CTRL+SHIFT+H
            if norm_sc not in shortcut_map:
                shortcut_map[norm_sc] = []
            shortcut_map[norm_sc].append((fpath, idx, line.strip()))

print("=== MASTER SHORTCUT MAP IN SCR-06 .. SCR-09 ===")
for sc in sorted(shortcut_map.keys()):
    entries = shortcut_map[sc]
    # let's see which features/screens mention it
    sources = set(e[0] for e in entries)
    print(f"\nShortcut: {sc} (found {len(entries)} times in {len(sources)} files)")
    for s in sources:
        examples = [e for e in entries if e[0] == s]
        print(f"  {s}: {len(examples)} mentions (e.g. L{examples[0][1]}: {examples[0][2][:80]})")
