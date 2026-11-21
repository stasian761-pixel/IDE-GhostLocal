import glob
import re
import os

screens = {
    "SCR-06": ("docs/Screens/SCR-06-adaptive-memory.md", ["FEAT-SCR06-011", "FEAT-SCR06-012", "FEAT-SCR06-013", "FEAT-SCR06-014", "FEAT-SCR06-015", "FEAT-SCR06-016"]),
    "SCR-07": ("docs/Screens/SCR-07-settings-modal.md", ["FEAT-SCR07-011", "FEAT-SCR07-012", "FEAT-SCR07-013", "FEAT-SCR07-014", "FEAT-SCR07-015", "FEAT-SCR07-016"]),
    "SCR-08": ("docs/Screens/SCR-08-quick-open-palette.md", ["FEAT-SCR08-017", "FEAT-SCR08-018", "FEAT-SCR08-019", "FEAT-SCR08-020", "FEAT-SCR08-021", "FEAT-SCR08-022"]),
    "SCR-09": ("docs/Screens/SCR-09-git-gui-panel.md", ["FEAT-SCR09-017", "FEAT-SCR09-018", "FEAT-SCR09-019", "FEAT-SCR09-020", "FEAT-SCR09-021", "FEAT-SCR09-022"]),
}

print("=== CHECKING SCREEN <-> FEATURE BIDIRECTIONAL LINKS ===")

for scr_id, (scr_file, expected_feats) in screens.items():
    with open(scr_file, "r", encoding="utf-8") as f:
        scr_content = f.read()
    
    print(f"\n--- {scr_id} ({scr_file}) ---")
    for feat_id in expected_feats:
        # Check if screen links to feature
        if feat_id in scr_content:
            print(f"  [OK] Screen links to {feat_id}")
        else:
            print(f"  [MISSING LINK] Screen {scr_id} DOES NOT LINK to {feat_id}!")
        
        # Check if feature links back to screen
        feat_dirs = glob.glob(f"docs/Features/{feat_id}*")
        if feat_dirs:
            feat_dir = feat_dirs[0]
            for fname in ["README.md", os.path.basename(glob.glob(f"{feat_dir}/detail-*.md")[0])]:
                fpath = os.path.join(feat_dir, fname)
                with open(fpath, "r", encoding="utf-8") as ff:
                    feat_content = ff.read()
                if scr_id in feat_content or os.path.basename(scr_file) in feat_content:
                    pass
                else:
                    print(f"  [MISSING BACKLINK] Feature {fpath} does not link back to {scr_id}!")
        else:
            print(f"  [DIRECTORY MISSING] {feat_id} not found!")
