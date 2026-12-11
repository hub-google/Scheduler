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
            # Log paths only, never file contents or credentials.
            return {"repo":repo,"branch":branch,"sha":sha,"tracked_files":count,"matches":paths}
        except Exception as exc:
            return {"repo":repo,"error":type(exc).__name__}
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
    for row in executor.map(check, REPOS):
        print("ACCOUNT_AUDIT " + json.dumps(row, ensure_ascii=False), flush=True)
