package com.lemo67.app;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayInputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 受控 WebViewClient。
 *
 * 导航策略集中在这里，避免依赖 Capacitor 的 allowNavigation 默认行为：
 * - 主框架只允许构建目标站点（apex）；www 先规范到 apex，
 *   开发构建额外允许模拟器/本机 http 地址。
 * - 站外 http(s) 链接交给系统浏览器；javascript/file/content/data 不进入 WebView。
 * - 子资源允许 HTTPS（CDN/OSS/Turnstile），拒绝明文 HTTP（开发本机除外）和 file/content。
 * - HTTP 403/404 不再被离线页覆盖；只有主框架网络错误才加载 offline.html。
 * - 下载先过 LemoDownloadPolicy，且只有主框架能进入唯一入队点
 *   {@link LemoDownloader#start}；子框架不能触发下载。
 */
public class LemoWebViewClient extends BridgeWebViewClient {

    private static final String TAG = "LemoWebViewClient";
    private final MainActivity activity;
    private final Bridge bridge;

    public LemoWebViewClient(MainActivity activity, Bridge bridge) {
        super(bridge);
        this.activity = activity;
        this.bridge = bridge;
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        boolean redirect = Build.VERSION.SDK_INT >= 24 && request.isRedirect();
        return handleNavigation(view, request.getUrl(), request.isForMainFrame(), redirect);
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
        return handleNavigation(view, Uri.parse(url), true, false);
    }

    private boolean handleNavigation(WebView view, Uri uri, boolean isMainFrame, boolean isRedirect) {
        if (uri == null) return true;
        String raw = uri.toString();
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);

        if ("file".equals(scheme) || "content".equals(scheme) || "javascript".equals(scheme)
                || "data".equals(scheme) || "blob".equals(scheme)) {
            return true;
        }

        long now = System.currentTimeMillis() / 1000L;
        if (LemoDownloadPolicy.isAllowedDownloadUrl(raw, now)) {
            // 这里只做「导航还是下载」的路由；可下载性与入队统一由
            // LemoDownloadPolicy / LemoDownloader.start 决定。
            if (isMainFrame) {
                LemoDownloader.start(activity, view, uri, null, null);
            } else {
                activity.showSecurityToast("请从作品详情页下载模型");
            }
            return true;
        }

        if (!isMainFrame) {
            // Turnstile 等 iframe：只放行 HTTPS；明文/file/content 一律拒绝。
            return !LemoSecurityPolicy.isAllowedSubresourceScheme(raw, BuildConfig.DEBUG);
        }

        if (LemoSecurityPolicy.opensAccount(view.getUrl(), raw, isRedirect)) {
            activity.openAccountWindow(view);
            return true;
        }
        if (LemoSecurityPolicy.isWwwMainFrame(raw)) {
            String canonical = LemoSecurityPolicy.canonicalMainFrame(raw);
            if (!canonical.equals(raw)) {
                view.loadUrl(canonical);
                return true;
            }
        }
        if (LemoSecurityPolicy.isLocalAssetUrl(raw)) return false;
        if (LemoSecurityPolicy.isAllowedMainFrame(raw)) return false;
        if (BuildConfig.DEBUG && LemoSecurityPolicy.isAllowedDevelopmentFrame(raw)) return false;

        // 已配置的私有签名链接不能在校验失败后转交第三方应用。
        if (LemoDownloadPolicy.isPrivateModel(raw)) {
            activity.showSecurityToast("下载链接不可用，请重新获取");
            return true;
        }
        if (LemoSecurityPolicy.isSafeExternalUrl(raw) || LemoSecurityPolicy.isSafeMailOrTel(raw)) {
            openExternally(raw);
            return true;
        }
        if (isRedirect) {
            Log.w(TAG, "Blocked redirect to disallowed origin: " + uri.getHost());
        }
        return true;
    }

    private void openExternally(String raw) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(raw));
            activity.startActivity(intent);
        } catch (Exception ignored) {
            activity.showSecurityToast("没有可打开该链接的应用");
        }
    }

    @Override
    @SuppressLint("WebViewApiAvailability")
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        WebResourceResponse local = super.shouldInterceptRequest(view, request);
        if (local != null) return local;

        Uri uri = request.getUrl();
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if ("https".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme) || "about".equals(scheme)) {
            return null;
        }
        if (BuildConfig.DEBUG && "http".equals(scheme)
                && LemoSecurityPolicy.isLocalHost(uri.getHost())) {
            return null;
        }
        // 非 HTTPS 子资源（含 release 下的 http、file/content）一律拒绝；
        // 不按主机名封 HTTPS，保证 CDN、OSS、Turnstile 的新域名不被误杀。
        Log.w(TAG, "Blocked insecure subresource: " + uri.getScheme() + "://" + uri.getHost());
        return blockedResponse();
    }

    private WebResourceResponse blockedResponse() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(
                "text/plain",
                "utf-8",
                403,
                "Forbidden",
                headers,
                new ByteArrayInputStream("blocked by LEMO policy".getBytes())
        );
    }

    @Override
    public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
        activity.closeAccountWindow();
        super.onPageStarted(view, url, favicon);
        if (url == null) return;
        // 服务端 30x 可能绕过 shouldOverrideUrlLoading：主框架只允许唯一桥 origin。
        String canonical = LemoSecurityPolicy.canonicalMainFrame(url);
        if (!canonical.equals(url)) {
            view.loadUrl(canonical);
            return;
        }
        if (LemoSecurityPolicy.isAllowedMainFrame(url)
                || LemoSecurityPolicy.isLocalAssetUrl(url)
                || LemoSecurityPolicy.isAboutBlank(url)
                || (BuildConfig.DEBUG && LemoSecurityPolicy.isAllowedDevelopmentFrame(url))) {
            return;
        }
        view.stopLoading();
        if (LemoSecurityPolicy.isSafeExternalUrl(url) || LemoSecurityPolicy.isSafeMailOrTel(url)) {
            openExternally(url);
        }
    }

    @Override
    public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        activity.onWebPageFinished();
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        // 只处理主框架网络错误；子资源失败交给页面自己兜底。
        // 不调用 super：BridgeWebViewClient 会在任意主文档错误时加载 errorPath，
        // 这里由离线页策略统一控制。
        if (!request.isForMainFrame()) return;
        String errorUrl = bridge.getErrorUrl();
        String current = view.getUrl();
        if (errorUrl != null && !LemoSecurityPolicy.isLocalAssetUrl(request.getUrl().toString())
                && !errorUrl.equals(current)) {
            String path = LemoSecurityPolicy.retryPath(request.getMethod(), request.getUrl().toString());
            view.loadUrl(errorUrl + "#" + path);
        }
        activity.onWebPageFinished();
    }

    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
        // 403/404/500 是站点/服务端的正常 HTTP 语义，不能让离线页覆盖。
        // 尤其不能调用 super：BridgeWebViewClient.onReceivedHttpError 会加载 errorPath。
        if (request.isForMainFrame()) {
            Log.w(TAG, "HTTP " + errorResponse.getStatusCode() + " for " + request.getUrl());
        }
    }

    @Override
    public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
        // 证书错误绝不 bypass；WebView 展示安全错误页，用户可返回重试。
        handler.cancel();
        activity.showSecurityToast("安全证书校验失败，已停止加载");
    }

    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        activity.onRendererGone(detail);
        return true;
    }
}
