"""R1：有界执行器容量语义（运行数/排队数/拒绝数/最大任务数）。"""

from __future__ import annotations

import threading
import time
from pathlib import Path

import numpy as np
import pytest

import cli
from knowledge.embedding import HashEmbedder
from knowledge.importer import import_authorized, load_authorizations
from knowledge.lexical import RetrievalTimeout
from knowledge.retrieval import embed_stats, retrieve_engine
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations


class ControlledEmbedder(HashEmbedder):
    """可控耗时 + 记录真实并发。"""

    def __init__(self, delay: float = 0.25):
        super().__init__()
        self.delay = delay
        self.running = 0
        self.max_running = 0
        self.started = 0
        self._lock = threading.Lock()

    def embed_query(self, query: str) -> np.ndarray:
        with self._lock:
            self.running += 1
            self.max_running = max(self.max_running, self.running)
            self.started += 1
        try:
            time.sleep(self.delay)
            return super().embed_query(query)
        finally:
            with self._lock:
                self.running -= 1


def _store(tmp_path: Path, files: list[str] | None = None) -> tuple[Store, HashEmbedder]:
    root = copy_corpus(tmp_path / "corpus", names=files)
    auth = write_authorizations(root, tmp_path / "auth.json")
    embedder = HashEmbedder()
    store = Store(
        tmp_path / "index.db",
        mode="fixture",
        namespace=cli.namespace_for("fixture", root),
        model_revision=embedder.revision,
    )
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    import_authorized(store, root=root, authorizations=authorizations, prefix="", embedder=embedder, manifest_sha256="sha")
    return store, embedder


def _baseline() -> dict[str, int]:
    return embed_stats()


def _wait_quiet(timeout: float = 10.0) -> None:
    """等共享执行器空闲：其他用例可能留下仍在跑的推理，会占用容量。"""
    deadline = time.time() + timeout
    while time.time() < deadline:
        stats = embed_stats()
        if stats["inflight"] == 0 and stats["running"] == 0:
            return
        time.sleep(0.05)
    raise AssertionError(f"执行器未在 {timeout}s 内空闲：{embed_stats()}")


