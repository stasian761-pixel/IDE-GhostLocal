import glob
import re

for f in sorted(glob.glob('docs/Features/FEAT-SCR08-*/*.md') + ['docs/Screens/SCR-08-quick-open-palette.md']):
    with open(f, 'r', encoding='utf-8') as fp:
        lines = fp.readlines()
    for i, line in enumerate(lines, 1):
        if any(w in line.lower() for w in ['префикс', 'prefix', 'режим 1', 'режим 2', 'режим 3', 'режим 4', 'режим 5']):
            if any(sym in line for sym in ['>', '#', '@', ':', '!', '?']):
                print(f"{f}:{i} -> {line.strip()[:100]}")
