import glob
import re

files_06 = sorted(glob.glob('docs/Features/FEAT-SCR06-*/*.md'))

for f in files_06:
    print(f"\n=================== {f} ===================")
    with open(f, 'r', encoding='utf-8') as fp:
        txt = fp.read()
    
    # Check DDL references
    ddl_refs = re.findall(r'(?:DDL-\d+|learned_rules|indexed_files|code_chunks|chunk_embeddings|rule_conflicts|episodic_memory_events)', txt)
    print("DDL entities mentioned:", set(ddl_refs))
    
    # Check threads & cores
    th_matches = re.findall(r'.*(?:поток|ядер|core|thread|rayon|avx2).*', txt, re.IGNORECASE)
    for m in th_matches:
        if any(w in m.lower() for w in ['8..11', '8-11', 'xeon', '4 поток', '4 ядер', 'avx2']):
            print("CPU/Threads mention:", m.strip())

    # Check SLA
    sla_matches = re.findall(r'.*(?:1200|1800|4000|sla|p50|p95|таймаут).*', txt, re.IGNORECASE)
    for m in sla_matches:
        if any(w in m.lower() for w in ['1200', '1800', '4000', 'p50', 'p95']):
            print("SLA mention:", m.strip())
