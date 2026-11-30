package com.lemo.lab.web;

import com.lemo.lab.model.SortKey;
import com.lemo.lab.web.error.BadRequestException;

import java.util.Set;

/**
 * GET /lab/v1/forum/posts 的查询参数（契约 §3）。
 * 校验规则：limit 1..50 整数；sort ∈ {lastReply,newest,hot}；category ∈ {"",机娘,机甲,其他}；
 * 非法一律 400。cursor 原样保留，由 {@link CursorCodec} 解析。
 */
public record ForumParams(String category, SortKey sort, int limit, String cursor) {

    public static final int DEFAULT_LIMIT = 20;
    public static final int MIN_LIMIT = 1;
    public static final int MAX_LIMIT = 50;

    private static final Set<String> ALLOWED_CATEGORIES = Set.of("", "机娘", "机甲", "其他");

    public static ForumParams parse(String category, String sort, String limit, String cursor) {
        String categoryRaw = category == null ? "" : category.trim();
        if (!ALLOWED_CATEGORIES.contains(categoryRaw)) {
            throw new BadRequestException("未知 category：" + category);
        }

        String sortRaw = sort == null ? "" : sort.trim();
        SortKey sortKey;
        if (sortRaw.isEmpty()) {
            sortKey = SortKey.LAST_REPLY;
        } else {
            sortKey = SortKey.fromWireName(sortRaw);
            if (sortKey == null) {
                throw new BadRequestException("未知 sort：" + sort);
            }
        }

        String limitRaw = limit == null ? "" : limit.trim();
        int limitValue;
        if (limitRaw.isEmpty()) {
            limitValue = DEFAULT_LIMIT;
        } else {
            try {
                limitValue = Integer.parseInt(limitRaw);
            } catch (NumberFormatException e) {
                throw new BadRequestException("limit 必须是 1..50 的整数");
            }
            if (limitValue < MIN_LIMIT || limitValue > MAX_LIMIT) {
                throw new BadRequestException("limit 必须是 1..50 的整数");
            }
        }

        String cursorRaw = cursor == null ? "" : cursor.trim();
        return new ForumParams(categoryRaw, sortKey, limitValue, cursorRaw);
    }

    public boolean hasCursor() {
        return !cursor.isEmpty();
    }
}
