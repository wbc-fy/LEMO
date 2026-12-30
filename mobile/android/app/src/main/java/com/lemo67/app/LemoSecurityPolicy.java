package com.lemo67.app;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * 壳层导航安全策略（纯 Java，可在 JVM 单测中验证）。
 *
 * 边界：
 * - 主框架：只允许 当前包的 HTTPS 站点（apex）；www 先规范化到 apex，
 *   保证 Capacitor 原生桥只注入唯一桥 origin；开发构建额外允许模拟器本机地址。
 * - 子资源：只禁止危险协议/明文；HTTPS 的 CDN、OSS、Turnstile 保持可达，
 *   避免把未来新增的合法子资源域名误杀。
 * - 外部窗口：只接受 HTTPS，且由用户手势触发（由 WebChromeClient 判断）。
 * - 桥：Capacitor 只向 app origin 注入；这里不把外部 origin 放进 WebView。
 */
final class LemoSecurityPolicy {

    static final String APP_HOST = BuildConfig.LEMO_HOST;
    static final String WWW_HOST = "www." + APP_HOST;
    /* minSdk 23：Set.of 是 Java 9 API，旧系统会 NoSuchMethodError。 */
    private static final Set<String> APP_HOSTS = Collections.unmodifiableSet(
            new HashSet<>(Arrays.asList(APP_HOST))
    );
    private static final Set<String> LOCAL_HOSTS = Collections.unmodifiableSet(
            new HashSet<>(Arrays.asList("localhost", "127.0.0.1", "10.0.2.2"))
    );

    private LemoSecurityPolicy() {}

    static final String ACCOUNT_ENTRY = "https://lemo67.com/community";
    static final String APP_ORIGIN = "https://" + APP_HOST;
    static final String HANDOFF = APP_ORIGIN + "/sso";

    // 仅国际壳、原页面的固定授权链接。管理、隐私及普通外链仍交给浏览器。
    static boolean opensAccount(String current, String target, boolean redirect) {
        return "lemo67.net".equals(APP_HOST) && !redirect && isBridgeOrigin(current)
                && ACCOUNT_ENTRY.equals(target);
    }

    static boolean isAccountPage(String raw) {
        URI uri = parse(raw);
        return uri != null && "https".equals(uri.getScheme()) && "lemo67.com".equals(uri.getRawAuthority());
    }

    static boolean allowsAccountDocument(String method, String raw) {
        return "lemo67.net".equals(APP_HOST) && (("GET".equals(method) && isAccountPage(raw))
                || ("POST".equals(method) && HANDOFF.equals(raw)));
    }

    static boolean validEntry(String page, String value) {
        return "lemo67.net".equals(APP_HOST) && HANDOFF.equals(page)
                && value != null && value.matches("\"[a-f0-9]{64}\"");
    }

    static boolean isAppHost(String host) {
        return host != null && APP_HOSTS.contains(host.toLowerCase(Locale.ROOT));
    }

    static boolean isLocalHost(String host) {
        return host != null && LOCAL_HOSTS.contains(host.toLowerCase(Locale.ROOT));
    }

    /** 主框架是否允许留在 WebView。只允许 当前包的 HTTPS 站点，不接受 www/其他子域。 */
    static boolean isAllowedMainFrame(String rawUrl) {
        URI uri = parse(rawUrl);
        if (uri == null || uri.getHost() == null || uri.getUserInfo() != null) return false;
        if (!isAppHost(uri.getHost())) return false;
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        int port = uri.getPort();
        return port == -1 || port == 443;
    }

    /** 原生桥只注入这个唯一 origin；www 页面必须先规范化，不允许直接拿到桥。 */
    static boolean isBridgeOrigin(String rawUrl) {
        return isAllowedMainFrame(rawUrl);
    }

    /** 旧域名 www 的导航在主框架内规范到 apex，路径/查询/锚点保持不变。 */
    static String canonicalMainFrame(String rawUrl) {
        URI uri = parse(rawUrl);
        if (uri == null || uri.getHost() == null || uri.getUserInfo() != null) return rawUrl;
        if (!"https".equalsIgnoreCase(uri.getScheme())) return rawUrl;
        int port = uri.getPort();
        if (port != -1 && port != 443) return rawUrl;
        if (!WWW_HOST.equalsIgnoreCase(uri.getHost())) return rawUrl;
        try {
            return new URI("https", null, APP_HOST, -1, uri.getPath(), uri.getQuery(), uri.getFragment()).toString();
        } catch (URISyntaxException ignored) {
            return rawUrl;
        }
    }

    static boolean isWwwMainFrame(String rawUrl) {
        URI uri = parse(rawUrl);
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
                && WWW_HOST.equalsIgnoreCase(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443)
                && uri.getUserInfo() == null;
    }

    static boolean isAboutBlank(String rawUrl) {
        return rawUrl != null && ("about:blank".equalsIgnoreCase(rawUrl.trim()));
    }

    /** 开发/调试时允许 http://10.0.2.2:3000 之类的本机地址。 */
    static boolean isAllowedDevelopmentFrame(String rawUrl) {
        URI uri = parse(rawUrl);
        if (uri == null || uri.getHost() == null || uri.getUserInfo() != null) return false;
        if (!isLocalHost(uri.getHost())) return false;
        String scheme = uri.getScheme();
        return "http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme);
    }

    /** 交给系统浏览器的网址：只允许 HTTPS、无 userInfo、默认/443 端口。 */
    static boolean isSafeExternalUrl(String rawUrl) {
        URI uri = parse(rawUrl);
        if (uri == null || uri.getHost() == null || uri.getUserInfo() != null) return false;
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        int port = uri.getPort();
        return port == -1 || port == 443;
    }

    static boolean isSafeMailOrTel(String rawUrl) {
        URI uri = parse(rawUrl);
        if (uri == null) return false;
        String scheme = uri.getScheme();
        return "mailto".equalsIgnoreCase(scheme) || "tel".equalsIgnoreCase(scheme);
    }

    /** 子资源只允许 https；开发构建额外允许本机 http。不限制合法 HTTPS 主机。 */
    static boolean isAllowedSubresourceScheme(String rawUrl, boolean allowLocal) {
        URI uri = parse(rawUrl);
        if (uri == null) return false;
        String scheme = uri.getScheme();
        if ("https".equalsIgnoreCase(scheme)) return true;
        return allowLocal && "http".equalsIgnoreCase(scheme) && isLocalHost(uri.getHost());
    }

    // 仅恢复公开阅读页路径。查询、片段、身份验证和下载操作不传给离线页。
    static String retryPath(String method, String rawUrl) {
        if (!"GET".equals(method) || !isAllowedMainFrame(rawUrl)) return "/";
        String path = parse(rawUrl).getRawPath();
        if (path == null || !path.matches("/(?:mod-parts|posts|kits|u|official|help|about)(?:/[a-zA-Z0-9_-]+)*")) return "/";
        return path;
    }

    /** Capacitor 本地错误页/离线页使用 https://localhost；不交给外部浏览器。 */
    static boolean isLocalAssetUrl(String rawUrl) {
        URI uri = parse(rawUrl);
        return uri != null && "https".equalsIgnoreCase(uri.getScheme()) && "localhost".equalsIgnoreCase(uri.getHost());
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
