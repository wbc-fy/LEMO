package com.lemo67.app;

import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.TimeZone;
import java.text.SimpleDateFormat;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;

/**
 * 模型下载安全策略（纯 Java，可在 JVM 单测中验证）。
 *
 * 全壳层唯一的「这个 URL 能不能下载」判定点：
 * 只允许 LEMO 下载域名 + OSS 桶或国际包明确配置的私有桶的 .glb/.stl；检查签名过期、路径穿越、
 * 文件名/扩展名。重定向链由 {@link LemoDownloadProbe} 逐跳调用
 * {@link #isAllowedRedirect}，入队前再由 {@link #canEnqueue} 复核。
 */
final class LemoDownloadPolicy {

    /** 预检与入队共用的大小上限：64MB。 */
    static final long MAX_DOWNLOAD_BYTES = 64L * 1024 * 1024;

    /**
     * V0.1 内测最小授权：
     * - 原站仅 OSS 改件桶与 CDN 改件域，不再接受 lemo67.com 任意子域；
     * - 路径必须以 /mod-parts/ 开头，禁止 .. / 反斜杠 / 双斜杠；
     * - 仅 .glb/.stl。
     */
    /* minSdk 23：Set.of 是 Java 9 API，Android 10 以下会 NoSuchMethodError；
       用 Collections.unmodifiableSet + HashSet 保持同样的不可变语义。 */
    private static final Set<String> DOWNLOAD_HOSTS = Collections.unmodifiableSet(
            new HashSet<>(Arrays.asList(
                    "mods.lemo67.com",
                    "lemo-mods-hb2.oss-cn-beijing.aliyuncs.com"
            ))
    );

    /**
     * start() 的纯决策结果，供 JVM 单测覆盖「旧版授权后是否仍预检」。
     */
    enum Decision {
        /** URL 不合法/已过期：不下载、也不请求权限。 */
        REJECT,
        /** 旧版 Android 缺存储权限：先请求权限；授权回调必须重新走 start()。 */
        REQUEST_PERMISSION,
        /** 进入受限网络预检；只有预检成功才允许 enqueue。 */
        PREFLIGHT
    }

    private LemoDownloadPolicy() {}

    static boolean isAllowedHost(String host) {
        return host != null && DOWNLOAD_HOSTS.contains(host.toLowerCase(Locale.ROOT));
    }

    static boolean isAllowedDownloadUrl(String rawUrl, long nowEpochSeconds) {
        URI uri = parse(rawUrl);
        if (uri == null || uri.getHost() == null || uri.getUserInfo() != null) return false;
        if (!isAllowedHost(uri.getHost())) return signedModel(uri, nowEpochSeconds, BuildConfig.LEMO_R2_DOWNLOAD_HOST);
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        int port = uri.getPort();
        if (port != -1 && port != 443) return false;
        String path = uri.getPath();
        if (path == null || !isModelPath(path)) return false;
        String lowerPath = path.toLowerCase(Locale.ROOT);
        if (!lowerPath.startsWith("/mod-parts/")) return false;
        if (lowerPath.contains("..") || lowerPath.contains("\\") || lowerPath.contains("//")) return false;
        return !isExpired(rawUrl, nowEpochSeconds);
    }

    // 只接受本站签发的 GET 链接形态。签名由存储端在原 Range 预检及下载时校验。
    static boolean signedModel(URI uri, long now, String host) {
        if (uri == null || host.isEmpty() || !host.equals(uri.getRawAuthority()) ||
                !"https".equals(uri.getScheme()) || uri.getFragment() != null || uri.getRawQuery() == null ||
                !uri.getRawPath().matches("/lemo-intl-mods/mod-parts/[a-zA-Z0-9]+/[\\w-]+(?:\\.processed\\.[\\w-]+\\.glb|\\.(?:glb|stl))")) return false;
        Map<String,String> params = new HashMap<>();
        for (String pair : uri.getRawQuery().split("&", -1)) {
            int eq = pair.indexOf('=');
            if (eq <= 0 || !pair.substring(0,eq).matches("X-Amz-[A-Za-z0-9-]+") ||
                    params.put(pair.substring(0,eq),pair.substring(eq+1)) != null) return false;
        }
        String date = params.get("X-Amz-Date");
        String signature = params.get("X-Amz-Signature");
        String credential = params.get("X-Amz-Credential");
        if (params.size() != 6 || !"AWS4-HMAC-SHA256".equals(params.get("X-Amz-Algorithm")) ||
                !"host".equals(params.get("X-Amz-SignedHeaders")) ||
                signature == null || !signature.matches("[a-f0-9]{64}") ||
                date == null || !date.matches("[0-9]{8}T[0-9]{6}Z") || credential == null) return false;
        try {
            if (!URLDecoder.decode(credential, "UTF-8").matches("[0-9a-f]{32}/" + date.substring(0,8) + "/auto/s3/aws4_request")) return false;
            SimpleDateFormat utc = new SimpleDateFormat("yyyyMMdd'T'HHmmss'Z'", Locale.ROOT);
            utc.setLenient(false);
            utc.setTimeZone(TimeZone.getTimeZone("UTC"));
            long issued = utc.parse(date).getTime() / 1000;
            int ttl = Integer.parseInt(params.get("X-Amz-Expires"));
            return issued <= now + 60 && ttl > 0 && ttl <= 300 && issued + ttl > now + 5;
        } catch (Exception invalid) { return false; }
    }

