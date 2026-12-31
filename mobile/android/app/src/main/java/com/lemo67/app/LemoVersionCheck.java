package com.lemo67.app;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * App 版本检测（纯 Java 可单测）。
 *
 * Alpha 期不做应用内更新，只读站点静态 `app-version.json`：
 * - 仅 HTTPS + 当前站点；不携带任何用户数据；
 * - 只读取站点、构建号、更新和反馈地址，兼容未标站点的旧清单；
 * - 网络失败静默忽略，不阻塞启动、不弹错误。
 */
final class LemoVersionCheck {

    private static final boolean GLOBAL = "lemo67.net".equals(LemoSecurityPolicy.APP_HOST);
    static final String MANIFEST_URL = LemoSecurityPolicy.APP_ORIGIN
            + (GLOBAL ? "/app-version-global.json" : "/app-version.json");
    static final String DEFAULT_FEEDBACK_URL = "https://" + LemoSecurityPolicy.APP_HOST + "/help";
    private static final int TIMEOUT_MS = 5_000;
    private static final int MAX_BYTES = 64 * 1024;

    private static final Pattern TARGET = Pattern.compile("\"target\"\\s*:\\s*\"([^\"]*)\"");
    private static final Pattern LATEST = Pattern.compile("\"latestVersionCode\"\\s*:\\s*(\\d+)");
    private static final Pattern UPDATE = Pattern.compile("\"updateUrl\"\\s*:\\s*\"([^\"]*)\"");
    private static final Pattern FEEDBACK = Pattern.compile("\"feedbackUrl\"\\s*:\\s*\"([^\"]*)\"");

    private LemoVersionCheck() {}

    static final class Manifest {
        final int latestVersionCode;
        final String updateUrl;
        final String feedbackUrl;

        Manifest(int latestVersionCode, String updateUrl, String feedbackUrl) {
            this.latestVersionCode = latestVersionCode;
            this.updateUrl = updateUrl;
            this.feedbackUrl = feedbackUrl;
        }
    }

    static Manifest parse(String json) {
        if (json == null || json.isEmpty()) return null;
        Matcher target = TARGET.matcher(json);
        if (target.find() && !(GLOBAL ? "global" : "cn").equals(target.group(1))) return null;
        Matcher latest = LATEST.matcher(json);
        if (!latest.find()) return null;
        int code;
        try {
            code = Integer.parseInt(latest.group(1));
        } catch (NumberFormatException ignored) {
            return null;
        }
        if (code <= 0) return null;
        Matcher update = UPDATE.matcher(json);
        Matcher feedback = FEEDBACK.matcher(json);
        // 配错站点时拒绝整个版本号，避免弹出无法完成的更新。
        String url = update.find() ? safeUrl(update.group(1)) : "";
        if (url.isEmpty()) return null;
        return new Manifest(
                code,
                url,
                feedback.find() ? safeUrl(feedback.group(1)) : DEFAULT_FEEDBACK_URL
        );
    }

    static boolean isUpdateAvailable(int currentVersionCode, Manifest manifest) {
        return manifest != null && manifest.latestVersionCode > currentVersionCode;
    }

    /** 只允许 当前包的 HTTPS 站点 下的更新/反馈地址，拒绝 javascript/外域。 */
    static String safeUrl(String raw) {
        if (raw == null) return "";
        String value = raw.trim();
        if (!LemoSecurityPolicy.isAllowedMainFrame(value)) return "";
        return value;
    }

    static Manifest fetch() {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(MANIFEST_URL);
            connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(TIMEOUT_MS);
            connection.setReadTimeout(TIMEOUT_MS);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("Accept", "application/json");
            int code = connection.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) return null;
            try (InputStream input = connection.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[4096];
                int total = 0;
                int read;
                while ((read = input.read(buffer)) != -1) {
                    total += read;
                    if (total > MAX_BYTES) return null;
                    out.write(buffer, 0, read);
                }
                return parse(out.toString(StandardCharsets.UTF_8.name()));
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
