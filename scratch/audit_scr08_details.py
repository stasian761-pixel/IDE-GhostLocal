import glob
import re

files_08 = sorted(glob.glob('docs/Features/FEAT-SCR08-*/*.md'))

for f in files_08:
    print(f"\n=================== {f} ===================")
    with open(f, 'r', encoding='utf-8') as fp:
        txt = fp.read()
    
    # Check shortcuts
    sc_matches = re.findall(r'.*(?:Ctrl\+|шорткат|горяч|Ctrl\s*\+).*', txt, re.IGNORECASE)
    for m in sc_matches[:5]:
        print("Shortcut mention:", m.strip()[:100])
    
    # Check threads & cores
    th_matches = re.findall(r'.*(?:поток|ядер|core|thread|rayon|avx2).*', txt, re.IGNORECASE)
    for m in th_matches[:5]:
        print("Thread/CPU mention:", m.strip()[:100])

    # Check SLA
    sla_matches = re.findall(r'.*(?:sla|p50|p95|таймаут|мс|ms).*', txt, re.IGNORECASE)
    for m in sla_matches[:5]:
        print("SLA/Timing mention:", m.strip()[:100])