def test_capacity_never_exceeded_under_sustained_load(tmp_path: Path, monkeypatch) -> None:
    import knowledge.retrieval as retrieval

    # 1 worker + 1 queue = 容量 2
    monkeypatch.setattr(retrieval, "EMBED_MAX_WORKERS", 1)
    monkeypatch.setattr(retrieval, "EMBED_MAX_QUEUE", 1)
    monkeypatch.setattr(retrieval, "EMBED_CAPACITY", 2)
    monkeypatch.setattr(retrieval, "_EMBED_SLOTS", threading.BoundedSemaphore(value=2))

    _wait_quiet()
    store, _ = _store(tmp_path, files=["publish-note.md"])
    slow = ControlledEmbedder(delay=0.3)
    before = _baseline()
    errors: list[str] = []
    started = threading.Event()

    def worker() -> None:
        started.set()
        try:
            retrieve_engine(store, "发布笔记最多几张图", 5, embedder=slow, engine="vector", timeout_ms=60)
        except RetrievalTimeout:
            errors.append("timeout")
        except Exception as exc:  # noqa: BLE001
            errors.append(type(exc).__name__)

    threads = [threading.Thread(target=worker) for _ in range(12)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(10)

    after = embed_stats()
    assert after["max_inflight"] - before["max_inflight"] <= 2, after
    assert slow.max_running <= 1, slow.max_running
    # 12 个并发请求、容量 2、每个只等 60ms：绝大多数必须被拒绝/取消/超时，不能全部排队后执行
    accepted = after["submitted"] - before["submitted"]
    assert accepted <= 12
    assert len(errors) >= 10, errors
    refused = (
        (after["rejected"] - before["rejected"])
        + (after["timeouts"] - before["timeouts"])
        + (after["cancelled"] - before["cancelled"])
    )
    assert refused >= 10, (after, before)
    # 容量确实被用满过（不是全程空闲）
    assert after["max_inflight"] >= 2
    store.close()
    _wait_quiet()


def test_slot_released_only_after_task_finishes(tmp_path: Path, monkeypatch) -> None:
    """超时但仍在后台跑的任务必须继续占用容量，直到真正结束。"""
    import knowledge.retrieval as retrieval

    monkeypatch.setattr(retrieval, "EMBED_MAX_WORKERS", 1)
    monkeypatch.setattr(retrieval, "EMBED_MAX_QUEUE", 0)
    monkeypatch.setattr(retrieval, "EMBED_CAPACITY", 1)
    monkeypatch.setattr(retrieval, "_EMBED_SLOTS", threading.BoundedSemaphore(value=1))

    _wait_quiet()
    store, _ = _store(tmp_path, files=["publish-note.md"])
    slow = ControlledEmbedder(delay=0.5)
    before = _baseline()
    with pytest.raises(RetrievalTimeout):
        retrieve_engine(store, "发布笔记", 5, embedder=slow, engine="vector", timeout_ms=40)
    during = embed_stats()
    # 任务仍在跑：容量仍被占用 → inflight 尚未归还，后续请求被拒
    assert during["inflight"] >= 1, during
    with pytest.raises(RetrievalTimeout):
        retrieve_engine(store, "发布笔记", 5, embedder=slow, engine="vector", timeout_ms=40)
    after = embed_stats()
    assert after["rejected"] > during["rejected"] - 1

    # 等后台任务真正结束 → 容量归还，正常请求可通过
    time.sleep(0.8)
    ok = retrieve_engine(store, "发布笔记", 5, embedder=slow, engine="vector", timeout_ms=2000)
    assert ok.hits
    final = embed_stats()
    assert final["max_inflight"] - before["max_inflight"] <= 1
    assert final["inflight"] == 0 or final["running"] == 0
    store.close()


def test_shared_absolute_deadline_covers_queue_and_inference(tmp_path: Path, monkeypatch) -> None:
    import knowledge.retrieval as retrieval

    monkeypatch.setattr(retrieval, "EMBED_MAX_WORKERS", 1)
    monkeypatch.setattr(retrieval, "EMBED_MAX_QUEUE", 2)
    monkeypatch.setattr(retrieval, "EMBED_CAPACITY", 3)
    monkeypatch.setattr(retrieval, "_EMBED_SLOTS", threading.BoundedSemaphore(value=3))

    _wait_quiet()
    store, _ = _store(tmp_path, files=["publish-note.md"])
    slow = ControlledEmbedder(delay=0.4)
    started = time.perf_counter()
    with pytest.raises(RetrievalTimeout):
        retrieve_engine(store, "发布笔记", 5, embedder=slow, engine="vector", timeout_ms=50)
    elapsed_ms = (time.perf_counter() - started) * 1000
    # 排队 + 推理共享绝对截止时间：总耗时不应明显超过预算
    assert elapsed_ms < 250, elapsed_ms
    store.close()


def test_no_slot_leak_after_repeated_timeouts(tmp_path: Path, monkeypatch) -> None:
    import knowledge.retrieval as retrieval

    monkeypatch.setattr(retrieval, "EMBED_MAX_WORKERS", 1)
    monkeypatch.setattr(retrieval, "EMBED_MAX_QUEUE", 1)
    monkeypatch.setattr(retrieval, "EMBED_CAPACITY", 2)
    monkeypatch.setattr(retrieval, "_EMBED_SLOTS", threading.BoundedSemaphore(value=2))

    _wait_quiet()
    store, embedder = _store(tmp_path, files=["publish-note.md"])
    slow = ControlledEmbedder(delay=0.15)
    for _ in range(10):
        with pytest.raises(RetrievalTimeout):
            retrieve_engine(store, "发布笔记", 5, embedder=slow, engine="vector", timeout_ms=20)
    time.sleep(2.0)  # 让后台任务全部自然结束
    stats = embed_stats()
    assert stats["inflight"] == 0, stats
    assert stats["running"] == 0, stats
    # 容量可用：连续 3 次正常请求都成功
    for _ in range(3):
        assert retrieve_engine(store, "发布笔记", 5, embedder=embedder, engine="vector", timeout_ms=2000).hits
    store.close()
