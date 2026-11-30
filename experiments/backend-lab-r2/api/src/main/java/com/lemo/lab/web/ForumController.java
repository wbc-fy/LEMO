package com.lemo.lab.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lemo.lab.model.CursorPayload;
import com.lemo.lab.model.LikeResult;
import com.lemo.lab.service.CacheService;
import com.lemo.lab.service.ForumQueryService;
import com.lemo.lab.service.LikeService;
import com.lemo.lab.web.error.BadRequestException;
import com.lemo.lab.web.error.UnauthorizedException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** 契约 §3 全部 HTTP 入口：健康检查、论坛列表、点赞、实验下架。 */
@RestController
@RequestMapping("/lab/v1")
public class ForumController {

    private static final Logger log = LoggerFactory.getLogger(ForumController.class);
    private static final MediaType JSON = MediaType.parseMediaType("application/json; charset=utf-8");

    private final ForumQueryService forumQueryService;
    private final LikeService likeService;
    private final CacheService cacheService;
    private final CursorCodec cursorCodec;
    private final ObjectMapper objectMapper;
    private final JdbcTemplate jdbcTemplate;
    /** B7：一次性故障注入，只用于证明测试器会把 5xx 判为失败。 */
    private final ConcurrentHashMap<String, CompletableFuture<String>> inflight = new ConcurrentHashMap<>();
    private final AtomicInteger injectRemaining = new AtomicInteger();
    private volatile int injectStatus = 500;

    public ForumController(ForumQueryService forumQueryService,
                           LikeService likeService,
                           CacheService cacheService,
                           CursorCodec cursorCodec,
                           ObjectMapper objectMapper,
                           JdbcTemplate jdbcTemplate) {
        this.forumQueryService = forumQueryService;
        this.likeService = likeService;
        this.cacheService = cacheService;
        this.cursorCodec = cursorCodec;
        this.objectMapper = objectMapper;
        this.jdbcTemplate = jdbcTemplate;
    }

