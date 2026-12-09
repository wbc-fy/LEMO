"""R5 评测器：候选召回 vs 证据召回、严格段落匹配、默认 top_k=5。"""

from __future__ import annotations

import json
from pathlib import Path

import cli
from knowledge.importer import import_authorized, load_authorizations
from knowledge.store import Store

from conftest import write_authorizations

FILLER = "这是与问题无关的填充内容。" * 24


def _build_case(tmp_path: Path) -> tuple[Path, Path, Path]:
    root = tmp_path / "corpus"
    root.mkdir()
    (root / "long.md").write_text(
        "# 长文\n\n## 长文测试\n\n发布笔记时有几个限制。" + FILLER + "\n\n单帖最多 9 张图。\n",
        encoding="utf-8",
    )
    auth = write_authorizations(root, tmp_path / "auth.json", source_url="/help")
    db = tmp_path / "index.db"
    store = Store(db, mode="fixture", namespace=cli.namespace_for("fixture", root))
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert report.totals["failed"] == 0
    store.close()

    questions = tmp_path / "questions.jsonl"
    questions.write_text(
        json.dumps(
            {
                "id": "help-001",
                "group": "site_help",
                "split": "core",
                "enabled": True,
                "question": "发布笔记时图片有什么限制？",
                "answer_status": "verified",
                "expected_answer": "单帖最多 9 张图。",
                "answer_points": ["最多 9 张图"],
                "forbidden_claims": [],
                "auto_hints": {"include": ["9"], "exclude": []},
                "expect": "answer",
                "retrieval_evaluated": True,
                "retrieval_evidence": [
                    {
                        "evidence_id": "ev-long-1",
                        "doc": "long.md",
                        "section": "长文测试",
                        "anchor": "单帖最多 9 张图",
                        "anchor_kind": "quote",
                    }
                ],
                "verification": [],
                "allow_unknown": False,
                "product_ids": [],
                "blocked_reason": None,
            },
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    return root, db, questions


def test_candidate_vs_evidence_recall(tmp_path: Path) -> None:
    root, db, questions = _build_case(tmp_path)
    report_path = tmp_path / "report.json"
    code = cli.main(
        [
            "--db",
            str(db),
            "--mode",
            "fixture",
            "--root",
            str(root),
            "eval",
            "--engine",
            "keyword",
            "--questions",
            str(questions),
            "--report",
            str(report_path),
        ]
    )
    assert code == 0
    payload = json.loads(report_path.read_text(encoding="utf-8"))
    summary = payload["summary"]
    assert summary["top_k"] == 5
    assert summary["denominator"] == 1
    assert summary["numerator"]["candidate"] == 1
    assert summary["numerator"]["evidence"] == 0
    assert summary["candidate_recall@5"] == 1.0
    assert summary["evidence_recall@5"] == 0.0

    detail = payload["details"][0]
    assert detail["candidate_hit"] is True
    assert detail["evidence_hit"] is False
    assert detail["matched_candidate"] == ["ev-long-1"]
    assert detail["matched_evidence"] == []


def test_metric_names_follow_k(tmp_path: Path) -> None:
    root, db, questions = _build_case(tmp_path)
    report_path = tmp_path / "report3.json"
    code = cli.main(
        [
            "--db",
            str(db),
            "--mode",
            "fixture",
            "--root",
            str(root),
            "eval",
            "--engine",
            "keyword",
            "--questions",
            str(questions),
            "--top-k",
            "3",
            "--report",
            str(report_path),
        ]
    )
    assert code == 0
    summary = json.loads(report_path.read_text(encoding="utf-8"))["summary"]
    assert "candidate_recall@3" in summary
    assert "evidence_recall@3" in summary
    assert "candidate_recall@5" not in summary


def test_section_match_is_strict() -> None:
    assert cli._section_matches("图片数量", "图片数量")
    assert not cli._section_matches("长文测试 > 图片数量", "图片数量")
    assert not cli._section_matches("别的章节", "图片数量")
