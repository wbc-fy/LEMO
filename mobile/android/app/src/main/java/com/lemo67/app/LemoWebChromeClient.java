package com.lemo67.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Message;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

/**
 * 保留 Capacitor 自带的文件选择器（图片/GLB 上传依赖它），
 * 同时补上 target="_blank" 外链处理：交给系统浏览器打开，不把外部站点装进 App 的桥环境。
 */
public class LemoWebChromeClient extends BridgeWebChromeClient {

    public LemoWebChromeClient(Bridge bridge) {
        super(bridge);
    }

    @Override
    public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
        /* 只允许用户手势触发的外部窗口；脚本自动弹窗一律丢弃（不创建临时 WebView）。 */
        if (!isUserGesture || resultMsg == null) return true;

        WebView.HitTestResult result = view.getHitTestResult();
        String url = result == null ? null : result.getExtra();
        if (isSafeExternalUrl(url)) {
            openExternally(view, url);
            return true;
        }

        // 部分页面在 target=_blank 时拿不到 HitTestResult；用临时 WebView 接住首次导航。
        if (!(resultMsg.obj instanceof WebView.WebViewTransport)) return true;
        WebView temp = new WebView(view.getContext());
        final Runnable destroyTemp = temp::destroy;
        temp.postDelayed(destroyTemp, 5_000L);
        temp.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView ignored, android.webkit.WebResourceRequest request) {
                handleTempNavigation(temp, destroyTemp, view, request.getUrl());
                return true;
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView ignored, String url) {
                handleTempNavigation(temp, destroyTemp, view, Uri.parse(url));
                return true;
            }
        });
        WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
        transport.setWebView(temp);
        resultMsg.sendToTarget();
        return true;
    }

    private void handleTempNavigation(WebView temp, Runnable destroyTemp, WebView source, Uri uri) {
        temp.removeCallbacks(destroyTemp);
        String url = uri == null ? null : uri.toString();
        if (isSafeExternalUrl(url)) openExternally(source, url);
        temp.destroy();
    }

    /** 外部窗口只允许 https、无 userInfo、默认/443 端口；http/data/file/content 一律拒绝。 */
    private boolean isSafeExternalUrl(String url) {
        if (url == null || url.isEmpty()) return false;
        Uri uri = Uri.parse(url);
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        if (uri.getHost() == null || uri.getHost().isEmpty()) return false;
        if (uri.getUserInfo() != null) return false;
        int port = uri.getPort();
        return port == -1 || port == 443;
    }

    private void openExternally(WebView source, String url) {
        if (!isSafeExternalUrl(url)) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            source.getContext().startActivity(intent);
        } catch (Exception ignored) {
            // 无浏览器/无匹配 Activity 时保持页面不跳转，不崩溃。
        }
    }
}
