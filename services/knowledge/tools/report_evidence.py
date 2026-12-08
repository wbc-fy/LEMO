"""R2/R3：实验数据一致性与负例细节报告。

- 读 `$LEMO_MODELS_ROOT/container_soak*.json`：每轮独立文件、各自环境与时间，不混合。
- 区分成功请求与 503 的延迟分布。
- 负例报告补齐 `status / evidence_status / hits / conflict_clarified`。
"""

from __future__ import annotations

import json
import os
import pathlib
import statistics
import sys
import time

SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
MODELS = pathlib.Path(os.getenv("LEMO_MODELS_ROOT", r"E:\LEMO-models"))
OUT = REPO / "docs/audit/experiments/p1b-2026-12-09"


def load(name: str, default):
    path = MODELS / name
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else default


def soak_rounds() -> list[dict]:
    """每一轮 soak 都是独立文件（container_soak.roundN.json），不做合并平均。"""
    rounds = []
    for path in sorted(MODELS.glob("container_soak*.json")):
        payload = json.loads(path.read_text(encoding="utf-8"))
        payload["_source"] = path.name
        payload["_mtime"] = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(path.stat().st_mtime))
        rounds.append(payload)
    return rounds


def summarize_round(payload: dict) -> dict:
    codes = payload.get("codes") or []
    lats = payload.get("latencies_ms") or []
    ok = [ms for code, ms in zip(codes, lats) if code == 200]
    err = [ms for code, ms in zip(codes, lats) if code != 200]
    return {
        "source": payload.get("_source"),
        "recorded_at": payload.get("_mtime"),
        "sequential_ok": payload.get("sequential_ok"),
        "concurrent_ok": payload.get("concurrent_ok"),
        "concurrent_codes": payload.get("concurrent_codes"),
        "final_ok": payload.get("final_ok"),
        "p50_ms_200": round(statistics.median(ok), 1) if ok else None,
        "p95_ms_200": round(sorted(ok)[max(0, int(len(ok) * 0.95) - 1)], 1) if ok else None,
        "max_ms_200": round(max(ok), 1) if ok else None,
        "count_200": len(ok),
        "count_non200": len(err),
        "max_ms_non200": round(max(err), 1) if err else None,
        "memory": {
            "warm": payload.get("warm"),
            "after_sequential": payload.get("after_sequential"),
            "after_concurrent": payload.get("after_concurrent"),
            "final": payload.get("final"),
        },
        "environment": payload.get("measurement"),
        "note": "每轮独立记录；不与其他轮次合并平均。",
    }


def negative_details() -> dict:
    """从逐题结果里提取每类负例的实际 status / evidence_status / 命中数。"""
    report = {}
    for model, name in (("bge-small-zh-v1.5", "per-question-small.json"), ("bge-m3", "per-question-m3.json")):
        path = OUT / name
        if not path.is_file():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        per_engine = {}
        for engine, block in data.items():
            rows = []
            for row in block.get("negative", []):
                rows.append(
                    {
                        "id": row["id"],
                        "expected": row["expected"],
                        "actual_evidence_status": row.get("actual_evidence_status"),
                        "actual_status": row.get("actual_status"),
                        "hits": row.get("hits"),
                        "conflict_clarified": row.get("conflict_clarified"),
                        "pass": row["pass"],
                    }
                )
            per_engine[engine] = rows
        report[model] = per_engine
    return report


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    rounds = [summarize_round(item) for item in soak_rounds()]
    (OUT / "container-soak-rounds.json").write_text(
        json.dumps({"rounds": rounds, "note": "每轮独立；区分 200 与 503 的延迟"}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    neg = negative_details()
    (OUT / "negative-details.json").write_text(
        json.dumps(neg, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps({"soak_rounds": len(rounds), "negative_models": list(neg)}, ensure_ascii=False))
    for row in rounds:
        print(row["source"], row["sequential_ok"], row["concurrent_ok"], row["p50_ms_200"], row["p95_ms_200"], row["max_ms_200"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
