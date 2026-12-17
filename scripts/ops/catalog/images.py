"""乐模应用镜像保留策略。默认预览，定时器显式使用 --apply。"""
import argparse
import datetime
import json
from pathlib import Path
import re
import subprocess
import time

if __package__:
    from .pressure import Deferred, check
else:
    from pressure import Deferred, check

APPS = {"lemo-web", "lemo-worker", "lemo-pocketbase"}
STATE = Path("/var/lib/lemo-images/known.json")
RELEASE = re.compile(r"(?:before-|rollback-|pre-|major\d|catalog-|cap\d|release-)[\w.-]+|[0-9a-f]{7,40}")


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True, timeout=45).strip()


def inventory():
    items = {}
    for row in docker("image", "ls", "--no-trunc", "--format",
                      "{{.ID}} {{.Repository}} {{.Tag}} {{.CreatedAt}}").splitlines():
        uid, repo, tag, day, clock, offset, *_ = row.split()
        if not re.fullmatch("sha256:[a-f0-9]{64}", uid):
            raise ValueError("镜像 ID 无效")
        created = datetime.datetime.strptime(f"{day} {clock} {offset}", "%Y-%m-%d %H:%M:%S %z")
        tags = items.setdefault(uid, (created.timestamp(), set()))[1]
        if repo != "<none>":
            tags.add(repo+":"+tag)
    return items


def plan(items, previous, protected, now):
    known = {}
    keep = set(protected)
    for uid, (born, tags) in sorted(items.items(), key=lambda pair: -pair[1][0]):
        repos = {name.rsplit(":", 1)[0] for name in tags}
        if len(repos) > 1:
            continue
        app = next(iter(repos), previous.get(uid))
        if app not in APPS:
            continue
        if sum(value == app for value in known.values()) < 5:
            keep.add(uid)
        known[uid] = app
        if born > now-7*86400 or any(not RELEASE.fullmatch(t.rsplit(":", 1)[1]) for t in tags):
            keep.add(uid)
    return known, [uid for uid in reversed(known) if uid not in keep]


def active():
    ids = docker("ps", "-aq", "--no-trunc").split()
    return set(docker("inspect", "--format", "{{.Image}}", *ids).split()) if ids else set()


def cleanup(apply):
    check("images")
    items = inventory()
    known, candidates = plan(items, json.loads(STATE.read_bytes()) if STATE.exists() else {},
                             active(), time.time())
    print(json.dumps(dict(apply=apply, tracked=len(known), eligible=len(candidates))), flush=True)
    if not apply:
        return
    temp = STATE.with_suffix(".new")
    temp.write_text(json.dumps(known))
    temp.replace(STATE)
    for uid in candidates[:10]:
        check("images")
        tags = items[uid][1]
        if uid in active():
            continue
        current = json.loads(docker("image", "inspect", uid, "--format", "{{json .RepoTags}}"))
        if set(current or []) != tags:
            continue
        # 只移除原清单中的标签。禁止强制删除和递归清理父镜像。
        for ref in sorted(tags) or [uid]:
            if docker("image", "inspect", ref, "--format", "{{.Id}}") != uid:
                break
            print(docker("image", "rm", "--no-prune", ref), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    try:
        cleanup(parser.parse_args().apply)
    except Deferred as pause:
        print(json.dumps(pause.event))
