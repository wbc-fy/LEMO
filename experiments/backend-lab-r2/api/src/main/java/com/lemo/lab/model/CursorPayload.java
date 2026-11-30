package com.lemo.lab.model;

/**
 * 游标 JSON（base64url 编码前）逐字段对应契约 §3：
 * {@code {"v":1,"s":"lastReply","c":"","p":0,"k1":"2026-..","k2":0,"id":123}}。
 *
 * <p>k1 统一以字符串承载：时间排序为 ISO-8601 毫秒串，hot 排序为 replies_count 的十进制串；
 * k2 在 hot 排序为 likes，其余排序恒为 0。
 */
public record CursorPayload(
        int v,
        String s,
        String c,
        int p,
        String k1,
        long k2,
        long id) {
}
