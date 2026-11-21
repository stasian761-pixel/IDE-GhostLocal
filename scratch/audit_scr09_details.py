import glob
import re

files_09 = sorted(glob.glob('docs/Features/FEAT-SCR09-*/*.md'))

for f in files_09:
    print(f"\n=================== {f} ===================")
    with open(f, 'r', encoding='utf-8') as fp:
        txt = fp.read()
    
    # Check shortcuts
    sc_matches = re.findall(r'.*(?:Ctrl\+|шорткат|горяч|Ctrl\s*\+).*', txt, re.IGNORECASE)
    for m in sc_matches[:5]:
        print("Shortcut mention:", m.strip()[:100])
    
    # Check lock and fetch
    lf_matches = re.findall(r'.*(?:lock|fetch|фонов|offline|air-gapped|precommit|entropy).*', txt, re.IGNORECASE)
    for m in lf_matches[:5]:
        print("Lock/Fetch mention:", m.strip()[:100])
