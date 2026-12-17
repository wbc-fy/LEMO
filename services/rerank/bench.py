"""每个模型用独立进程，按相同顺序逐查询测量热启动后的耗时。"""
import json
import sys
import time
from pathlib import Path
import psutil
from engine import Engine

root = Path(sys.argv[1])
model = sys.argv[2]
folder = root / sys.argv[3] if len(sys.argv)>3 else root
cases = json.loads((folder / "cases.json").read_text(encoding="utf-8"))
start = time.perf_counter()
engine = Engine(root, model)
engine.score("白色机甲", ["白色重装机甲", "红色少女"])
cold = time.perf_counter()-start
results = []
for case in cases:
    start = time.perf_counter()
    cpu = time.process_time()
    scores = engine.score(case["query"], [r["document"] for r in case["rows"]])
    results.append(dict(scores=scores, seconds=time.perf_counter()-start,
                        cpu=time.process_time()-cpu))
    print(model, len(results), results[-1]["seconds"], flush=True)
info = psutil.Process().memory_info()
if hasattr(info, "peak_wset"):
    peak = info.peak_wset
else:
    import resource
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024
(folder / (model + ".json")).write_text(json.dumps(dict(cold=cold, peak=peak, rss=info.rss,
                                                      results=results)), encoding="utf-8")
