package com.lemo67.app;

import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/**
 * 受控 WebViewClient：
 * - 模型下载链接交给 DownloadManager（WebView 默认不能落盘）；
 * - 主文档网络失败时加载本地 offline.html；
 * - 阻止 file:// / content:// 页面进入 WebView。
 * 其余导航策略继续复用 Capacitor 的 allowNavigation 白名单。
 */
public class LemoWebViewClient extends BridgeWebViewClient {

    private final MainActivity activity;
    private final Bridge bridge;

    public LemoWebViewClient(MainActivity activity, Bridge bridge) {
        super(bridge);
        this.activity = activity;
        this.bridge = bridge;
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (LemoDownloader.isModelUrl(uri)) {
            LemoDownloader.start(activity, view, uri, null, null);
            return true;
        }
        if (isBlockedScheme(uri)) {
            return true;
        }
        return super.shouldOverrideUrlLoading(view, request);
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
        Uri uri = Uri.parse(url);
        if (LemoDownloader.isModelUrl(uri)) {
            LemoDownloader.start(activity, view, uri, null, null);
            return true;
        }
        if (isBlockedScheme(uri)) {
            return true;
        }
        return super.shouldOverrideUrlLoading(view, url);
    }

    @Override
    public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        activity.onWebPageFinished();
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        // 不调用 super：避免 Capacitor 在任意主文档 HTTP 错误时也替换离线页。
        // 只在主框架确实发生网络错误时展示本地离线页。
        if (!request.isForMainFrame()) return;

        String errorUrl = bridge.getErrorUrl();
        String current = view.getUrl();
        if (errorUrl != null && !errorUrl.equals(current)) {
            view.loadUrl(errorUrl);
        }
        activity.onWebPageFinished();
    }

    @Override
    public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
        /* 渲染进程已死亡：先把死 WebView 从视图树摘掉并 destroy，避免持有已失效的
           渲染进程/GL 资源；随后由 Activity 弹窗重建。 */
        try {
            android.view.ViewParent parent = view.getParent();
            if (parent instanceof android.view.ViewGroup) {
                ((android.view.ViewGroup) parent).removeView(view);
            }
            view.destroy();
        } catch (Exception ignored) {
            // 清理失败不能阻止用户看到重建入口。
        }
        activity.onRendererGone();
        return true;
    }

    private boolean isBlockedScheme(Uri uri) {
        if (uri == null) return true;
        String scheme = uri.getScheme();
        if (scheme == null) return true;
        String lower = scheme.toLowerCase(java.util.Locale.ROOT);
        return lower.equals("file") || lower.equals("content");
    }
}
