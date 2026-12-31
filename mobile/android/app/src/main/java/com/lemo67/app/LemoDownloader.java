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

import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * 模型下载：壳层唯一的入队点。
 *
 * 所有下载（主框架导航拦截 + setDownloadListener）都必须先调用 {@link #start}：
 * 由 {@link LemoDownloadPolicy#decideStart} 决定「拒绝 / 请求存储权限 / 预检」，
 * 预检（{@link LemoDownloadProbe}，纯 JVM 可测）成功后再把**校验过的最终 URL**
 * 交给系统 DownloadManager。
 *
 * 站点原有逻辑是 `window.location.href = 限时 URL`，浏览器由服务端 Content-
 * Disposition 下载；WebView 没有下载管理器，所以壳层接管。壳层只负责把已经
 * 由服务端授权的 URL 落到系统 Downloads/LEMO，不改变服务端授权/签名逻辑。
 */
final class LemoDownloader {

    static final int REQUEST_WRITE_STORAGE = 7101;
    private static final long DEDUPE_WINDOW_MS = 10_000L;
    private static final int PREFLIGHT_QUEUE_CAPACITY = 4;
    private static final int RECENT_LIMIT = 64;
    private static final String DOWNLOAD_SUBDIR = "LEMO";
    /**
     * 有界预检队列：单线程顺序校验，最多排 4 个；超过直接拒绝并提示，
     * 防止连点/恶意页面把无界 LinkedBlockingQueue 和 DNS/HTTP 连接堆爆。
     */
    private static final ExecutorService EXECUTOR = new ThreadPoolExecutor(
            1, 1, 30L, TimeUnit.SECONDS,
            new ArrayBlockingQueue<Runnable>(PREFLIGHT_QUEUE_CAPACITY),
            runnable -> {
                Thread thread = new Thread(runnable, "lemo-download-preflight");
                thread.setDaemon(true);
                return thread;
            },
            new ThreadPoolExecutor.AbortPolicy()
    );
    /** 最近发起过的 URL，挡住双击/连点造成的重复下载；不持久化。 */
    private static final Map<String, Long> RECENT = new ConcurrentHashMap<>();
    /** 已进入预检、尚未 enqueue 的 URL。 */
    private static final Map<String, Long> PENDING = new ConcurrentHashMap<>();

    private LemoDownloader() {}

    static void start(MainActivity activity, WebView webView, Uri uri,
                      String contentDisposition, String mimeType) {
        if (activity == null || uri == null) return;
        String raw = uri.toString();
        long now = System.currentTimeMillis() / 1000L;
        boolean permissionRequired = requiresLegacyStoragePermission(activity);
        boolean permissionGranted = !permissionRequired;
        LemoDownloadPolicy.Decision decision =
                LemoDownloadPolicy.decideStart(raw, now, permissionRequired, permissionGranted);
        if (decision == LemoDownloadPolicy.Decision.REJECT) {
            toast(activity, "下载链接无效、已过期或不是模型文件");
            return;
        }
        if (isDuplicate(raw)) {
            toast(activity, "正在下载，请稍候");
            return;
        }
        if (decision == LemoDownloadPolicy.Decision.REQUEST_PERMISSION) {
            // 只记录待续参数并申请权限；授权回调必须重新走 start() → PREFLIGHT。
            // 这里禁止调用 enqueue：旧版直接入队会绕过 HEAD/Range 预检。
            activity.queueDownload(uri, contentDisposition, mimeType);
            ActivityCompat.requestPermissions(
                    activity,
                    new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},
                    REQUEST_WRITE_STORAGE
            );
            return;
        }
        /* Map.putIfAbsent 是 API 24；minSdk 23 用同步 contains+put 等价实现。 */
        synchronized (PENDING) {
            if (PENDING.containsKey(raw)) {
                toast(activity, "正在校验下载地址，请稍候");
                return;
            }
            PENDING.put(raw, System.currentTimeMillis());
        }
        preflight(activity, webView, uri);
    }

    /**
     * 旧版 Android 授权回调：不直接 enqueue，而是回到 {@link #start}。
     * 授权后 decideStart 返回 PREFLIGHT，保证不会再出现「授权即跳过预检」。
     */
    static void resumeAfterPermission(MainActivity activity, WebView webView, Uri uri,
                                      String contentDisposition, String mimeType) {
        start(activity, webView, uri, contentDisposition, mimeType);
    }

    private static boolean requiresLegacyStoragePermission(MainActivity activity) {
        return Build.VERSION.SDK_INT <= Build.VERSION_CODES.P
                && ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED;
    }

    private static void preflight(MainActivity activity, WebView webView, Uri uri) {
        final String original = uri.toString();
        // WebView.getSettings / CookieManager 只在 UI 线程取；后台预检只带字符串。
        final String userAgent = webView == null ? null : webView.getSettings().getUserAgentString();
        final String cookie = LemoDownloadPolicy.isPrivateModel(original) ? null : CookieManager.getInstance().getCookie(original);
        try {
            EXECUTOR.execute(() -> {
                try {
                LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe(
                        userAgent, cookie, original, (candidate, now) ->
                            LemoDownloadPolicy.isAllowedRedirect(candidate, now) &&
                            (original.equals(candidate) || (!LemoDownloadPolicy.isPrivateModel(original)
                                    && !LemoDownloadPolicy.isPrivateModel(candidate))));
                if (probe == null) {
                    PENDING.remove(original);
                    toast(activity, "模型下载地址校验失败，请回到作品页重试");
                    return;
                }
                if (probe.contentLength <= 0) {
                    PENDING.remove(original);
                    toast(activity, "无法确认模型文件大小，已取消下载");
                    return;
                }
                if (probe.contentLength > LemoDownloadPolicy.MAX_DOWNLOAD_BYTES) {
                    PENDING.remove(original);
                    toast(activity, "模型文件超过 64MB，已取消下载");
                    return;
                }
                if (probe.mimeType != null
                        && probe.mimeType.toLowerCase(Locale.ROOT).startsWith("text/html")) {
                    PENDING.remove(original);
                    toast(activity, "服务端返回的不是模型文件");
                    return;
                }
                // 文件名只从「校验后的最终 URL」推导，绝不用原始跳转地址。
                String fileName = LemoDownloadPolicy.sanitizeFileName(
                        LemoDownloadPolicy.fileNameFromUrl(probe.finalUrl),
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
        } catch (RejectedExecutionException rejected) {
            PENDING.remove(original);
            toast(activity, "下载任务较多，请稍后再试");
        }
    }

    private static void enqueue(MainActivity activity, WebView webView, String original,
                                LemoDownloadProbe.Probe probe, String fileName) {
        if (activity.isFinishing() || activity.isDestroyed()) return;
        long now = System.currentTimeMillis() / 1000L;
        // 最后一道纯校验：没有成功预检结果 / 最终 URL 不合规 / 超限 / HTML 一律不入队。
        if (!LemoDownloadPolicy.canEnqueue(
                original, probe.finalUrl, probe.contentLength, probe.mimeType, now)) {
            toast(activity, "下载校验未通过，已取消");
            return;
        }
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

            // 原始 URL 只用于去重键；DownloadManager 只接收校验过的最终 URL。
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(probe.finalUrl));
            request.setTitle(fileName);
            request.setDescription("乐模 LEMO 模型下载");
            request.setMimeType(mime);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, DOWNLOAD_SUBDIR + "/" + fileName);

            String cookie = LemoDownloadPolicy.isPrivateModel(probe.finalUrl) ? null : CookieManager.getInstance().getCookie(probe.finalUrl);
            if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
            if (webView != null) {
                String userAgent = webView.getSettings().getUserAgentString();
                if (userAgent != null && !userAgent.isEmpty()) request.addRequestHeader("User-Agent", userAgent);
            }

            manager.enqueue(request);
            RECENT.put(original, System.currentTimeMillis());
            if (RECENT.size() > RECENT_LIMIT) {
                long cutoff = System.currentTimeMillis() - DEDUPE_WINDOW_MS;
                for (Map.Entry<String, Long> entry : RECENT.entrySet()) {
                    if (entry.getValue() < cutoff) RECENT.remove(entry.getKey());
                }
            }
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
            RECENT.remove(url);
            return false;
        }
        return true;
    }

    private static void toast(MainActivity activity, String message) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        activity.runOnUiThread(() -> Toast.makeText(activity, message, Toast.LENGTH_SHORT).show());
    }
}
