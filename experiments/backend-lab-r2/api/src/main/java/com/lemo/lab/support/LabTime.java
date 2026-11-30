package com.lemo.lab.support;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;

/**
 * 时间统一口径：DB 中 DATETIME(3) 视作 UTC，输出 ISO-8601 且毫秒固定 3 位
 * （契约要求 {@code 2026-01-01T00:00:00.000Z}）。
 */
public final class LabTime {

    private static final DateTimeFormatter ISO_MILLIS =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

    private LabTime() {
    }

    /** Instant -> {@code 2026-01-01T00:00:00.000Z}。 */
    public static String format(Instant instant) {
        return ISO_MILLIS.format(instant);
    }

    /** 游标里的时间串 -> Instant；格式非法抛 {@link java.time.format.DateTimeParseException}。 */
    public static Instant parseIso(String value) {
        return Instant.parse(value);
    }

    /** DATETIME(3) 读取值（无时区）按 UTC 解释。 */
    public static Instant fromUtcLocal(LocalDateTime value) {
        return value.toInstant(ZoneOffset.UTC);
    }

    /** Instant -> 写回 DATETIME(3) 的 UTC 本地时间。 */
    public static LocalDateTime toUtcLocal(Instant instant) {
        return LocalDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
