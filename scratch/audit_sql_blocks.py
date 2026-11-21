import glob
import re

target_files = []
for d in glob.glob("docs/Features/FEAT-SCR0[6789]-*"):
    target_files.extend(glob.glob(f"{d}/*.md"))
for scr in ["SCR-06-adaptive-memory.md", "SCR-07-settings-modal.md", "SCR-08-quick-open-palette.md", "SCR-09-git-gui-panel.md"]:
    target_files.append(f"docs/Screens/{scr}")

print(f"Auditing SQL blocks across {len(target_files)} files...")

for tf in sorted(target_files):
    with open(tf, "r", encoding="utf-8") as f:
        content = f.read()
    
    # Extract sql blocks
    sql_blocks = re.findall(r'```sql\s*(.*?)\s*```', content, re.DOTALL)
    if sql_blocks:
        print(f"\n--- {tf} ({len(sql_blocks)} SQL blocks) ---")
        for idx, sb in enumerate(sql_blocks, 1):
            # check table names and columns
            print(f"  [SQL block {idx}]:")
            for line in sb.strip().splitlines()[:10]:
                print(f"    {line}")
            if len(sb.strip().splitlines()) > 10:
                print("    ...")
