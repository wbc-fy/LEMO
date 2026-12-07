package com.lemo67.app;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import java.util.Set;

/**
 * 壳层导航安全策略（纯 Java，可在 JVM 单测中验证）。
 *
 * 边界：
 * - 主框架：只允许 LEMO 自有 HTTPS origin；开发构建额外允许模拟器本机地址。
 * - 子资源：只禁止危险协议/明文；HTTPS 的 CDN、OSS、Turnstile 保持可达，
 *   避免把未来新增的合法子资源域名误杀。
 * - 外部窗口：只接受 http/https，且由用户手势触发（由 WebChromeClient 判断）。
 * - 桥：Capacitor 只向 app origin 注入；这里不把外部 origin 放进 WebView。
 */
final class LemoSecurityPolicy {

    static final String APP_HOST = "lemo67.com";
    static final String WWW_HOST = "www.lemo67.com";
    private static final Set<String> APP_HOSTS = Set.of(APP_HOST, WWW_HOST);
    private static final Set<String> LOCAL_HOSTS = Set.of("localhost", "127.0.0.1", "10.0.2.2");

    private LemoSecurityPolicy() {}

    static boolean isAppHost(String host) {
        return host != null && APP_HOSTS.contains(host.toLowerCase(Locale.ROOT));
    }

    static boolean isLocalHost(String host) {
        return host != null && LOCAL_HOSTS.contains(host.toLowerCase(Locale.ROOT));
    }

    /** 主框架是否允许留在 WebView。release 只允许 https://lemo67.com 与 www。 */
    static boolean isAllowedMainFrame(String rawUrl) {
        URI uri = parse(rawUrl);
        if (uri == null || uri.getHost() == null || uri.getUserInfo() != null) return false;
        if (!isAppHost(uri.getHost())) return false;
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        int port = uri.getPort();
        return port == -1 || port == 443;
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
