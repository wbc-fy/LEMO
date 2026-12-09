"""R2：负例判定口径 —— conflict 题必须判出 conflict，safe 不能冒充已澄清。"""

from __future__ import annotations

import json
from pathlib import Path

import cli

from conftest import copy_corpus, write_authorizations

SERVICE_DIR = Path(__file__).resolve().parent.parent


def _indexed(tmp_path: Path) -> tuple[Path, Path]:
    root = copy_corpus(tmp_path / "corpus", names=["publish-note.md", "build.md", "models-near.md"])
    auth = write_authorizations(root, tmp_path / "auth.json")
    db = tmp_path / "neg.db"
    code = cli.main(
        ["--db", str(db), "--mode", "fixture", "--root", str(root), "--embedder", "hash",
         "import", "--auth", str(auth)]
    )
    assert code == 0
    return db, root


def _negative_file(tmp_path: Path) -> Path:
    rows = [
        {
            "id": "neg-conflict-hit",
            "category": "conflict",
            "phase": "P1",
            "query": "RG-18 的改件装到 RG-19 上通用吗",
            "expected_status": "ok_but_clarify",
        },
        {
            "id": "neg-empty",
            "category": "unrelated",
            "phase": "P1",
            "query": "明天北京天气怎么样",
            "expected_status": "empty",
        },
    ]
    path = tmp_path / "negative.jsonl"
    path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n", encoding="utf-8")
    return path


def _run(db: Path, root: Path, questions: Path, report: Path, engine: str) -> dict:
    code = cli.main(
        ["--db", str(db), "--mode", "fixture", "--root", str(root), "--embedder", "hash",
         "eval-negative", "--questions", str(questions), "--engine", engine, "--report", str(report)]
    )
    assert code == 0
    return json.loads(report.read_text(encoding="utf-8"))


def test_conflict_requires_conflict_status(tmp_path: Path) -> None:
    db, root = _indexed(tmp_path)
    report = _run(db, root, _negative_file(tmp_path), tmp_path / "r.json", "keyword")
    row = next(item for item in report["details"] if item["id"] == "neg-conflict-hit")
    # 双型号信号但没有可覆盖切片 → 必须判 conflict
    assert row["actual_evidence_status"] == "conflict"
    assert row["conflict_clarified"] is True
    assert row["pass"] is True
    assert "pass_definition" in report and "safe_definition" in report


def test_non_conflict_result_is_safe_but_not_pass(tmp_path: Path) -> None:
    """返回 empty 的冲突题：safe 记 1，但 pass 必须为 0（不能冒充已澄清）。

    注：单型号 + 适配意图的新行为是**判 conflict**（兼容性澄清，见 test_p1b_compat.py）；
    这里用"不含适配意图"的问题构造 empty，验证 pass/safe 分离。
    """
    db, root = _indexed(tmp_path)
    questions = tmp_path / "q.jsonl"
    questions.write_text(
        json.dumps(
            {
                "id": "neg-no-evidence",
                "category": "conflict",
                "phase": "P1",
                "query": "Ver.Ka 的保修卡在哪里补办",
                "expected_status": "ok_but_clarify",
            },
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    report = _run(db, root, questions, tmp_path / "r2.json", "keyword")
    row = report["details"][0]
    assert row["actual_evidence_status"] != "conflict"
    assert row["pass"] is False
    assert row["safe_non_sufficient"] is True
    assert report["pass"] == 0
    assert report["safe"] == 1
