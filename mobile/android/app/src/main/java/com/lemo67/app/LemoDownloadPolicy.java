package com.lemo67.app;

import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;

/**
 * 模型下载安全策略（纯 Java，可在 JVM 单测中验证）。
 *
 * 只允许 LEMO 下载域名 + OSS 桶的 .glb/.stl；检查签名过期、路径穿越、
 * 文件名/扩展名；重定向链由 LemoDownloader 逐跳调用 {@link #isAllowedRedirect}。
 */
final class LemoDownloadPolicy {

    /**
     * V0.1 内测最小授权：
     * - 仅 OSS 改件桶与 CDN 改件域，不再接受 lemo67.com 任意子域；
     * - 路径必须以 /mod-parts/ 开头，禁止 .. / 反斜杠 / 双斜杠；
     * - 仅 .glb/.stl。
     */
    private static final Set<String> DOWNLOAD_HOSTS = Set.of(
            "mods.lemo67.com",
            "lemo-mods-hb2.oss-cn-beijing.aliyuncs.com"
    );

    private LemoDownloadPolicy() {}

    static boolean isAllowedHost(String host) {
        return host != null && DOWNLOAD_HOSTS.contains(host.toLowerCase(Locale.ROOT));
    }

    static boolean isAllowedDownloadUrl(String rawUrl, long nowEpochSeconds) {
        URI uri = parse(rawUrl);
        if (uri == null || uri.getHost() == null || uri.getUserInfo() != null) return false;
        if (!isAllowedHost(uri.getHost())) return false;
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

    static boolean isAllowedRedirect(String rawUrl, long nowEpochSeconds) {
        return isAllowedDownloadUrl(rawUrl, nowEpochSeconds);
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
