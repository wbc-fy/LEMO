package com.lemo67.app;

import android.Manifest;
import android.app.DownloadManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import java.util.Locale;

/**
 * 模型下载桥：把站点里的「window.location.href = 限时下载地址」落到系统 DownloadManager。
 *
 * 站点原有下载逻辑不能改（线上还要给浏览器用），Android WebView 又没有下载管理器，
 * 所以由壳层在导航前拦截 .glb / .stl 链接。只允许 LEMO 自有域名和已配置的 OSS 桶，
 * 防止任意页面把 App 当下载器。
 */
final class LemoDownloader {

    private static final String OSS_HOST = "lemo-mods-hb2.oss-cn-beijing.aliyuncs.com";
    private static final String DOWNLOAD_SUBDIR = "LEMO";
    static final int REQUEST_WRITE_STORAGE = 7101;

    private LemoDownloader() {}

    static boolean isLemoHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        return h.equals("lemo67.com") || h.endsWith(".lemo67.com") || h.equals(OSS_HOST);
    }

    static boolean isModelUrl(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        if (!isLemoHost(uri.getHost())) return false;
        String path = uri.getPath();
        if (path == null) return false;
        String lower = path.toLowerCase(Locale.ROOT);
        return lower.endsWith(".glb") || lower.endsWith(".stl");
    }

    static boolean isDownloadResponse(Uri uri, String contentDisposition, String mimeType) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        if (!isLemoHost(uri.getHost())) return false;
        if (isModelUrl(uri)) return true;
        String disposition = contentDisposition == null ? "" : contentDisposition.toLowerCase(Locale.ROOT);
        String mime = mimeType == null ? "" : mimeType.toLowerCase(Locale.ROOT);
        return disposition.contains("attachment") || mime.contains("octet-stream");
    }

    static void start(MainActivity activity, WebView webView, Uri uri, String contentDisposition, String mimeType) {
        if (activity == null || uri == null) return;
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
        try {
            String fileName = URLUtil.guessFileName(uri.toString(), contentDisposition, mimeType);
            fileName = fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
            if (fileName.trim().isEmpty()) {
                fileName = "lemo-download";
            }
            String guessedMime = mimeType;
            if (guessedMime == null || guessedMime.trim().isEmpty()) {
                String extension = MimeTypeMap.getFileExtensionFromUrl(uri.toString());
                guessedMime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
            }

            DownloadManager.Request request = new DownloadManager.Request(uri);
            request.setTitle(fileName);
            request.setDescription("乐模 LEMO 模型下载");
            request.setMimeType(guessedMime);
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
}
