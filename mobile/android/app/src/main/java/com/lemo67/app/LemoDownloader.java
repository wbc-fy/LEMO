package com.lemo67.app;

import android.Manifest;
import android.app.DownloadManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 模型下载：先做受限预检（域名/协议/扩展名/签名过期/重定向），再交给系统
 * DownloadManager。
 *
 * 站点原有逻辑是 `window.location.href = 限时 URL`，浏览器由服务端 Content-
 * Disposition 下载；WebView 没有下载管理器，所以壳层接管。壳层只负责把已经
 * 由服务端授权的 URL 落到系统 Downloads/LEMO，不改变服务端授权/签名逻辑。
 */
final class LemoDownloader {

    static final int REQUEST_WRITE_STORAGE = 7101;
    private static final int MAX_REDIRECTS = 5;
    private static final long MAX_BYTES = 64L * 1024 * 1024;
    private static final long DEDUPE_WINDOW_MS = 10_000L;
    private static final String DOWNLOAD_SUBDIR = "LEMO";
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    /** 最近发起过的 URL，挡住双击/连点造成的重复下载；不持久化。 */
    private static final Map<String, Long> RECENT = new ConcurrentHashMap<>();
    /** 已进入域名/重定向预检、尚未 enqueue 的 URL。 */
    private static final Map<String, Long> PENDING = new ConcurrentHashMap<>();

    private LemoDownloader() {}

