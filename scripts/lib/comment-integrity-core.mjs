/**
 * 评论 / 互动关系对账（纯逻辑，无 IO）——2026-12-03 评论加固后的运维补充。
 *
 * 背景：迁移 1797500000 回填 `comments.postRecord / partRecord` 用的是
 * 「唯一命中」判定（`HAVING COUNT(*) = 1`）。这带来三类历史数据风险，脚本把它们
 * 逐条摆出来：
 *   1) 目标缺失（孤儿评论）：postId 找不到对应帖子/改件（内容已删、导入残缺）；
 *   2) 目标歧义：多条 posts 共用同一个 legacyId，回填故意留空 → 匿名读不到；
 *   3) 关系列缺失/写错：目标唯一但 postRecord/partRecord 空或指向别处
 *      （绕 API 导入、早期脚本写入的历史行）。
 * 另外核对计数派生列（mod_parts.commentCount/likeCount/favoriteCount、
 * posts.repliesCount）与关系表的实际行数是否一致——手工改过计数就会漂。
 *
 * 这里只产出「诊断 + 可安全执行的修复清单」，落库由 CLI 负责（默认 dry-run）。
 */

/** 评论目标类型：空串与未知值都按 post 解析（与 1797500000 的读规则同口径）。 */
export function commentKind(comment) {
  const raw = typeof comment?.targetType === "string" ? comment.targetType : "";
  if (raw === "mod_part") return "mod_part";
  return "post";
}

/** 按 legacyId 建「帖子索引」：一个 legacyId 可能对应多行（历史并列帖）。 */
function postsByLegacyId(posts) {
  const map = new Map();
  for (const post of posts) {
    const legacyId = typeof post?.legacyId === "string" ? post.legacyId : "";
    if (!legacyId) continue;
    if (!map.has(legacyId)) map.set(legacyId, []);
    map.get(legacyId).push(post);
  }
  return map;
}

function groupDuplicateLegacyIds(comments) {
  const groups = new Map();
  for (const comment of comments) {
    const legacyId = typeof comment?.legacyId === "string" ? comment.legacyId : "";
    if (!legacyId) continue;
    if (!groups.has(legacyId)) groups.set(legacyId, []);
    groups.get(legacyId).push(comment);
  }
  const duplicates = [];
  for (const [legacyId, rows] of groups) {
    if (rows.length < 2) continue;
    // 保留最早的一条（created 升序，created 相同按 id），其余重换 legacyId
    const ordered = [...rows].sort((a, b) => {
      const ta = typeof a?.created === "string" ? a.created : "";
      const tb = typeof b?.created === "string" ? b.created : "";
      if (ta !== tb) return ta < tb ? -1 : 1;
      return String(a?.id ?? "") < String(b?.id ?? "") ? -1 : 1;
    });
    duplicates.push({ legacyId, keep: ordered[0], rekey: ordered.slice(1) });
  }
  return duplicates;
}

/** 生成 24 位小写字母数字（与迁移里 $security.randomString 的长度/字符集对齐）。 */
export function randomLegacyId(random = Math.random) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 24; i += 1) {
    out += alphabet[Math.floor(random() * alphabet.length) % alphabet.length];
  }
  return out;
}

/**
 * 分析一份快照。
 * @param {{posts: object[], parts: object[], comments: object[], likes: object[], favorites: object[]}} snapshot
 * @param {{random?: () => number}} [options]
 * @returns {{issues: object[], fixes: object[], summary: object}}
 */
