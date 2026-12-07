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
        /* 只接受 HTTPS 默认端口（getPort()==-1 表示未显式指定）或 443；
           https://mods.lemo67.com:8443/... 这类非标准端口一律拒绝。 */
        int port = uri.getPort();
        if (port != -1 && port != 443) return false;
        String path = uri.getPath();
        if (path == null) return false;
        String lower = path.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("/mod-parts/")) return false;
        if (lower.contains("..") || lower.contains("\\") || lower.contains("//")) return false;
        return hasAllowedExtension(lower);
    }

    /**
     * 重定向安全边界：DownloadManager 会自行跟随 302/307，若不预检，一次跳转就能把
     * 白名单下载变成任意 URL 抓取（内网探测 / 非白名单域名 / 明文 http）。
     * 这里手动逐跳解析（最多 4 跳），每一跳都必须通过 isModelUrl；任何一跳不合格
     * 就放弃下载。返回最终可下载地址（null = 不合格或网络失败）。
     *
     * 说明：真正的下载仍交给系统 DownloadManager（它的重定向不再受我们控制），
     * 因此预检只能降低而不是消除风险；真机验收需覆盖「跳转到非白名单域名」用例。
     */
    static Uri resolveRedirects(Uri uri) {
        Uri current = uri;
        for (int hop = 0; hop < 4; hop += 1) {
            if (!isModelUrl(current)) return null;
            java.net.HttpURLConnection connection = null;
            try {
                connection = (java.net.HttpURLConnection) new java.net.URL(current.toString()).openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(8000);
                connection.setRequestMethod("HEAD");
                String cookie = CookieManager.getInstance().getCookie(current.toString());
                if (cookie != null && !cookie.isEmpty()) connection.setRequestProperty("Cookie", cookie);
                int code = connection.getResponseCode();
                if (code >= 300 && code < 400) {
                    String location = connection.getHeaderField("Location");
                    if (location == null || location.isEmpty()) return null;
                    /* android.net.Uri 没有 resolve()，用 java.net.URI 做相对/绝对地址解析。 */
                    Uri next = Uri.parse(java.net.URI.create(current.toString()).resolve(location).toString());
                    if (!isModelUrl(next)) return null;
                    current = next;
                    continue;
                }
                return (code >= 200 && code < 300) ? current : null;
            } catch (Exception error) {
                return null;
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
        return null;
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
        /* 网络预检放到后台线程：不能在主线程做 HEAD（StrictMode/ANR）。 */
        final WebView target = webView;
        final String disposition = contentDisposition;
        final String mime = mimeType;
        new Thread(() -> {
            Uri resolved = resolveRedirects(uri);
            activity.runOnUiThread(() -> {
                if (resolved == null) {
                    Toast.makeText(activity, "下载地址不可用或跳转到非白名单站点，已取消", Toast.LENGTH_LONG).show();
                    return;
                }
                enqueue(activity, target, resolved, disposition, mime);
            });
        }, "lemo-download-precheck").start();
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
