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

# Check public web availability and both GitHub Container Registry namespaces.
import urllib.request
import urllib.parse
import urllib.error

def request(url, headers=None):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {"User-Agent":"GitHub-Account-Audit"}), timeout=20) as response:
            return response.status, response.geturl(), response.read(400000)
    except urllib.error.HTTPError as exc:
        return exc.code, url, b""
    except Exception:
        return 0, url, b""

urls = [
    "https://monsterport.com/", "https://queue.monsterport.com/",
    "https://work.monsterport.com/", "https://chat.monsterport.com/",
    "https://arena.monsterport.com/", "https://discount.monsterport.com/",
    "https://lab-google.github.io/LINE/booking/",
    "https://lab-google.github.io/Work/",
    "https://lab-google.github.io/Chat/",
    "https://lab-google.github.io/Address/",
    "https://lab-google.github.io/Address/data/manifest.json",
    "https://lab-google.github.io/ctee-line-bot/",
    "https://lab-google.github.io/ctee-line-bot/keywords.html",
    "https://lab-google.github.io/MonsterArena/",
    "https://lab-google.github.io/Gift/",
    "https://lab-google.github.io/Xtank/",
    "https://lab-google.github.io/audiobook-generator/",
    "https://lab-google.github.io/OpenData/tender-intelligence-web/",
]
def web_check(url):
    code, final, _ = request(url)
    return {"url":url,"http":code,"final":final}
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
    for row in executor.map(web_check, urls):
        print("WEB_CHECK " + json.dumps(row), flush=True)

digest = "sha256:8c6b974d2a62daa17234d0d05729db071c9bbb75ca88dbd18964f6f2cf7e7fb0"
for owner in ("hub-"+"google","lab-google"):
    name = owner + "/audiobook-worker"
    q = urllib.parse.urlencode({"service":"ghcr.io","scope":"repository:"+name+":pull"})
    code, _, body = request("https://ghcr.io/token?"+q)
    if code == 200:
        token = json.loads(body).get("token")
        code, _, _ = request("https://ghcr.io/v2/"+name+"/manifests/"+digest, {
            "Authorization":"Bearer "+token,
            "Accept":"application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.docker.distribution.manifest.list.v2+json",
        })
    print("GHCR_CHECK " + json.dumps({"owner":owner,"http":code}), flush=True)
