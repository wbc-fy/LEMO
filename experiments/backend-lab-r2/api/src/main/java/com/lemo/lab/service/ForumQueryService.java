package com.lemo.lab.service;

import com.lemo.lab.model.CursorPayload;
import com.lemo.lab.model.PageResponse;
import com.lemo.lab.model.PostItem;
import com.lemo.lab.model.SortKey;
import com.lemo.lab.support.LabTime;
import com.lemo.lab.web.CursorCodec;
import com.lemo.lab.web.ForumParams;
import com.lemo.lab.web.error.NotFoundException;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * 论坛列表查询：JdbcTemplate + keyset 分页（契约 §3）。
 *
 * <p>排序固定 {@code pinned DESC, k1 DESC, k2 DESC, id DESC}：
 * lastReply -> last_reply_time；newest -> time；hot -> replies_count, likes；
 * 末尾 id DESC 是并列兜底（毫秒相同也能无漏无重翻页）。
 * 只取 {@code limit + 1} 行判断是否还有下一页，绝不使用 OFFSET。
 */
@Service
public class ForumQueryService {

    private static final String SELECT_COLUMNS =
            "id, legacy_id, title, excerpt, author_id, author_name, board, category, "
                    + "likes, replies_count, views, time, last_reply_time, pinned, essence";

    private final NamedParameterJdbcTemplate jdbc;
    private final CursorCodec cursorCodec;

    public ForumQueryService(NamedParameterJdbcTemplate jdbc, CursorCodec cursorCodec) {
        this.jdbc = jdbc;
        this.cursorCodec = cursorCodec;
    }

    /** 查询一页；cursor 为 null 表示第一页。 */
    public PageResponse fetch(ForumParams params, CursorPayload cursor) {
        SortKey sort = params.sort();
        boolean hot = sort == SortKey.HOT;
        String sortColumn = switch (sort) {
            case LAST_REPLY -> "last_reply_time";
            case NEWEST -> "time";
            case HOT -> "replies_count";
        };

        StringBuilder sql = new StringBuilder("SELECT ").append(SELECT_COLUMNS)
                .append(" FROM lab_posts WHERE status = 'published' AND is_ad = 0");

        MapSqlParameterSource args = new MapSqlParameterSource();
        if (!params.category().isEmpty()) {
            sql.append(" AND category = :category");
            args.addValue("category", params.category());
        }

        if (cursor != null) {
            // keyset：用行构造器元组比较表达「游标之后」
            // （等价于 pinned < :p OR (pinned=:p AND k1<:k1) OR ...，但单区间可走复合索引）。
            args.addValue("p", cursor.p());
            args.addValue("id", cursor.id());
            if (hot) {
                args.addValue("k1", Integer.parseInt(cursor.k1()));
                args.addValue("k2", (int) cursor.k2());
                sql.append(" AND (pinned, replies_count, likes, id) < (:p, :k1, :k2, :id)");
            } else {
                Instant k1 = LabTime.parseIso(cursor.k1());
                args.addValue("k1", LabTime.toUtcLocal(k1));
                // 时间排序的 k2 恒为 0（无第二排序键），元组中省略该常量项，语义等价。
                sql.append(" AND (pinned, ").append(sortColumn).append(", id) < (:p, :k1, :id)");
            }
        }

        sql.append(" ORDER BY pinned DESC, ").append(sortColumn).append(" DESC");
        if (hot) {
            sql.append(", likes DESC");
        }
        sql.append(", id DESC LIMIT :limit");
        args.addValue("limit", params.limit() + 1);

        List<Row> rows = jdbc.query(sql.toString(), args, (rs, rowNum) -> mapRow(rs));
        boolean hasNext = rows.size() > params.limit();
        List<Row> pageRows = hasNext ? rows.subList(0, params.limit()) : rows;

        List<PostItem> items = pageRows.stream().map(Row::item).toList();
        String nextCursor = null;
        if (hasNext && !pageRows.isEmpty()) {
            nextCursor = cursorCodec.encode(
                    cursorOf(pageRows.get(pageRows.size() - 1), sort, params.category()));
        }
        return new PageResponse(items, nextCursor);
    }

    /** 实验专用下架：status -> removed；不存在则 404。版本递增由调用方（缓存层）完成。 */
    @Transactional
    public void unpublish(String legacyId) {
        List<Long> ids = jdbc.queryForList(
                "SELECT id FROM lab_posts WHERE legacy_id = :legacyId",
                Map.of("legacyId", legacyId),
                Long.class);
        if (ids.isEmpty()) {
            throw new NotFoundException("帖子不存在");
        }
        jdbc.update("UPDATE lab_posts SET status = 'removed' WHERE id = :id", Map.of("id", ids.get(0)));
    }

    private CursorPayload cursorOf(Row row, SortKey sort, String category) {
        PostItem item = row.item();
        int pinned = item.pinned() ? 1 : 0;
        return switch (sort) {
            case LAST_REPLY -> new CursorPayload(1, sort.wireName(), category, pinned,
                    LabTime.format(item.lastReplyTime()), 0L, row.dbId());
            case NEWEST -> new CursorPayload(1, sort.wireName(), category, pinned,
                    LabTime.format(item.time()), 0L, row.dbId());
            case HOT -> new CursorPayload(1, sort.wireName(), category, pinned,
                    String.valueOf(item.repliesCount()), item.likes(), row.dbId());
        };
    }

    private static Row mapRow(ResultSet rs) throws SQLException {
        String category = rs.getString("category");
        PostItem item = new PostItem(
                rs.getString("legacy_id"),
                rs.getString("title"),
                rs.getString("excerpt"),
                rs.getLong("author_id"),
                rs.getString("author_name"),
                rs.getString("board"),
                category,
                rs.getInt("likes"),
                rs.getInt("replies_count"),
                rs.getInt("views"),
                readInstant(rs, "time"),
                readInstant(rs, "last_reply_time"),
                rs.getInt("pinned") != 0,
                rs.getInt("essence") != 0,
                // MySQL schema 无 tags 列；契约 §1 规定 tags 首元素 = category
                List.of(category));
        return new Row(item, rs.getLong("id"));
    }

    /** DATETIME(3) -> Instant，固定按 UTC 解释，不受 JVM 时区影响。 */
    private static Instant readInstant(ResultSet rs, String column) throws SQLException {
        LocalDateTime value = rs.getObject(column, LocalDateTime.class);
        return value == null ? null : LabTime.fromUtcLocal(value);
    }

    private record Row(PostItem item, long dbId) {
    }
}
