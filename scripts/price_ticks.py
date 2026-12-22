"""Windows 计划任务入口，使用 pythonw 隐藏子进程并保留退出状态。"""

import subprocess
import sys
from datetime import datetime
from pathlib import Path

if __name__ == "__main__":
    node, root, watch = sys.argv[1:]
    with (Path(root) / "ticks.log").open("a", encoding="utf-8") as log:
        print(datetime.now().isoformat(), "开始", file=log, flush=True)
        result = subprocess.run(
            [node, str(Path(__file__).with_name("price-tiers.mjs")), root, watch, "run"],
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            stdout=log, stderr=subprocess.STDOUT, check=False,
        )
        print(datetime.now().isoformat(), result.returncode, file=log)
        sys.exit(result.returncode)
