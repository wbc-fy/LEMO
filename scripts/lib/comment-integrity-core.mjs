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
 * 只报告差异。评论标识可能被回复和互动引用，快照计数也不适合写回在线数据库。
 */

/** 评论目标类型：空串按历史帖子处理（与 1797500000 的读规则同口径）。 */
export function commentKind(comment) {
  const raw = typeof comment?.targetType === "string" ? comment.targetType : "";
  if (raw === "kit") return "kit";
  if (raw === "mod_part") return "mod_part";
  return raw === "" || raw === "post" ? "post" : undefined;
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
  return [...groups.entries()].filter(([, rows]) => rows.length > 1);
}

/**
 * 分析一份快照。
 * @param {{posts: object[], parts: object[], comments: object[], likes: object[], favorites: object[]}} snapshot
 * @returns {{issues: object[], summary: object}}
 */
export function analyzeSnapshot(snapshot) {
  const posts = Array.isArray(snapshot?.posts) ? snapshot.posts : [];
  const parts = Array.isArray(snapshot?.parts) ? snapshot.parts : [];
  const comments = Array.isArray(snapshot?.comments) ? snapshot.comments : [];
  const likes = Array.isArray(snapshot?.likes) ? snapshot.likes : [];
  const favorites = Array.isArray(snapshot?.favorites) ? snapshot.favorites : [];

  const issues = [];
  const byLegacyId = postsByLegacyId(posts);
  const kitById = new Map((snapshot?.kits ?? []).map(kit => [kit.id, kit]));
  const partById = new Map(parts.map((part) => [String(part?.id ?? ""), part]));

  for (const comment of comments) {
    const id = String(comment?.id ?? "");
    const legacyId = String(comment?.legacyId ?? "");
    const targetId = String(comment?.postId ?? "");
    const kind = commentKind(comment);
    if (!legacyId) {
      issues.push({
        code: "legacy-id-missing",
        severity: "warn",
        commentId: id,
        message: "评论缺 legacyId（回复和互动可能无法定位此评论）",
      });
    }
    if (!kind) {
      issues.push({
        code: "unknown-target-type",
        severity: "error",
        commentId: id,
        legacyId,
        message: '读规则不接受此 targetType：' + comment.targetType,
      });
      continue;
    }

    const field = kind === "post" ? "postRecord" : kind === "kit" ? "kitRecord" : "partRecord";
    const stored = String(comment?.[field] ?? "");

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
      const part = (kind === "kit" ? kitById : partById).get(targetId);
      if (!part) {
        issues.push({
          code: "orphan-target",
          severity: "error",
          commentId: id,
          legacyId,
          targetId,
          message: "找不到 postId 对应的模型或改件作品（内容被删或导入残缺）",
        });
      } else {
        expected = String(part.id ?? "");
      }
    }

    if (expected) {
      for (const otherField of ["postRecord", "partRecord", "kitRecord"]) {
        if (otherField === field || !comment?.[otherField]) continue;
        issues.push({
          code: "relation-wrong",
          severity: "error",
          commentId: id,
          legacyId,
          message: `${otherField} 不该有值（目标类型是 ${kind}）`,
        });
      }
      if (!stored) {
        issues.push({
          code: "relation-missing",
          severity: "warn",
          commentId: id,
          legacyId,
          message: `${field} 为空，候选目标为 ${expected}`,
        });
      } else if (stored !== expected) {
        issues.push({
          code: "relation-stale",
          severity: "warn",
          commentId: id,
          legacyId,
          message: `${field} 指向 ${stored}，实际目标应为 ${expected}`,
        });
      }
    }
  }

  for (const [legacyId, rows] of groupDuplicateLegacyIds(comments)) {
    issues.push({
      code: "duplicate-legacy-id",
      severity: "error",
      legacyId,
      commentIds: rows.map((row) => String(row?.id ?? "")),
      message: '多条评论共用标识，须先核查引用归属再改标识',
    });
  }

  // 计数派生列对账
  const commentCountByPart = new Map();
  const replyCountByPost = new Map();
  for (const comment of comments) {
    const kind = commentKind(comment);
    if (kind === "mod_part") {
      const key = String(comment?.partRecord ?? "");
      if (key) commentCountByPart.set(key, (commentCountByPart.get(key) ?? 0) + 1);
    } else if (kind === "post") {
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
  }

  const summary = {
    comments: comments.length,
    posts: posts.length,
    parts: parts.length,
    errors: issues.filter((issue) => issue.severity === "error").length,
    warnings: issues.filter((issue) => issue.severity === "warn").length,
  };
  return { issues, summary };
}
