package com.lemo67.app;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 下载地址网络预检（纯 Java，无 Android 依赖）。
 *
 * 抽出独立的类是为了能在普通 JVM 单测里用 {@link java.net.ServerSocket} 手写的
 * 最小 HTTP 服务端复现真实对象存储行为，不需要 MockWebServer / Android 模拟器。
 * （Android 单测类路径不含 JDK 的 {@code com.sun.net.httpserver} 包，CI 实测编译失败，
 * 故测试侧改用 ServerSocket 手写服务端。）
 * Android 特有的 WebView UA 与 Cookie 由
 * {@link LemoDownloader} 以普通 String 传入。
 *
 * 预检只读响应头，不读正文：
 * 1. 默认 HEAD；
 * 2. 对象存储对 HEAD 返回 403/405/501 时，退化为 {@code Range: bytes=0-0}
 *    GET —— OSS 预签名 URL 的签名按 GET 计算，HEAD 会 SignatureDoesNotMatch；
 * 3. 每一跳（含 Location 相对/绝对解析结果）都先交给 {@link RedirectPolicy}，
 *    最多跟随 {@link #MAX_REDIRECTS} 跳。
 */
final class LemoDownloadProbe {

    /** 每一跳的允许判定；生产实现 = {@code LemoDownloadPolicy::isAllowedDownloadUrl}。 */
    interface RedirectPolicy {
        boolean isAllowed(String rawUrl, long nowEpochSeconds);
    }

    static final int MAX_REDIRECTS = 5;

    private static final int TIMEOUT_MS = 15_000;
    private static final String ACCEPT =
            "application/octet-stream,model/gltf-binary,model/stl,*/*";
    private static final String RANGE = "bytes=0-0";

    /** 预检结果；{@link #finalUrl} 才是允许交给 DownloadManager 的地址。 */
    static final class Probe {
        final String finalUrl;
        final long contentLength;
        final String mimeType;
        final String disposition;
        final int redirects;

        Probe(String finalUrl, long contentLength, String mimeType, String disposition, int redirects) {
            this.finalUrl = finalUrl;
            this.contentLength = contentLength;
            this.mimeType = mimeType;
            this.disposition = disposition;
            this.redirects = redirects;
        }
    }

    private LemoDownloadProbe() {}

    /** 兼容无 Cookie 的调用；生产路径请用带 cookie 的重载。 */
    static Probe probe(String userAgent, String rawUrl, RedirectPolicy policy) throws IOException {
        return probe(userAgent, null, rawUrl, policy);
    }

    static Probe probe(String userAgent, String cookie, String rawUrl, RedirectPolicy policy)
            throws IOException {
        if (rawUrl == null || rawUrl.trim().isEmpty() || policy == null) return null;
        String current = rawUrl;
        int redirects = 0;
        while (redirects <= MAX_REDIRECTS) {
            long now = System.currentTimeMillis() / 1000L;
            if (!policy.isAllowed(current, now)) return null;
            URL url = new URL(current);
            if (LemoDownloadPolicy.isPrivateModel(current)) {
                return probeWithRangeGet(url, current, userAgent, null, redirects);
            }
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            try {
                configure(connection, "HEAD", userAgent, cookie);
                connection.connect();

                int code = connection.getResponseCode();
                if (isRedirect(code)) {
                    String location = connection.getHeaderField("Location");
                    if (location == null || location.trim().isEmpty()) return null;
                    // 相对 Location 按当前 URL 解析；下一轮循环会先过策略。
                    current = new URL(url, location.trim()).toString();
                    redirects += 1;
                    continue;
                }
                if (code == HttpURLConnection.HTTP_PARTIAL) {
                    /* 206 必须带有效 Content-Range 总长；只有 Content-Length 时它只是
                       Range 片段长度（如 1 字节），拿它当文件大小会让 64MB 上限失效。 */
                    long total = parseContentRangeLength(connection.getHeaderField("Content-Range"));
                    if (total <= 0) return null;
                    return new Probe(
                            current,
                            total,
                            connection.getContentType(),
                            connection.getHeaderField("Content-Disposition"),
                            redirects
                    );
                }
                if (code == HttpURLConnection.HTTP_OK) {
                    return new Probe(
                            current,
                            contentLength(connection),
                            connection.getContentType(),
                            connection.getHeaderField("Content-Disposition"),
                            redirects
                    );
                }
                if (code == HttpURLConnection.HTTP_FORBIDDEN
                        || code == HttpURLConnection.HTTP_BAD_METHOD
                        || code == HttpURLConnection.HTTP_NOT_IMPLEMENTED) {
                    // 少量对象存储不支持 HEAD；用 Range GET 只读响应头，不读正文。
                    return probeWithRangeGet(url, current, userAgent, cookie, redirects);
                }
                return null;
            } finally {
                connection.disconnect();
            }
        }
        return null;
    }

    private static void configure(HttpURLConnection connection, String method,
                                  String userAgent, String cookie) throws IOException {
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        connection.setRequestMethod(method);
        connection.setRequestProperty("Accept", ACCEPT);
        if (userAgent != null && !userAgent.isEmpty()) {
            connection.setRequestProperty("User-Agent", userAgent);
        }
        if (cookie != null && !cookie.isEmpty()) {
            connection.setRequestProperty("Cookie", cookie);
        }
    }

    private static Probe probeWithRangeGet(URL url, String current, String userAgent,
                                           String cookie, int redirects) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            configure(connection, "GET", userAgent, cookie);
            connection.setRequestProperty("Range", RANGE);
            connection.connect();
            int code = connection.getResponseCode();
            if (code == HttpURLConnection.HTTP_PARTIAL) {
                long total = parseContentRangeLength(connection.getHeaderField("Content-Range"));
                /* Range 请求被满足（206）却没有总长 → 拒绝；不许退回 Content-Length。 */
                if (total <= 0) return null;
                return new Probe(
                        current,
                        total,
                        connection.getContentType(),
                        connection.getHeaderField("Content-Disposition"),
                        redirects
                );
            }
            if (code != HttpURLConnection.HTTP_OK) return null;
            /* 服务端忽略 Range 直接回 200：Content-Length 就是完整大小。 */
            long length = contentLength(connection);
            return new Probe(
                    current,
                    length,
                    connection.getContentType(),
                    connection.getHeaderField("Content-Disposition"),
                    redirects
            );
        } finally {
            connection.disconnect();
        }
    }

    /** {@code Content-Range: bytes 0-0/292760} → 292760。 */
    private static long parseContentRangeLength(String contentRange) {
        if (contentRange == null) return -1;
        int slash = contentRange.lastIndexOf('/');
        if (slash < 0 || slash == contentRange.length() - 1) return -1;
        try {
            return Long.parseLong(contentRange.substring(slash + 1).trim());
        } catch (NumberFormatException ignored) {
            return -1;
        }
    }

    /** API 23 没有 getContentLengthLong；从响应头解析，失败再退回 int 版本。 */
    private static long contentLength(HttpURLConnection connection) {
        /* HEAD 也可能收到 206/Range 响应；Content-Range 的 total 才是完整文件大小。 */
        long rangeTotal = parseContentRangeLength(connection.getHeaderField("Content-Range"));
        if (rangeTotal > 0) return rangeTotal;
        String raw = connection.getHeaderField("Content-Length");
        if (raw != null) {
            try {
                return Long.parseLong(raw.trim());
            } catch (NumberFormatException ignored) {
                // 继续用 HttpURLConnection 的 int 值
            }
        }
        int fallback = connection.getContentLength();
        return fallback < 0 ? -1 : fallback;
    }

    private static boolean isRedirect(int code) {
        return code == 301 || code == 302 || code == 303 || code == 307 || code == 308;
    }
}
