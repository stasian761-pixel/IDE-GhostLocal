import os
import glob
import re
import urllib.parse

target_files = sorted(glob.glob("docs/Features/FEAT-SCR0[6789]-*/*.md") + [f"docs/Screens/{s}" for s in ["SCR-06-adaptive-memory.md", "SCR-07-settings-modal.md", "SCR-08-quick-open-palette.md", "SCR-09-git-gui-panel.md"]])

line_anchor_issues = []

for tf in target_files:
    with open(tf, "r", encoding="utf-8") as f:
        lines = f.readlines()
    for l_idx, line in enumerate(lines, 1):
        matches = re.findall(r'\[([^\]]*)\]\(([^)]+)\)', line)
        for text, url in matches:
            if "#L" in url:
                parts = url.split("#L")
                file_url = parts[0]
                line_range = parts[1]
                if file_url.startswith("file:///"):
                    clean_path = urllib.parse.unquote(file_url[8:])
                else:
                    norm_dir = os.path.dirname(tf)
                    clean_path = os.path.normpath(os.path.join(norm_dir, urllib.parse.unquote(file_url)))
                
                if os.path.exists(clean_path):
                    with open(clean_path, "r", encoding="utf-8") as target_f:
                        target_lines = len(target_f.readlines())
                    # parse line_range e.g. "123" or "123-145" or "123, L145"
                    sub_lines = re.findall(r'\d+', line_range)
                    for sl in sub_lines:
                        if int(sl) > target_lines:
                            line_anchor_issues.append((tf, l_idx, text, url, f"Target file has only {target_lines} lines, but link points to L{sl}"))

print(f"Total line anchor issues found: {len(line_anchor_issues)}")
for lai in line_anchor_issues:
    print(lai)
