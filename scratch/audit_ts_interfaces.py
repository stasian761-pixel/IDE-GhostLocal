import glob
import re

target_files = []
for d in glob.glob("docs/Features/FEAT-SCR0[6789]-*"):
    target_files.extend(glob.glob(f"{d}/*.md"))
for scr in ["SCR-06-adaptive-memory.md", "SCR-07-settings-modal.md", "SCR-08-quick-open-palette.md", "SCR-09-git-gui-panel.md"]:
    target_files.append(f"docs/Screens/{scr}")

print(f"Auditing TypeScript blocks across {len(target_files)} files...")

all_ts_interfaces = []

for tf in sorted(target_files):
    with open(tf, "r", encoding="utf-8") as f:
        content = f.read()
    
    ts_blocks = re.findall(r'```(?:typescript|ts)\s*(.*?)\s*```', content, re.DOTALL)
    for idx, tb in enumerate(ts_blocks, 1):
        # find interface or type
        interfaces = re.findall(r'(?:export\s+)?(?:interface|type)\s+([A-Za-z0-9_]+)', tb)
        if interfaces:
            all_ts_interfaces.append((tf, interfaces, tb))

print(f"Found {len(all_ts_interfaces)} TypeScript blocks with interfaces.")
for tf, ifaces, tb in all_ts_interfaces:
    print(f"\n{tf} -> {ifaces}")
