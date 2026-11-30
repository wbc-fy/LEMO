package com.lemo.lab.service;

import com.lemo.lab.model.LikeResult;
import com.lemo.lab.web.error.NotFoundException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

/**
 * 点赞写路径（契约 §3）。
 *
 * <p>并发正确性完全依赖唯一键 {@code (user_id, post_id)} + 条件影响行数：
 * <ul>
 *   <li>liked=true：INSERT IGNORE，仅影响 1 行时 likes+1；</li>
 *   <li>liked=false：DELETE，仅删除 1 行时 likes=GREATEST(likes-1,0)；</li>
 * </ul>
 * 绝不在 Java 里读-改-写计数。整体单事务，返回事务内读取的权威 likeCount。
 *
 * <p>2026-11-28 实测补丁：同一用户「赞/取消」高并发交错时，InnoDB 在唯一键上
 * 会出现死锁（1213，{@link ConcurrencyFailureException}）——这不是计数错误，
 * 而是两个事务的加锁顺序互逆。原实现直接把 500 抛给客户端（40 并发混合实测 6/40）。
 * 现改为显式 TransactionTemplate + 最多 3 次重试（10/20ms 退避）；重试的是整个
 * 事务，因此不会重复计数（INSERT IGNORE / DELETE 本身幂等）。
 */
@Service
public class LikeService {

    private static final Logger log = LoggerFactory.getLogger(LikeService.class);
    private static final int MAX_ATTEMPTS = 3;

    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;

    public LikeService(JdbcTemplate jdbc, PlatformTransactionManager transactionManager) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    public LikeResult setLike(String legacyId, long userId, boolean liked) {
        ConcurrencyFailureException last = null;
        for (int attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            try {
                return transaction.execute(status -> doSetLike(legacyId, userId, liked));
            } catch (ConcurrencyFailureException e) {
                last = e;
                if (attempt == MAX_ATTEMPTS) break;
                log.warn("点赞死锁/锁等待，第 {}/{} 次重试：{}", attempt, MAX_ATTEMPTS, e.getMostSpecificCause().getMessage());
                try {
                    Thread.sleep(10L * attempt);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
        throw last;
    }

    private LikeResult doSetLike(String legacyId, long userId, boolean liked) {
        // A5：身份必须真实存在，否则 X-Lab-User 可任意指定并写入关系（修前实测 200+写行）。
        List<Long> users = jdbc.query(
                "SELECT id FROM lab_users WHERE id = ?",
                (rs, rowNum) -> rs.getLong(1),
                userId);
        if (users.isEmpty()) {
            throw new NotFoundException("用户不存在");
        }
        List<Long> ids = jdbc.query(
                "SELECT id FROM lab_posts WHERE legacy_id = ? AND status = 'published' AND is_ad = 0",
                (rs, rowNum) -> rs.getLong(1),
                legacyId);
        if (ids.isEmpty()) {
            throw new NotFoundException("帖子不存在或不可见");
        }
        long postId = ids.get(0);

        if (liked) {
            int inserted = jdbc.update(
                    "INSERT IGNORE INTO lab_likes (user_id, post_id, created) VALUES (?, ?, ?)",
                    userId, postId, LocalDateTime.now(ZoneOffset.UTC));
            if (inserted == 1) {
                jdbc.update("UPDATE lab_posts SET likes = likes + 1 WHERE id = ?", postId);
            }
        } else {
            int deleted = jdbc.update(
                    "DELETE FROM lab_likes WHERE user_id = ? AND post_id = ?",
                    userId, postId);
            if (deleted == 1) {
                jdbc.update("UPDATE lab_posts SET likes = GREATEST(likes - 1, 0) WHERE id = ?", postId);
            }
        }

        // 权威计数：事务内以当前读（FOR UPDATE）读取，包含已提交并发增量与本次修改
        Integer likeCount = jdbc.queryForObject(
                "SELECT likes FROM lab_posts WHERE id = ? FOR UPDATE", Integer.class, postId);
        return new LikeResult(liked, likeCount == null ? 0 : likeCount);
    }
}
