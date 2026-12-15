"""从站内公开配置和档案生成受控语料。历史人工授权快照始终只读。"""
import hashlib
import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

from .importer import load_authorizations_bytes, validate_scope_binding
from .paths import assert_corpus_root, is_link, read_corpus_bytes

CORPUS = Path(__file__).resolve().parents[1] / "corpus"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def profile_text(p):
    series, scale, item = p["series"], p["scale"], p["itemNo"]
    if ({"RG": "1/144", "HG": "1/144", "MG": "1/100", "PG": "1/60"}.get(series) != scale
            or not re.fullmatch(r"[0-9]+", item) or p["brand"] != "BANDAI"
            or p["canonicalId"] != f"bandai-{series.lower()}-{scale.replace('/', '-')}-{item}"
            or p["rights"] != "facts-only"):
        raise ValueError("型号、比例、品番或授权不符")
    url = urlsplit(p["source"])
    if (url.scheme != "https" or not (url.hostname or "").endswith(".bandai-hobby.net")
            or url.username or url.password):
        raise ValueError("非官方资料来源")
    for key in ("updatedAt", "checkedAt"):
        date.fromisoformat(p[key])
    if not isinstance(p["aliases"], list):
        raise ValueError("别名应为数组")
    for value in [p[k] for k in ("nameZh", "nameEn", "nameJa", "version", "releasedAt", "source")] + p["aliases"]:
        if not isinstance(value, str) or not value.strip() or re.search(r"[\r\n<>]", value):
            raise ValueError("档案字段必须是单行公开事实")
    title = f"{series} {scale} {p['nameZh']}"
    return f"""# {title}

BANDAI {title}，品番 {item}，版本标记 {p['version']}，日本发售日 {p['releasedAt']}。

- 品牌：BANDAI
- 系列 / 比例：{series} / {scale}
- 品番：{item}
- 中文名：{p['nameZh']}
- 英文名：{p['nameEn']}
- 日文名：{p['nameJa']}
- 检索别名：{'、'.join(p['aliases'])}
- 事实来源：{p['source']}
- 核对日期：{p['checkedAt']}；档案更新：{p['updatedAt']}

本档案只登记万代官方商品信息页可核对的事实摘要，不复制官方图片、说明书或产品介绍。仅用于辨认商品，不推断模具、再版差异或改件适配；同名不同版本必须按品番、系列或比例区分。
"""


def read_json(path):
    assert_corpus_root(path.parent)
    if is_link(path) or not path.is_file() or path.suffix != ".json":
        raise ValueError(f"非法数据源 {path}")
    return json.loads(path.read_bytes())


def business_terms(data):
    for key in ("photoMB", "glbMB", "maxPhotos"):
        if type(data[key]) is not int or data[key] <= 0:
            raise ValueError(f"非法上传配置 {key}")
    for key in ("profile", "blocks", "reports", "drafts"):
        entry = data[key]
        if not re.fullmatch(r"/me/[a-z0-9/-]+", entry["href"]):
            raise ValueError(f"非法站内链接 {key}")
    for label in [data["account"], *(data[k]["label"] for k in ("profile", "blocks", "reports", "drafts"))]:
        if not re.fullmatch(r"[\w ·与]{1,40}", label):
            raise ValueError("非法菜单名称")
    if type(data["privateMessages"]) is not bool:
        raise ValueError("私信开关无效")
    rows = [data[k] for k in ("profile", "drafts", "reports", "help", "agent", "tools")]
    if data["privateMessages"]:
        rows.append(data["blocks"])

    def link(entry):
        if not re.fullmatch(r"/(?:[a-z0-9-]+(?:/[a-z0-9-]+)*)?", entry["href"]):
            raise ValueError("非公开站内入口")
        if not re.fullmatch(r"[\w ·]{1,40}", entry["label"]):
            raise ValueError("非法入口名称")
        return f"「{entry['label']}」({entry['href']})"

    me, = [entry["label"] for entry in data["navigation"] if entry["key"] == "me"]
    menu = "主导航：" + "、".join(link(entry) for entry in data["navigation"])
    menu += "。个人中心入口：" + "、".join(link(entry) for entry in rows) + "。"
    return {
        "publish-note.md": {"9 张图片": f"{data['maxPhotos']} 张图片", "5MB": f"{data['photoMB']}MB",
                            "我的草稿": data["drafts"]["label"]},
        "publish-mod-part.md": {"32MB": f"{data['glbMB']}MB"},
        "filing.md": {"帮助与反馈": data["help"]["label"]},
        "profile.md": {"进入「我」": f"进入「{me}」", "## 账号与隐私": "## " + data["account"],
                       "账号与隐私设置": data["account"] + "」→「" + data["profile"]["label"],
                       "同一页里可以管理隐私开关与黑名单入口。": (f"黑名单入口在「{me}」的「{data['blocks']['label']}」。" if data["privateMessages"] else "")},
        "messages.md": {"我的黑名单": data["blocks"]["label"]},
        "reports.md": {"我的举报": data["reports"]["label"]},
        "drafts.md": {"我的草稿": data["drafts"]["label"]},
        "agent-entry.md": {"站内资料查询属于后续能力，当前是否具备以站内实际回答为准（能力变化时本段需复核）。":
                           "开启知识问答后，小乐可以根据公开资料回答站内问题，引用会显示在回答下方。",
                           "# 小乐": "# 小乐\n\n## 站内入口\n\n" + menu},
    }


