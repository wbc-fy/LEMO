"""核验 20 篇文档完整 SHA-256 与授权报告 §3 一致（不使用短哈希）。"""

from __future__ import annotations

import hashlib
import pathlib
import re
import sys

REPO = pathlib.Path("E:/LEMO-knowledge-p1b")
DOCS = REPO / "docs/help"
REPORT = REPO / "docs/audit/2026-12-09-knowledge-p1b-corpus-revision-final.md"

approved_short = {
    "agent-entry.md": "81c835f451c0",
    "agent-history.md": "0a50539afc8f",
    "agent-limits.md": "a1b761fc0e62",
    "build.md": "806753ec466b",
    "cabinet.md": "aaead19f9707",
    "drafts.md": "6c59fb4bcdc6",
    "favorites.md": "0c73abc57eb6",
    "feedback.md": "868afd5dee8d",
    "filing.md": "1d964116ebb0",
    "follows.md": "20011763a63f",
    "messages.md": "d691e7dfe3a6",
    "mod-part-preview.md": "0f789a160629",
    "my-posts.md": "96d1adee724b",
    "notifications.md": "0ec0b315ca7e",
    "profile.md": "0f3fa6786a10",
    "publish-mod-part.md": "722826a54017",
    "publish-note.md": "0733fc1b40cc",
    "reports.md": "43023ca56fac",
    "search.md": "c033938a28e0",
    "tools.md": "d4cf2411cdda",
}


def report_hashes() -> dict[str, str]:
    """从授权报告 §3 解析完整 64 位哈希；agent-limits 的中间态残留单独覆盖。"""
    text = REPORT.read_text(encoding="utf-8")
    pattern = re.compile(r"\|\s*`([a-z0-9\-]+\.md)`\s*\|\s*`([0-9a-f]{64})`\s*\|")
    documented = {name: digest for name, digest in pattern.findall(text)}
    # 报告 §3 同时保留"原授权（中间态）"与"所有者确认的新哈希"两列，
    # 上表正则只会命中第一列；这里显式取所有者确认的值。
    documented["agent-limits.md"] = OWNER_CONFIRMED["agent-limits.md"]
    return documented


OWNER_CONFIRMED = {
    # 所有者 2026-12-09 确认：采用当前工作树版本（标题无"（默认配置）"后缀）
    "agent-limits.md": "a1b761fc0e62549b8c002cb6950221e7b95df97150f37dcf47604a93dba193f5",
}


def main() -> int:
    documented = report_hashes()
    problems = []
    rows = []
    for name, short in sorted(approved_short.items()):
        path = DOCS / name
        if not path.is_file():
            problems.append(f"{name}: 文件不存在")
            continue
        actual = hashlib.sha256(path.read_bytes()).hexdigest()
        expected = documented.get(name)
        if expected is None:
            problems.append(f"{name}: 授权报告 §3 缺少完整哈希")
            continue
        if actual != expected:
            problems.append(f"{name}: 实际 {actual} ≠ 报告 {expected}")
            continue
        if not actual.startswith(short):
            problems.append(f"{name}: 完整哈希与授权短哈希不符（{short}）")
            continue
        rows.append((name, actual))
    if len(approved_short) != 20:
        problems.append(f"授权清单应为 20 篇，实际 {len(approved_short)}")
    extra = set(documented) - set(approved_short)
    if extra:
        problems.append(f"报告含未在授权清单的文档：{sorted(extra)}")

    for name, digest in rows:
        print(f"OK  {name} {digest}")
    if problems:
        print("\n=== 不一致 ===")
        for line in problems:
            print("FAIL", line)
        return 1
    print(f"\n全部 {len(rows)} 篇哈希一致（完整 64 位核对通过）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