    static boolean isPrivateModel(String raw) {
        URI uri = parse(raw);
        return uri != null && !BuildConfig.LEMO_R2_DOWNLOAD_HOST.isEmpty()
                && BuildConfig.LEMO_R2_DOWNLOAD_HOST.equals(uri.getHost());
    }

    static boolean isAllowedRedirect(String rawUrl, long nowEpochSeconds) {
        return isAllowedDownloadUrl(rawUrl, nowEpochSeconds);
    }

    /**
     * start() 的唯一决策函数（纯 Java，可单测）。
     *
     * 关键回归：旧版 Android 在用户授权后曾直接 enqueue，绕过了 HEAD/Range
     * 预检。这里把「授权后」显式归到 PREFLIGHT：permissionGranted=true 只表示
     * 可以联网预检，不代表可以跳过预检。
     */
    static Decision decideStart(String rawUrl, long nowEpochSeconds,
                                boolean permissionRequired, boolean permissionGranted) {
        if (!isAllowedDownloadUrl(rawUrl, nowEpochSeconds)) return Decision.REJECT;
        if (permissionRequired && !permissionGranted) return Decision.REQUEST_PERMISSION;
        return Decision.PREFLIGHT;
    }

    /**
     * enqueue 前的最后一道纯校验：必须有成功的预检结果（finalUrl），
     * 且最终 URL 仍满足同一策略；DownloadManager 只接收这个最终 URL。
     */
    static boolean canEnqueue(String originalUrl, String finalUrl,
                              long contentLength, String mimeType, long nowEpochSeconds) {
        if (!isAllowedDownloadUrl(originalUrl, nowEpochSeconds)) return false;
        if (!isAllowedDownloadUrl(finalUrl, nowEpochSeconds)) return false;
        if ((isPrivateModel(originalUrl) || isPrivateModel(finalUrl)) && !originalUrl.equals(finalUrl)) return false;
        /* 未知大小（-1 / 0）不能放行：否则 DownloadManager 可下载任意大小文件，
           预检阶段的 64MB 上限形同虚设。 */
        if (contentLength <= 0 || contentLength > MAX_DOWNLOAD_BYTES) return false;
        String type = mimeType == null ? "" : mimeType.trim().toLowerCase(Locale.ROOT);
        return !type.startsWith("text/html");
    }

    /** 从最终 URL 的 path 末段取原始文件名，交给 {@link #sanitizeFileName} 再清洗。 */
    static String fileNameFromUrl(String rawUrl) {
        URI uri = parse(rawUrl);
        if (uri == null) return "";
        String path = uri.getPath();
        if (path == null || path.isEmpty()) return "";
        int slash = path.lastIndexOf('/');
        return slash >= 0 ? path.substring(slash + 1) : path;
    }

    static boolean isModelPath(String path) {
        if (path == null) return false;
        String lower = path.toLowerCase(Locale.ROOT);
        return lower.endsWith(".glb") || lower.endsWith(".stl");
    }

    static String extensionOf(String nameOrUrl) {
        if (nameOrUrl == null) return "";
        String path = nameOrUrl;
        int query = path.indexOf('?');
        if (query >= 0) path = path.substring(0, query);
        int slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
        if (slash >= 0) path = path.substring(slash + 1);
        int dot = path.lastIndexOf('.');
        if (dot < 0 || dot == path.length() - 1) return "";
        return path.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    /**
     * 文件名只取 basename，去掉路径分隔符/控制字符/Windows 非法字符；
     * 必须以 .glb/.stl 结尾，否则回退到 lemo-model.<ext>。
     */
    static String sanitizeFileName(String rawName, String fallbackUrl) {
        String name = rawName == null ? "" : rawName;
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0) name = name.substring(slash + 1);
        name = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        name = name.replaceAll("^\\.+", "").replaceAll("\\.+$", "");
        if (name.isEmpty()) name = "lemo-model";
        String ext = extensionOf(name);
        if (!"glb".equals(ext) && !"stl".equals(ext)) {
            String fallbackExt = extensionOf(fallbackUrl);
            if (!"glb".equals(fallbackExt) && !"stl".equals(fallbackExt)) {
                return "";
            }
            name = name + "." + fallbackExt;
        }
        if (name.length() > 120) {
            String suffix = "." + extensionOf(name);
            name = name.substring(0, Math.max(1, 120 - suffix.length())) + suffix;
        }
        return name;
    }

    /** OSS/网关签名 URL 带 Expires（epoch 秒）；过期或即将过期直接拒绝。 */
    static boolean isExpired(String rawUrl, long nowEpochSeconds) {
        URI uri = parse(rawUrl);
        if (uri == null || uri.getRawQuery() == null) return false;
        for (String pair : uri.getRawQuery().split("&")) {
            int eq = pair.indexOf('=');
            if (eq <= 0) continue;
            String key = pair.substring(0, eq);
            if (!"Expires".equalsIgnoreCase(key)) continue;
            try {
                long expires = Long.parseLong(URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8.name()));
                return expires <= nowEpochSeconds + 5;
            } catch (Exception ignored) {
                return true;
            }
        }
        return false;
    }

    static URI parse(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return null;
        try {
            return new URI(rawUrl);
        } catch (URISyntaxException ignored) {
            return null;
        }
    }
}