def render(lib, help_root, output):
    """只派生已登记帮助模板和明确发布的事实。教程沿用人工授权字节。"""
    business = read_json(lib / "public-business.json")
    terms = business_terms(business)
    messages = business["privateMessages"]
    catalog = lib / "models" / "data"
    result = {}
    for name, manifest in (("help", "authorizations.json"), ("models", "models-authorizations.json")):
        namespace = "docs/" + name
        root = output / name
        original = (CORPUS / manifest).read_bytes()
        approvals, errors = load_authorizations_bytes(original)
        errors += validate_scope_binding(approvals, namespace)
        if errors:
            raise ValueError(errors)
        records = {r["source_id"]: r for r in json.loads(original)["records"]}
        generated = []

        def emit(relative, body, title=None, updated=None):
            sid = namespace + "/" + relative
            old = records.get(sid)
            if old and not old["approved"]:
                raise ValueError(f"已撤销的来源不能自动恢复 {sid}")
            sha = digest(body)
            if old and old["content_sha256"] == sha:
                record = old
            else:
                # 公开配置派生使用独立的机器来源和内容版本，绝不复用旧签名。
                record = dict(source_id=sid, approved=True, approver="public-config-v1",
                              approved_at=updated or "2026-12-16", version="auto-" + sha[:24],
                              content_sha256=sha, license="project" if name == "help" else "public-domain",
                              scope="public-user-help" if name == "help" else "public-model-knowledge",
                              title=title or old.get("title"), source_updated_at=updated or "2026-12-16")
                if name == "help":
                    record["source_url"] = business["help"]["href"]
            path = root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(body)
            generated.append(record)

        for sid, auth in approvals.items():
            if not auth.approved:
                continue
            relative = sid.removeprefix(namespace + "/")
            if name == "help" and relative == "messages.md" and not messages:
                continue
            if name == "models" and relative.startswith("profiles/"):
                continue
            source = read_corpus_bytes(help_root if name == "help" else catalog, relative).data
            if name == "models":
                source = source.replace(b"\r\n", b"\n")
            if digest(source) != auth.content_sha256:
                raise ValueError(f"人工编写原文未通过授权摘要校验 {sid}")
            if name == "help" and relative in terms:
                text = source.decode()
                for before, after in terms[relative].items():
                    if before not in text:
                        raise ValueError(f"缺少模板字段 {sid} {before}")
                    text = text.replace(before, after)
                if not messages and relative == "reports.md":
                    text = text.replace("帖子、评论、私信", "帖子、评论")
                source = text.encode()
            emit(relative, source)

        if name == "models":
            seen = set()
            for batch in sorted(catalog.glob("batch-*.json")):
                if not re.fullmatch(r"batch-[0-9]+\.json", batch.name):
                    continue
                for p in read_json(batch):
                    if p["publication"] == "pending":
                        continue
                    if p["publication"] != "approved" or p["canonicalId"] in seen:
                        raise ValueError("未识别的发布状态或重复的型号")
                    seen.add(p["canonicalId"])
                    doc = profile_text(p)
                    emit("profiles/" + p["canonicalId"] + ".md", doc.encode(),
                         doc.splitlines()[0][2:], p["updatedAt"])
            if not seen:
                raise ValueError("未找到公开档案，拒绝意外清空")
        data = json.dumps({"records": generated}, sort_keys=True, ensure_ascii=False).encode()
        auth, errors = load_authorizations_bytes(data)
        errors += validate_scope_binding(auth, namespace)
        if errors or not auth:
            raise ValueError(errors or "授权清单为空")
        result[name] = (root, auth, digest(data))
    return result
