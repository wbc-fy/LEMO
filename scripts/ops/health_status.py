"""只读取最后一次巡检的摘要。缺少、损坏或过期的报告不能代表当前状态。"""
import argparse
import json
from pathlib import Path
import sys
import time

REPORT = Path("/var/lib/lemo-project-health/latest.json")
KEYS = ("cabinetWrite1h", "uploadJobs", "localBackup", "offsiteCopy", "productionDrill")
MAX_BYTES = 16 * 1024
# 每 15 分钟一次，另留 5 分钟给负载、定时合并和停机补跑。
MAX_AGE = 20 * 60


def summarize(raw, now):
    try:
        if len(raw) > MAX_BYTES:
            raise ValueError()
        data = json.loads(raw)
        at = data["at"]
        checks = data["checks"]
        if type(at) is not int or not 0 < at <= now or not isinstance(checks, dict) or set(checks) != set(KEYS):
            raise ValueError()
        if now - at >= MAX_AGE:
            return 3, {"state": "stale", "ageSec": now - at}
        states = {key: checks[key]["state"] for key in KEYS}
        if not all(state in ("ok", "attention", "unknown") for state in states.values()):
            raise ValueError()
    except (ValueError, TypeError, KeyError, RecursionError):
        return 3, {"state": "invalid"}
    # 只允许固定项目名和枚举值出现在摘要，额外输入不能透传到账户终端或日志。
    attention = [key for key, state in states.items() if state == "attention"]
    unknown = [key for key, state in states.items() if state == "unknown"]
    code = 1 if attention else 2 if unknown else 0
    return code, {"state": ("ok", "attention", "unknown")[code], "at": at, "ageSec": now - at,
                  "attention": attention, "unknown": unknown}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", nargs="?", default=str(REPORT), help="报告路径，传入 - 从标准输入读取")
    args = parser.parse_args()
    try:
        if args.report == "-":
            raw = sys.stdin.buffer.read(MAX_BYTES + 1)
        else:
            with Path(args.report).open("rb") as stream:
                raw = stream.read(MAX_BYTES + 1)
        code, summary = summarize(raw, int(time.time()))
    except OSError:
        code, summary = 3, {"state": "unavailable"}
    print(json.dumps(summary))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
