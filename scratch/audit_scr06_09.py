import os
import glob
import re
import urllib.parse

target_files = []
for d in glob.glob("docs/Features/FEAT-SCR0[6789]-*"):
    target_files.extend(glob.glob(os.path.join(d, "*.md")))

for scr in ["SCR-06-adaptive-memory.md", "SCR-07-settings-modal.md", "SCR-08-quick-open-palette.md", "SCR-09-git-gui-panel.md"]:
    p = os.path.join("docs", "Screens", scr)
    if os.path.exists(p):
        target_files.append(p)

print(f"Total target files to audit: {len(target_files)}")

# 1. Link Checker
broken_links = []
total_links = 0

for tf in sorted(target_files):
    with open(tf, "r", encoding="utf-8") as f:
        lines = f.readlines()
    for line_idx, line in enumerate(lines, 1):
        # find markdown links [text](url)
        matches = re.findall(r'\[([^\]]*)\]\(([^)]+)\)', line)
        for text, url in matches:
            total_links += 1
            if url.startswith("http://") or url.startswith("https://") or url.startswith("#"):
                continue
            # Handle file:/// or relative path
            clean_url = url.split("#")[0]
            clean_url = clean_url.split("?")[0]
            if clean_url.startswith("file:///"):
                target_path = clean_url[8:]
                # on windows file:///k:/... -> k:/...
                target_path = urllib.parse.unquote(target_path)
                if not os.path.exists(target_path):
                    broken_links.append((tf, line_idx, text, url, f"File not found: {target_path}"))
            elif clean_url:
                # relative link
                norm_dir = os.path.dirname(tf)
                target_path = os.path.normpath(os.path.join(norm_dir, urllib.parse.unquote(clean_url)))
                if not os.path.exists(target_path):
                    broken_links.append((tf, line_idx, text, url, f"Relative file not found: {target_path}"))

print(f"Total links checked: {total_links}")
print(f"Broken links found: {len(broken_links)}")
for bl in broken_links:
    print(f"  {bl[0]}:{bl[1]} -> [{bl[2]}]({bl[3]}) :: {bl[4]}")
