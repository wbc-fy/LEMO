package com.lemo67.app;

import android.Manifest;
import android.app.DownloadManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * 模型下载桥：把站点里的「window.location.href = 限时下载地址」落到系统 DownloadManager。
 *
 * 站点原有下载逻辑不能改（线上还要给浏览器用），Android WebView 又没有下载管理器，
 * 所以由壳层在导航前拦截模型链接。
 *
 * 白名单（V0.1 内测，最小授权）：
 *   - 域名：仅 OSS 改件桶与 CDN 改件域（不接受 lemo67.com 任意子域/任意路径）；
 *   - 路径：必须以 /mod-parts/ 开头，禁止 .. / 反斜杠 / 双斜杠；
 *   - 类型：仅 .glb/.stl，MIME 由服务端壳层按扩展名定值，不信任响应头；
 *   - 不再把 attachment/octet-stream 当下载许可。
 */
final class LemoDownloader {

    private static final String OSS_HOST = "lemo-mods-hb2.oss-cn-beijing.aliyuncs.com";
    private static final String CDN_HOST = "mods.lemo67.com";
    private static final Set<String> ALLOWED_HOSTS = new HashSet<>(Arrays.asList(OSS_HOST, CDN_HOST));
    private static final Set<String> ALLOWED_EXTENSIONS = new HashSet<>(Arrays.asList(".glb", ".stl"));
    private static final String DOWNLOAD_SUBDIR = "LEMO";
    static final int REQUEST_WRITE_STORAGE = 7101;

    private LemoDownloader() {}

    static boolean isLemoHost(String host) {
        if (host == null) return false;
        return ALLOWED_HOSTS.contains(host.toLowerCase(Locale.ROOT));
    }

    static boolean isModelUrl(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        if (!isLemoHost(uri.getHost())) return false;
        if (uri.getUserInfo() != null) return false;
        String path = uri.getPath();
        if (path == null) return false;
        String lower = path.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("/mod-parts/")) return false;
        if (lower.contains("..") || lower.contains("\\") || lower.contains("//")) return false;
        return hasAllowedExtension(lower);
    }

    /** 旧的 attachment/octet-stream 兜底已移除：下载许可只由模型 URL 白名单决定。 */
    static boolean isDownloadResponse(Uri uri, String contentDisposition, String mimeType) {
        return isModelUrl(uri);
    }

    private static boolean hasAllowedExtension(String lowerPath) {
        for (String extension : ALLOWED_EXTENSIONS) {
            if (lowerPath.endsWith(extension)) return true;
        }
        return false;
    }

    static void start(MainActivity activity, WebView webView, Uri uri, String contentDisposition, String mimeType) {
        if (activity == null || !isModelUrl(uri)) return;
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P
                && ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
            activity.queueDownload(uri, contentDisposition, mimeType);
            ActivityCompat.requestPermissions(
                    activity,
                    new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},
                    REQUEST_WRITE_STORAGE
            );
            return;
        }
        enqueue(activity, webView, uri, contentDisposition, mimeType);
    }

    static void enqueue(MainActivity activity, WebView webView, Uri uri, String contentDisposition, String mimeType) {
        if (activity == null || !isModelUrl(uri)) return;
        try {
            String lowerPath = uri.getPath() == null ? "" : uri.getPath().toLowerCase(Locale.ROOT);
            boolean stl = lowerPath.endsWith(".stl");
            String fileName = buildFileName(uri, stl);
            String mime = stl ? "model/stl" : "model/gltf-binary";

            DownloadManager.Request request = new DownloadManager.Request(uri);
            request.setTitle(fileName);
            request.setDescription("乐模 LEMO 模型下载");
            request.setMimeType(mime);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            request.setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS,
                    DOWNLOAD_SUBDIR + "/" + fileName
            );

            String cookie = CookieManager.getInstance().getCookie(uri.toString());
            if (cookie != null && !cookie.isEmpty()) {
                request.addRequestHeader("Cookie", cookie);
            }
            if (webView != null) {
                String userAgent = webView.getSettings().getUserAgentString();
                if (userAgent != null && !userAgent.isEmpty()) {
                    request.addRequestHeader("User-Agent", userAgent);
                }
            }

            DownloadManager manager = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) {
                Toast.makeText(activity, "系统下载服务不可用", Toast.LENGTH_SHORT).show();
                return;
            }
            manager.enqueue(request);
            Toast.makeText(activity, "开始下载：" + fileName, Toast.LENGTH_SHORT).show();
        } catch (Exception error) {
            Toast.makeText(activity, "下载没有开始，请稍后重试", Toast.LENGTH_SHORT).show();
        }
    }

    /** 文件名只取 URL 最后一段并强制白名单扩展名；content-disposition 不参与命名。 */
    private static String buildFileName(Uri uri, boolean stl) {
        String segment = uri.getLastPathSegment();
        String base = segment == null ? "" : segment;
        int dot = base.lastIndexOf('.');
        if (dot > 0) base = base.substring(0, dot);
        base = base.replaceAll("[\\\\/:*?\"<>|\\s]", "_");
        if (base.isEmpty()) base = "lemo-model";
        if (base.length() > 80) base = base.substring(0, 80);
        return base + (stl ? ".stl" : ".glb");
    }
}
