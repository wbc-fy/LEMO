"""Windows 后台入口。计划任务按名称禁止重入，两个队列写各自的状态。"""

import json
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path


def run(node, root, watch, mode="run"):
    history = mode == "history"
    if mode not in ("run", "continuous", "history"):
        raise ValueError("无效采集模式")
    script = "price-history.mjs" if history else "price-tiers.mjs"
    args = [node, str(Path(__file__).with_name(script)), root, watch, "run"]
    if mode == "continuous":
        args.append("--continuous")
    log_path = Path(root) / ("history.log" if history else "ticks.log")
    with log_path.open("a", encoding="utf-8") as log:
        while True:
            print(datetime.now().isoformat(), mode, "开始", file=log, flush=True)
            result = subprocess.run(
                args, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                stdout=log, stderr=subprocess.STDOUT, check=False,
            )
            print(datetime.now().isoformat(), result.returncode, file=log, flush=True)
            if result.returncode or mode == "run":
                return result.returncode
            status = Path(root) / ("history-status.json" if history else "continuous.json")
            if not json.loads(status.read_text(encoding="utf-8"))["more"]:
                return 0
            time.sleep(4)


if __name__ == "__main__":
    sys.exit(run(*sys.argv[1:]))
