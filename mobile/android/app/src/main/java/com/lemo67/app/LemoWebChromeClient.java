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
        WebView.HitTestResult result = view.getHitTestResult();
        String url = result == null ? null : result.getExtra();
        if (url != null && (url.startsWith("https://") || url.startsWith("http://"))) {
            openExternally(view, url);
            return true;
        }

        // 部分页面在 target=_blank 时拿不到 HitTestResult；用临时 WebView 接住首次导航。
        WebView temp = new WebView(view.getContext());
        temp.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView ignored, android.webkit.WebResourceRequest request) {
                openExternally(view, request.getUrl().toString());
                temp.destroy();
                return true;
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView ignored, String url) {
                openExternally(view, url);
                temp.destroy();
                return true;
            }
        });
        WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
        transport.setWebView(temp);
        resultMsg.sendToTarget();
        return true;
    }

    private void openExternally(WebView source, String url) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            source.getContext().startActivity(intent);
        } catch (Exception ignored) {
            // 无浏览器/无匹配 Activity 时保持页面不跳转，不崩溃。
        }
    }
}