export function analyzeSnapshot(snapshot, options = {}) {
  const posts = Array.isArray(snapshot?.posts) ? snapshot.posts : [];
  const parts = Array.isArray(snapshot?.parts) ? snapshot.parts : [];
  const comments = Array.isArray(snapshot?.comments) ? snapshot.comments : [];
  const likes = Array.isArray(snapshot?.likes) ? snapshot.likes : [];
  const favorites = Array.isArray(snapshot?.favorites) ? snapshot.favorites : [];

  const issues = [];
  const fixes = [];
  const byLegacyId = postsByLegacyId(posts);
  const partById = new Map(parts.map((part) => [String(part?.id ?? ""), part]));

  for (const comment of comments) {
    const id = String(comment?.id ?? "");
    const legacyId = String(comment?.legacyId ?? "");
    const targetId = String(comment?.postId ?? "");
    const rawType = typeof comment?.targetType === "string" ? comment.targetType : "";
    const kind = commentKind(comment);
    const field = kind === "post" ? "postRecord" : "partRecord";
    const stored = String(comment?.[field] ?? "");

    if (rawType !== "" && rawType !== "post" && rawType !== "mod_part") {
      issues.push({
        code: "unknown-target-type",
        severity: "error",
        commentId: id,
        legacyId,
        message: `评论 targetType="${rawType}" 不在 post/mod_part 内，读规则会把它当 post 处理`,
      });
    }

    let expected = "";
    if (kind === "post") {
      const candidates = byLegacyId.get(targetId) ?? [];
      if (candidates.length === 0) {
        issues.push({
          code: "orphan-target",
          severity: "error",
          commentId: id,
          legacyId,
          targetId,
          message: "找不到 postId 对应的帖子（内容被删或导入残缺）",
        });
      } else if (candidates.length > 1) {
        issues.push({
          code: "ambiguous-target",
          severity: "error",
          commentId: id,
          legacyId,
          targetId,
          candidates: candidates.map((post) => String(post?.id ?? "")),
          message: `posts 里有 ${candidates.length} 行共用 legacyId="${targetId}"，无法自动判定归属`,
        });
      } else {
        expected = String(candidates[0]?.id ?? "");
      }
    } else {
      const part = partById.get(targetId);
      if (!part) {
        issues.push({
          code: "orphan-target",
          severity: "error",
          commentId: id,
          legacyId,
          targetId,
          message: "找不到 postId 对应的改件作品（内容被删或导入残缺）",
        });
      } else {
        expected = String(part.id ?? "");
      }
    }

    if (expected) {
      const otherField = kind === "post" ? "partRecord" : "postRecord";
      const otherStored = String(comment?.[otherField] ?? "");
      if (otherStored) {
        issues.push({
          code: "relation-wrong",
          severity: "error",
          commentId: id,
          legacyId,
          message: `${otherField} 不该有值（目标类型是 ${kind}）`,
        });
        fixes.push({ type: "set-relation", commentId: id, field: otherField, value: "" });
      }
      if (!stored) {
        issues.push({
          code: "relation-missing",
          severity: "warn",
          commentId: id,
          legacyId,
          message: `${field} 为空，匿名读不到该评论`,
        });
        fixes.push({ type: "set-relation", commentId: id, field, value: expected });
      } else if (stored !== expected) {
        issues.push({
          code: "relation-stale",
          severity: "warn",
          commentId: id,
          legacyId,
          message: `${field} 指向 ${stored}，实际目标应为 ${expected}`,
        });
        fixes.push({ type: "set-relation", commentId: id, field, value: expected });
      }
    }

    if (!legacyId) {
      issues.push({
        code: "legacy-id-missing",
        severity: "warn",
        commentId: id,
        message: "评论缺 legacyId（前端按 legacyId 建键，楼层/回复会失联）",
      });
      fixes.push({ type: "rekey", commentId: id, legacyId: randomLegacyId(options.random) });
    }
  }

  for (const group of groupDuplicateLegacyIds(comments)) {
    issues.push({
      code: "duplicate-legacy-id",
      severity: "error",
      legacyId: group.legacyId,
      commentIds: [String(group.keep?.id ?? ""), ...group.rekey.map((row) => String(row?.id ?? ""))],
      message: `有 ${group.rekey.length + 1} 条评论共用 legacyId="${group.legacyId}"，保留最早一条，其余需重换标识`,
    });
    for (const row of group.rekey) {
      fixes.push({ type: "rekey", commentId: String(row?.id ?? ""), legacyId: randomLegacyId(options.random) });
    }
  }

  // 计数派生列对账
  const commentCountByPart = new Map();
  const replyCountByPost = new Map();
  for (const comment of comments) {
    if (commentKind(comment) === "mod_part") {
      const key = String(comment?.postId ?? "");
      commentCountByPart.set(key, (commentCountByPart.get(key) ?? 0) + 1);
    } else {
      const key = String(comment?.postRecord ?? "");
      if (key) replyCountByPost.set(key, (replyCountByPost.get(key) ?? 0) + 1);
    }
  }
  const likeCountByPart = new Map();
  for (const like of likes) {
    const key = String(like?.partId ?? "");
    likeCountByPart.set(key, (likeCountByPart.get(key) ?? 0) + 1);
  }
  const favoriteCountByPart = new Map();
  for (const favorite of favorites) {
    const key = String(favorite?.partId ?? "");
    favoriteCountByPart.set(key, (favoriteCountByPart.get(key) ?? 0) + 1);
  }

  for (const part of parts) {
    const id = String(part?.id ?? "");
    const expectations = [
      ["commentCount", commentCountByPart.get(id) ?? 0],
      ["likeCount", likeCountByPart.get(id) ?? 0],
      ["favoriteCount", favoriteCountByPart.get(id) ?? 0],
    ];
    for (const [field, expected] of expectations) {
      const current = Number(part?.[field] ?? 0);
      if (current === expected) continue;
      issues.push({
        code: "count-drift",
        severity: "warn",
        collection: "mod_parts",
        id,
        field,
        current,
        expected,
        message: `mod_parts.${field}=${current}，关系表实算 ${expected}`,
      });
      fixes.push({ type: "set-count", collection: "mod_parts", id, field, value: expected });
    }
  }

  for (const post of posts) {
    const id = String(post?.id ?? "");
    const expected = replyCountByPost.get(id) ?? 0;
    const current = Number(post?.repliesCount ?? 0);
    if (current === expected) continue;
    issues.push({
      code: "count-drift",
      severity: "warn",
      collection: "posts",
      id,
      field: "repliesCount",
      current,
      expected,
      message: `posts.repliesCount=${current}，按关系表实算 ${expected}`,
    });
    fixes.push({ type: "set-count", collection: "posts", id, field: "repliesCount", value: expected });
  }

  const summary = {
    comments: comments.length,
    posts: posts.length,
    parts: parts.length,
    errors: issues.filter((issue) => issue.severity === "error").length,
    warnings: issues.filter((issue) => issue.severity === "warn").length,
    fixes: fixes.length,
  };
  return { issues, fixes, summary };
}

/** 从修复清单里剔掉「需要显式开关才允许执行」的类别。 */
export function selectFixes(fixes, { allowRekey = false, allowCounts = false } = {}) {
  return fixes.filter((fix) => {
    if (fix.type === "rekey") return allowRekey;
    if (fix.type === "set-count") return allowCounts;
    return true;
  });
}