    static void start(MainActivity activity, WebView webView, Uri uri, String contentDisposition, String mimeType) {
        if (activity == null || uri == null) return;
        long now = System.currentTimeMillis() / 1000L;
        String raw = uri.toString();
        if (!LemoDownloadPolicy.isAllowedDownloadUrl(raw, now)) {
            toast(activity, "下载链接无效、已过期或不是模型文件");
            return;
        }
        if (isDuplicate(raw)) {
            toast(activity, "正在下载，请稍候");
            return;
        }
        long nowMillis = System.currentTimeMillis();
        if (PENDING.putIfAbsent(raw, nowMillis) != null) {
            toast(activity, "正在校验下载地址，请稍候");
            return;
        }
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P
                && ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
            PENDING.remove(raw);
            activity.queueDownload(uri, contentDisposition, mimeType);
            ActivityCompat.requestPermissions(
                    activity,
                    new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},
                    REQUEST_WRITE_STORAGE
            );
            return;
        }
        preflight(activity, webView, uri, contentDisposition, mimeType);
    }
    static void resumeAfterPermission(MainActivity activity, WebView webView, Uri uri,
                                      String contentDisposition, String mimeType) {
        start(activity, webView, uri, contentDisposition, mimeType);
    }

    private static void preflight(MainActivity activity, WebView webView, Uri uri,
                                  String contentDisposition, String mimeType) {
        final String original = uri.toString();
        // WebView.getSettings 只能在 UI 线程调用；后台预检只带 UA 字符串。
        final String userAgent = webView == null ? null : webView.getSettings().getUserAgentString();
        EXECUTOR.execute(() -> {
            try {
                Probe probe = probe(userAgent, original);
                if (probe == null) {
                    PENDING.remove(original);
                    toast(activity, "模型下载地址校验失败，请回到作品页重试");
                    return;
                }
                if (probe.contentLength > MAX_BYTES) {
                    PENDING.remove(original);
                    toast(activity, "模型文件超过 64MB，已取消下载");
                    return;
                }
                if (probe.mimeType != null && probe.mimeType.toLowerCase(Locale.ROOT).startsWith("text/html")) {
                    PENDING.remove(original);
                    toast(activity, "服务端返回的不是模型文件");
                    return;
                }
                String fileName = LemoDownloadPolicy.sanitizeFileName(
                        Uri.parse(probe.finalUrl).getLastPathSegment(),
                        probe.finalUrl
                );
                if (fileName.isEmpty()) {
                    PENDING.remove(original);
                    toast(activity, "无法识别模型文件名，已取消下载");
                    return;
                }
                activity.runOnUiThread(() -> {
                    try {
                        enqueue(activity, webView, original, probe, fileName);
                    } finally {
                        PENDING.remove(original);
                    }
                });
            } catch (Exception error) {
                PENDING.remove(original);
                toast(activity, "模型下载地址不可达，请稍后重试");
            }
        });
    }

    private static Probe probe(String userAgent, String rawUrl) throws IOException {
        String current = rawUrl;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            long now = System.currentTimeMillis() / 1000L;
            if (!LemoDownloadPolicy.isAllowedDownloadUrl(current, now)) return null;
            URL url = new URL(current);
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(15_000);
                connection.setReadTimeout(15_000);
                connection.setRequestMethod("HEAD");
                connection.setRequestProperty("Accept", "application/octet-stream,model/gltf-binary,model/stl,*/*");
                if (userAgent != null) connection.setRequestProperty("User-Agent", userAgent);
                String cookie = CookieManager.getInstance().getCookie(current);
                if (cookie != null && !cookie.isEmpty()) connection.setRequestProperty("Cookie", cookie);
                connection.connect();

                int code = connection.getResponseCode();
                if (isRedirect(code)) {
                    String location = connection.getHeaderField("Location");
                    if (location == null || location.trim().isEmpty()) return null;
                    current = new URL(url, location).toString();
                    continue;
                }
                if (code == HttpURLConnection.HTTP_OK || code == 206) {
                    return new Probe(
                            current,
                            contentLength(connection),
                            connection.getContentType(),
                            connection.getHeaderField("Content-Disposition")
                    );
                }
                if (code == 405 || code == 403 || code == 501) {
                    // 少量对象存储不支持 HEAD；用 Range GET 只读响应头，不读正文。
                    return probeWithRangeGet(userAgent, url, current);
                }
                return null;
            } finally {
                connection.disconnect();
            }
        }
        return null;
    }

    private static Probe probeWithRangeGet(String userAgent, URL url, String current) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(15_000);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("Range", "bytes=0-0");
            if (userAgent != null) connection.setRequestProperty("User-Agent", userAgent);
            connection.connect();
            int code = connection.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK && code != 206) return null;
            long length = parseContentRangeLength(connection.getHeaderField("Content-Range"));
            if (length <= 0) length = contentLength(connection);
            return new Probe(
                    current,
                    length,
                    connection.getContentType(),
                    connection.getHeaderField("Content-Disposition")
            );
        } finally {
            connection.disconnect();
        }
    }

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

    private static void enqueue(MainActivity activity, WebView webView, String original,
                                Probe probe, String fileName) {
        if (activity.isFinishing() || activity.isDestroyed()) return;
        if (isDuplicate(original)) {
            toast(activity, "正在下载，请稍候");
            return;
        }
        try {
            DownloadManager manager = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) {
                toast(activity, "系统下载服务不可用");
                return;
            }
            if (hasActiveDownload(manager, probe.finalUrl)) {
                toast(activity, "这个模型正在下载，请稍候");
                return;
            }

            // MIME 由服务端壳层按扩展名定值，不信任响应头（主分支安全审查要求）。
            boolean stl = fileName.toLowerCase(Locale.ROOT).endsWith(".stl");
            String mime = stl ? "model/stl" : "model/gltf-binary";

            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(probe.finalUrl));
            request.setTitle(fileName);
            request.setDescription("乐模 LEMO 模型下载");
            request.setMimeType(mime);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, DOWNLOAD_SUBDIR + "/" + fileName);

            String cookie = CookieManager.getInstance().getCookie(probe.finalUrl);
            if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
            if (webView != null) {
                String userAgent = webView.getSettings().getUserAgentString();
                if (userAgent != null && !userAgent.isEmpty()) request.addRequestHeader("User-Agent", userAgent);
            }

            manager.enqueue(request);
            RECENT.put(original, System.currentTimeMillis());
            toast(activity, "开始下载：" + fileName);
        } catch (Exception error) {
            toast(activity, "下载没有开始，请稍后重试");
        }
    }

    private static boolean hasActiveDownload(DownloadManager manager, String finalUrl) {
        DownloadManager.Query query = new DownloadManager.Query()
                .setFilterByStatus(DownloadManager.STATUS_RUNNING | DownloadManager.STATUS_PENDING);
        try (Cursor cursor = manager.query(query)) {
            int column = cursor.getColumnIndex(DownloadManager.COLUMN_URI);
            while (cursor.moveToNext()) {
                if (column >= 0 && finalUrl.equals(cursor.getString(column))) return true;
            }
        } catch (Exception ignored) {
            // 查询失败不阻塞下载；最终仍由服务端授权与文件名策略兜底。
        }
        return false;
    }

    private static boolean isDuplicate(String url) {
        long now = System.currentTimeMillis();
        Long last = RECENT.get(url);
        if (last == null) return false;
        if (now - last > DEDUPE_WINDOW_MS) {
            RECENT.remove(url, last);
            return false;
        }
        return true;
    }

    private static void toast(MainActivity activity, String message) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        activity.runOnUiThread(() -> Toast.makeText(activity, message, Toast.LENGTH_SHORT).show());
    }

    private static final class Probe {
        final String finalUrl;
        final long contentLength;
        final String mimeType;
        final String disposition;

        Probe(String finalUrl, long contentLength, String mimeType, String disposition) {
            this.finalUrl = finalUrl;
            this.contentLength = contentLength;
            this.mimeType = mimeType;
            this.disposition = disposition;
        }
    }
}
