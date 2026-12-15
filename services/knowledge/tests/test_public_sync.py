"""仅在临时目录使用测试向量，复现前端与检索跨版本更新。"""
import json
import shutil
import sqlite3
from pathlib import Path
from contextlib import closing

import pytest

from knowledge.embedding import HashEmbedder
from knowledge.sync import build


class CountingEmbedder(HashEmbedder):
    def __init__(self):
        super().__init__(64)
        self.count = 0

    def embed_documents(self, texts):
        self.count += len(texts)
        return super().embed_documents(texts)


def test_incremental_release(tmp_path):
    repo = Path(__file__).resolve().parents[3]
    lib = tmp_path / "inputs"
    data = lib / "models/data"
    shutil.copytree(repo / "src/lib/models/data", data)
    config = lib / "public-business.json"
    shutil.copyfile(repo / "src/lib/public-business.json", config)
    help_dir = tmp_path / "help"
    shutil.copytree(repo / "docs/help", help_dir)
    release = tmp_path / "meta"
    active = release / "current.json"
    db = tmp_path / "snapshots"
    embedder = CountingEmbedder()

    def sync(publish=True):
        return build(lib, help_dir, db, release, embedder, publish=publish, mode="fixture")

    def texts(version, name):
        with closing(sqlite3.connect(db / version["key"] / (name + ".db"))) as conn:
            return "\n".join(row[0] for row in conn.execute("SELECT text FROM chunks"))

    initial, first = sync(False)
    assert not active.exists()
    assert first["help"]["imported"] >= 19 and first["models"]["imported"] > 70
    embedder.count = 0
    assert sync() == (initial, {})
    assert sync() == (initial, {})
    assert embedder.count == 0

    settings = json.loads(config.read_bytes())
    settings["glbMB"] += 11
    settings["profile"]["label"] = "测试变更资料"
    config.write_text(json.dumps(settings))
    changed, changes = sync()
    assert changed["versions"]["models"] == initial["versions"]["models"]
    assert changes["help"]["updated"] == 3
    def chunks(version):
        with closing(sqlite3.connect(db / version["key"] / "help.db")) as conn:
            return set(conn.execute("SELECT doc_id, text FROM chunks"))

    assert embedder.count == len(chunks(changed) - chunks(initial)) > 0
    help_text = texts(changed, "help").lower()
    assert f"{settings['glbMB']}mb" in help_text and "测试变更资料" in help_text
    assert "测试变更资料" not in texts(initial, "help")

    batch = data / "batch-1.json"
    rows = json.loads(batch.read_bytes())
    old = rows.pop()
    rows[0]["aliases"].append("新增可见别名")
    batch.write_text(json.dumps(rows))
    new_batch = data / "batch-999999.json"
    new = dict(rows[0], canonicalId="bandai-rg-1-144-9999999", itemNo="9999999",
               series="RG", scale="1/144", nameZh="新增公开样例")
    draft = dict(new, publication="pending", nameZh="不应进入索引")
    new_batch.write_text(json.dumps([new, draft]))
    embedder.count = 0
    next_version, changes = sync()
    assert embedder.count == 2
    assert changes["models"]["revoked"] == 1
    assert next_version["versions"]["help"] == changed["versions"]["help"]
    models = texts(next_version, "models")
    assert "新增公开样例" in models and "新增可见别名" in models
    assert "不应进入索引" not in models
    with closing(sqlite3.connect(db / next_version["key"] / "models.db")) as conn:
        assert not conn.execute("SELECT 1 FROM docs WHERE source_id=?",
                                ("docs/models/profiles/" + old["canonicalId"] + ".md",)).fetchone()

    stable = active.read_bytes()
    for invalid in ([new, new], [dict(new, source="https://invalid.example")]):
        new_batch.write_text(json.dumps(invalid))
        with pytest.raises(ValueError):
            sync()
        assert active.read_bytes() == stable

    # 退回历史来源，直接复用先前验证过的双库。
    shutil.copyfile(repo / "src/lib/models/data/batch-1.json", batch)
    new_batch.unlink()
    assert sync() == (changed, {})
    assert json.loads(active.read_bytes()) == changed
    enabled = settings["privateMessages"]
    settings["privateMessages"] = False
    config.write_text(json.dumps(settings))
    disabled, _ = sync()
    assert "私信" not in texts(disabled, "help")
    settings["privateMessages"] = enabled
    config.write_text(json.dumps(settings))
    assert sync() == (changed, {})
    (help_dir / "profile.md").write_text("unauthorized")
    with pytest.raises(ValueError):
        sync()
    assert json.loads(active.read_bytes()) == changed
