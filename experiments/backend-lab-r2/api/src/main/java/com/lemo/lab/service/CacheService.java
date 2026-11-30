package com.lemo.lab.service;

import com.lemo.lab.model.SortKey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.LongAdder;

/**
 * 可选 Redis 缓存（契约 §4）。
 *
 * <p>默认关闭：{@code LAB_CACHE_ENABLED=false} 时完全不触达 Redis（不连接、不异常）。
 * 开启后只缓存第一页：键 {@code lab:forum:v{version}:{category|all}:{sort}:{limit}}，
 * TTL 15–25s 随机，值为完整响应 JSON。
 *
 * <p>故障策略：连接/命令超时由配置固定为 200ms；本类对全部异常兜底并打开 1s 熔断，
 * 期间直接回源 DB，因此 Redis 不可用时不会 5xx，且首个失败请求后不会连续等待超时。
 */
@Service
public class CacheService {

    static final String VERSION_KEY = "lab:forum:version";
    private static final String KEY_PREFIX = "lab:forum:v";
    private static final long FAILURE_COOLDOWN_MILLIS = 1_000L;

    private static final Logger log = LoggerFactory.getLogger(CacheService.class);

    private final LongAdder hits = new LongAdder();
    private final LongAdder misses = new LongAdder();
    private final LongAdder sqlLoads = new LongAdder();
    private final boolean enabled;
    private final StringRedisTemplate redis;
    private volatile long redisDownUntil = 0L;

    public CacheService(@Value("${lab.cache.enabled:false}") boolean enabled,
                        ObjectProvider<StringRedisTemplate> redisProvider) {
        this.enabled = enabled;
        this.redis = redisProvider.getIfAvailable();
        if (enabled && redis == null) {
            log.warn("lab.cache.enabled=true 但 StringRedisTemplate 不可用，缓存将始终回源 DB");
        }
    }

    public boolean enabled() {
        return enabled;
    }
    public void recordHit() { hits.increment(); }
    public void recordMiss() { misses.increment(); }
    public void recordSqlLoad() { sqlLoads.increment(); }
    public long hits() { return hits.sum(); }
    public long misses() { return misses.sum(); }
    public long sqlLoads() { return sqlLoads.sum(); }
    public void resetCounters() { hits.reset(); misses.reset(); sqlLoads.reset(); }

    /** 读 lab:forum:version；缺失视为 0，Redis 异常也返回 0（回源 DB）。 */
    public String getVersion() {
        if (!available()) {
            return "0";
        }
        try {
            String version = redis.opsForValue().get(VERSION_KEY);
            return (version == null || version.isBlank()) ? "0" : version;
        } catch (Exception e) {
            markDown("读取缓存版本", e);
            return "0";
        }
    }

    /** 返回缓存命中值；未命中或 Redis 异常返回 null。 */
    public String get(String key) {
        if (!available()) {
            return null;
        }
        try {
            return redis.opsForValue().get(key);
        } catch (Exception e) {
            markDown("读取缓存", e);
            return null;
        }
    }

    /** 写入第一页缓存，TTL 15–25s；失败静默回源语义（不影响请求结果）。 */
    public void put(String key, String value) {
        if (!available()) {
            return;
        }
        try {
            int ttlSeconds = 15 + ThreadLocalRandom.current().nextInt(11);
            redis.opsForValue().set(key, value, Duration.ofSeconds(ttlSeconds));
        } catch (Exception e) {
            markDown("写入缓存", e);
        }
    }

    /** 下架等写操作后递增版本，使下一次请求立即换键。 */
    public void incrementVersion() {
        if (!available()) {
            return;
        }
        try {
            redis.opsForValue().increment(VERSION_KEY);
        } catch (Exception e) {
            markDown("递增缓存版本", e);
        }
    }

    /** 契约键格式：lab:forum:v{version}:{category|all}:{sort}:{limit}。 */
    public String firstPageKey(String version, String category, SortKey sort, int limit) {
        String categoryPart = (category == null || category.isEmpty()) ? "all" : category;
        return KEY_PREFIX + version + ":" + categoryPart + ":" + sort.wireName() + ":" + limit;
    }

    private boolean available() {
        return enabled && redis != null && System.currentTimeMillis() >= redisDownUntil;
    }

    private void markDown(String action, Exception e) {
        redisDownUntil = System.currentTimeMillis() + FAILURE_COOLDOWN_MILLIS;
        log.warn("Redis {}失败，回源 DB（{}ms 内跳过 Redis）：{}",
                action, FAILURE_COOLDOWN_MILLIS, e.toString());
    }
}

