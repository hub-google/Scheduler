#!/usr/bin/env python3
"""Read-only audit of current public default branches, without code search indexes."""
import concurrent.futures
import json
import pathlib
import subprocess
import tempfile

REPOS = ["lab-google/eat-what","lab-google/JX3","lab-google/Qingming","lab-google/ctee-line-bot","lab-google/FoodiePin","lab-google/TICKET2","lab-google/MonsterArena","lab-google/audiobook-generator","lab-google/DarkChess-NNUE","lab-google/kids-number-learning","lab-google/LongVideo","lab-google/Xtank","lab-google/LINE","lab-google/OpenData","lab-google/Taiwan-History","lab-google/WorkSite","lab-google/rea","lab-google/Chat","lab-google/Chance","lab-google/Record","lab-google/Record2","lab-google/test","lab-google/AER","lab-google/ChatBot","lab-google/MonsterPort","lab-google/Harness","lab-google/Address","lab-google/Work","lab-google/Scheduler","lab-google/Gift","fafagoback/AudioBook","fafagoback/FoodRadar-TW","fafagoback/FoodRadar"]
NEEDLE = "hub-" + "google"

def check(repo):
    with tempfile.TemporaryDirectory() as tmp:
        try:
            result = subprocess.run(["git", "clone", "--quiet", "--depth=1", "--no-tags", "https://github.com/" + repo + ".git", tmp], capture_output=True, text=True, timeout=150)
            if result.returncode:
                return {"repo": repo, "error": result.stderr[-200:]}
            branch = subprocess.check_output(["git","branch","--show-current"],cwd=tmp,text=True).strip()
            sha = subprocess.check_output(["git","rev-parse","HEAD"],cwd=tmp,text=True).strip()
            count = len(subprocess.check_output(["git","ls-files","-z"],cwd=tmp).split(b"\0"))-1
            result = subprocess.run(["git","grep","-I","-i","-l","-z","-F",NEEDLE,"--"],cwd=tmp,capture_output=True)
            if result.returncode not in (0,1):
                return {"repo":repo,"error":"git grep failed"}
            paths = [p.decode("utf-8","replace") for p in result.stdout.split(b"\0") if p]
            import re
            findings = []
            for p in paths:
                if p == ".github/scripts/migrate-github-pages-account.py":
                    continue
                try:
                    data = (pathlib.Path(tmp) / p).read_text(encoding="utf-8")
                except (UnicodeError, OSError):
                    continue
                # Print only matched identifier contexts (not whole lines or secrets).
                github = re.compile(r'(?i)(?:hub-google\\.github\\.io|(?:github\\.com|api\\.github\\.com/repos|raw\\.githubusercontent\\.com|codeload\\.github\\.com|github\\.com:|github\\.com%2[fF]|github\\.com/repos)/?hub-google(?=[/:%?#"\'\\s]|$))')
                tokens = sorted(set(m.group(0) for m in github.finditer(data)))
                # Identify owner/repo strings separately: they can belong to other providers.
                slugs = sorted(set(re.findall(r'(?i)hub-google/[A-Za-z0-9_.-]+', data)))
                # Never print arbitrary surrounding data or values.
                findings.append({"path":p,"github":len(github.findall(data)),"slugs":slugs[:25],"other":len(re.findall(r'(?i)hub-google',data))-len(github.findall(data))})
            return {"repo":repo,"branch":branch,"sha":sha,"tracked_files":count,"findings":findings}
        except Exception as exc:
            return {"repo":repo,"error":type(exc).__name__}
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
    for row in executor.map(check, REPOS):
        print("ACCOUNT_AUDIT " + json.dumps(row, ensure_ascii=False), flush=True)
