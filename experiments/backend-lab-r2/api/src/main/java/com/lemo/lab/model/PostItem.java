package com.lemo.lab.model;

import java.time.Instant;
import java.util.List;

/**
 * 论坛帖子响应 DTO（契约 §3 GET /lab/v1/forum/posts）。
 * 字段顺序与契约示例保持一致；{@code tags} 在 MySQL 侧无独立列，
 * 按契约 §1「tags 数组首元素 = category」派生为单元素数组。
 */
public record PostItem(
        String id,
        String title,
        String excerpt,
        long authorId,
        String authorName,
        String board,
        String category,
        int likes,
        int repliesCount,
        int views,
        Instant time,
        Instant lastReplyTime,
        boolean pinned,
        boolean essence,
        List<String> tags) {
}