    /** GET /lab/v1/health：DB 不可用 -> 503 degraded。 */
    @GetMapping("/health")
    public ResponseEntity<Map<String, Object>> health() {
        boolean dbUp;
        try {
            jdbcTemplate.queryForObject("SELECT 1", Integer.class);
            dbUp = true;
        } catch (Exception e) {
            log.warn("DB 健康检查失败：{}", e.toString());
            dbUp = false;
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", dbUp ? "ok" : "degraded");
        body.put("db", dbUp ? "up" : "down");
        body.put("cache", cacheService.enabled() ? "on" : "off");
        return ResponseEntity.status(dbUp ? 200 : 503).contentType(JSON).body(body);
    }

    /**
     * GET /lab/v1/forum/posts：keyset 分页。
     * 第一页（无 cursor）在缓存开启时走 Redis；其余直接回源 DB。
     */
    @GetMapping("/forum/posts")
    public ResponseEntity<String> posts(
            @RequestParam(value = "category", required = false) String category,
            @RequestParam(value = "sort", required = false) String sort,
            @RequestParam(value = "limit", required = false) String limit,
            @RequestParam(value = "cursor", required = false) String cursor,
            @RequestHeader(value = "X-Lab-Cache-Delay-Ms", required = false) String cacheDelay) throws Exception {
        ForumParams params = ForumParams.parse(category, sort, limit, cursor);

        if (params.hasCursor()) {
            CursorPayload payload = cursorCodec.decode(params.cursor());
            cursorCodec.requireBinding(payload, params.sort(), params.category());
            return okJson(objectMapper.writeValueAsString(forumQueryService.fetch(params, payload)));
        }

        String version = cacheService.getVersion();
        String cacheKey = cacheService.firstPageKey(version, params.category(), params.sort(), params.limit());
        String cached = cacheService.get(cacheKey);
        if (cached != null) {
            cacheService.recordHit();
            return okJson(cached);
        }
        cacheService.recordMiss();
        CompletableFuture<String> mine = new CompletableFuture<>();
        CompletableFuture<String> existing = inflight.putIfAbsent(cacheKey, mine);
        if (existing != null) {
            try {
                return okJson(existing.get(5, TimeUnit.SECONDS));
            } catch (Exception ignored) {
                // 等待超时/上游失败：退化为本请求回源
            }
        }
        try {
            String body = objectMapper.writeValueAsString(forumQueryService.fetch(params, null));
            cacheService.recordSqlLoad();
            if (cacheDelay != null && !cacheDelay.isBlank()) {
                try { Thread.sleep(Math.min(5000, Long.parseLong(cacheDelay))); } catch (Exception ignored) { }
            }
            cacheService.put(cacheKey, body);
            mine.complete(body);
            return okJson(body);
        } catch (Exception e) {
            mine.completeExceptionally(e);
            throw e;
        } finally {
            inflight.remove(cacheKey, mine);
        }
    }

    /** PUT /lab/v1/forum/posts/{legacyId}/like：单事务幂等点赞。 */
    @PutMapping("/forum/posts/{legacyId}/like")
    public ResponseEntity<?> like(
            @PathVariable("legacyId") String legacyId,
            @RequestHeader(value = "X-Lab-User", required = false) String userHeader,
            @RequestBody(required = false) JsonNode body) {
        long userId = parseUserId(userHeader);
        int remaining = injectRemaining.get();
        if (remaining > 0 && injectRemaining.compareAndSet(remaining, remaining - 1)) {
            Map<String, Object> err = Map.of("error", Map.of("code", "injected", "message", "lab injected failure"));
            return ResponseEntity.status(injectStatus).contentType(JSON).body(err);
        }
        if (body == null || !body.isObject() || !body.path("liked").isBoolean()) {
            throw new BadRequestException("liked 必须是布尔值");
        }
        LikeResult result = likeService.setLike(legacyId, userId, body.get("liked").booleanValue());
        return ResponseEntity.ok().contentType(JSON).body(result);
    }

    /** 缓存计数：命中/未命中/实际 SQL 回源。 */
    @GetMapping("/admin/cache-stats")
    public ResponseEntity<Map<String, Object>> cacheStats(@RequestHeader(value = "X-Lab-Admin", required = false) String adminHeader) {
        if (adminHeader == null || !"lab".equals(adminHeader.trim())) {
            throw new UnauthorizedException("缺少或错误的管理员凭据");
        }
        return ResponseEntity.ok().contentType(JSON).body(Map.of(
                "hits", cacheService.hits(),
                "misses", cacheService.misses(),
                "sqlLoads", cacheService.sqlLoads(),
                "version", cacheService.getVersion(),
                "enabled", cacheService.enabled()));
    }
    /** B7 专用：注入下一次或 n 次点赞失败（默认 500）。 */
    @PostMapping("/admin/inject-error")
    public ResponseEntity<Map<String, Object>> injectError(
            @RequestHeader(value = "X-Lab-Admin", required = false) String adminHeader,
            @RequestBody(required = false) JsonNode body) {
        if (adminHeader == null || !"lab".equals(adminHeader.trim())) {
            throw new UnauthorizedException("缺少或错误的管理员凭据");
        }
        int count = body != null && body.path("count").isInt() ? body.get("count").asInt() : 1;
        int status = body != null && body.path("status").isInt() ? body.get("status").asInt() : 500;
        injectRemaining.set(Math.max(0, count));
        injectStatus = status;
        return ResponseEntity.ok().contentType(JSON).body(Map.of("ok", true, "count", count, "status", status));
    }

    /** POST /lab/v1/admin/posts/{legacyId}/unpublish：实验专用 Redis 失效演练。 */
    @PostMapping("/admin/posts/{legacyId}/unpublish")
    public ResponseEntity<Map<String, Object>> unpublish(
            @PathVariable("legacyId") String legacyId,
            @RequestHeader(value = "X-Lab-Admin", required = false) String adminHeader) {
        if (adminHeader == null || !"lab".equals(adminHeader.trim())) {
            throw new UnauthorizedException("缺少或错误的管理员凭据");
        }
        forumQueryService.unpublish(legacyId);
        cacheService.incrementVersion();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("ok", true);
        return ResponseEntity.ok().contentType(JSON).body(body);
    }

    private static long parseUserId(String header) {
        if (header == null || header.isBlank()) {
            throw new UnauthorizedException("缺少 X-Lab-User");
        }
        try {
            long id = Long.parseLong(header.trim());
            if (id <= 0) {
                throw new NumberFormatException("non-positive");
            }
            return id;
        } catch (NumberFormatException e) {
            throw new BadRequestException("X-Lab-User 必须是 users.id 数字");
        }
    }

    private static ResponseEntity<String> okJson(String body) {
        return ResponseEntity.ok().contentType(JSON).body(body);
    }
}


