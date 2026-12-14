"""Re-run final Web regressions; keep device/persistent checks separate."""
from pathlib import Path
import subprocess,sys
root=Path(__file__).resolve().parents[1]
commands=[[sys.executable,'tools/build_preview.py']]+[['node',f'tests/{x}.mjs'] for x in ['domain_test','m45_domain_test','m67_domain_test']]+[[sys.executable,f'tests/{x}.py'] for x in ['regression_m01_m09','regression_m23_m09','regression_m45_m09','regression_m67_m09','m89_browser_test','m89_perf_test']]
failed=[]
for cmd in commands:
 print('RUN',*cmd,flush=True)
 if subprocess.run(cmd,cwd=root).returncode:failed.append(cmd)
print('FAILED:',failed)
sys.exit(bool(failed))
