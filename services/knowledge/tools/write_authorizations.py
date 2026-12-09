"""生成正式授权清单（20 篇）：逐篇完整 SHA-256 + 所有者授权元数据。

不修改任何文档内容。哈希取自工作树原始字节（与核验脚本一致）。
"""

from __future__ import annotations

import hashlib
import json
import pathlib
import sys

REPO = pathlib.Path("E:/LEMO-knowledge-p1b")
DOCS = REPO / "docs/help"
OUT = REPO / "services/knowledge/corpus/authorizations.json"

BASIS_HEAD = "32126dfd878c67b2c9808b1903211e2b0b1feeb7"
BASIS_DOC = "docs/audit/2026-12-09-knowledge-p1b-corpus-revision-final.md"
APPROVED_AT = "2026-12-09"
VERSION = "2026-12-09.1"
APPROVER = "LEMO 所有者"

SHORT = {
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

TITLES = {
    "agent-entry.md": "小乐入口",
    "agent-history.md": "对话历史",
    "agent-limits.md": "小乐使用限制",
    "build.md": "3D 预拼装",
    "cabinet.md": "展柜",
    "drafts.md": "草稿箱",
    "favorites.md": "收藏与喜欢",
    "feedback.md": "建议与反馈",
    "filing.md": "备案信息",
    "follows.md": "关注与粉丝",
    "messages.md": "私信与拉黑",
    "mod-part-preview.md": "改件预览",
    "my-posts.md": "我的笔记",
    "notifications.md": "通知",
    "profile.md": "账号与资料",
    "publish-mod-part.md": "投稿改件",
    "publish-note.md": "发布笔记",
    "reports.md": "举报",
    "search.md": "搜索",
    "tools.md": "工具箱",
}


def main() -> int:
    records = []
    for name in sorted(SHORT):
        path = DOCS / name
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if not digest.startswith(SHORT[name]):
            raise SystemExit(f"{name} 哈希与授权短哈希不一致：{digest}")
        records.append(
            {
                "source_id": f"docs/help/{name}",
                "approved": True,
                "approver": APPROVER,
                "approved_at": APPROVED_AT,
                "license": "project",
                "scope": "public-user-help",
                "version": VERSION,
                "content_sha256": digest,
                "source_url": "/help",
                "source_updated_at": "2026-12-09",
                "title": TITLES[name],
                "authorization_basis": {
                    "pr": 134,
                    "base_head": BASIS_HEAD,
                    "report": BASIS_DOC,
                    "approved_by": "owner",
                    "approved_at": APPROVED_AT,
                    "scope": "docs/help 全部 20 篇作为正式语料",
                },
            }
        )
    payload = {
        "version": 1,
        "note": (
            "正式语料授权清单（P1-B 最终验收批次）。"
            "授权人=LEMO 所有者，授权日期 2026-12-09，授权基准 HEAD "
            f"{BASIS_HEAD}，依据 {BASIS_DOC} §3 与所有者本轮授权的 20 篇清单。"
            "agent-limits.md 采用当前工作树版本 a1b761fc…（所有者 2026-12-09 确认）；"
            "报告 §3 记录的 1a59246… 为中间态残留哈希，已在报告中保留并说明原因。"
            "任何文档内容变更都必须重新提交哈希并取得授权，不得沿用本清单。"
        ),
        "records": records,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"写入 {OUT}，records={len(records)}")
    for record in records:
        print(record["source_id"], record["content_sha256"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
