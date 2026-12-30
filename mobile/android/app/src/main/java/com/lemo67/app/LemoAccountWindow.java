package com.lemo67.app;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;

/**
 * 临时显示原站登录与授权页。没有 Capacitor 或 JS 接口，不接触表单、账号、短码和 Cookie 值。
 * 两个 WebView 共享同域 HttpOnly Cookie，但 sessionStorage 各自独立。只交还 /sso
 * 写入的本次证明，由原网页 loadPair 立即消费并复核两个会话。
 */
final class LemoAccountWindow extends WebViewClient {
    private final MainActivity activity;
    private final WebView owner;
    private final String ownerUrl;
    private final WebView page;
    private boolean closed;
    private boolean returning;

    LemoAccountWindow(MainActivity activity, WebView owner) {
        this.activity = activity;
        this.owner = owner;
        this.ownerUrl = owner.getUrl();
        this.page = new WebView(activity);
    }

    @SuppressLint("SetJavaScriptEnabled")
    void open() {
        MainActivity.hardenWebView(page.getSettings());
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setDomStorageEnabled(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(page, true);
        page.setWebViewClient(this);
        page.setDownloadListener((url, agent, disposition, mime, size) -> {});
        ViewGroup root = activity.findViewById(android.R.id.content);
        root.addView(page, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        page.requestFocus();
        page.loadUrl(LemoSecurityPolicy.ACCOUNT_ENTRY);
    }

    void close() {
        closed = true;
        if (page.getParent() instanceof ViewGroup parent) parent.removeView(page);
        page.destroy();
    }

    private void fail() {
        if (closed) return;
        activity.showSecurityToast("登录未完成，请重新进入");
        activity.closeAccountWindow();
    }

    // WebView 不会为 POST 调用 shouldOverrideUrlLoading，主文档另按方法和目标核对。
    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (request.isForMainFrame() && !LemoSecurityPolicy.allowsAccountDocument(
                request.getMethod(), request.getUrl().toString())) {
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null,
                    new ByteArrayInputStream(new byte[0]));
        }
        return null;
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        if (!request.isForMainFrame()) return !"https".equals(request.getUrl().getScheme());
        return navigate(request.getUrl().toString());
    }

    @Override @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
        return navigate(url);
    }

    private boolean navigate(String url) {
        if ((LemoSecurityPolicy.APP_ORIGIN + "/").equals(url)) {
            // 拦住交接页的 location.replace("/")，避免在此窗口而非原页面领取。
            page.post(this::handoff);
            return true;
        }
        return !LemoSecurityPolicy.isAccountPage(url);
    }

    @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
        if (!LemoSecurityPolicy.isAccountPage(url) && !LemoSecurityPolicy.HANDOFF.equals(url)) {
            view.stopLoading();
            view.post(this::fail);
        }
    }

    @Override public void onPageFinished(WebView view, String url) {
        if (LemoSecurityPolicy.HANDOFF.equals(url)) view.post(this::handoff);
    }

    private void handoff() {
        if (closed || returning || !LemoSecurityPolicy.HANDOFF.equals(page.getUrl())) return;
        returning = true;
        page.evaluateJavascript("location.href==='" + LemoSecurityPolicy.HANDOFF
                + "' && sessionStorage.getItem('lemo.shared.entry.v1')", value -> {
            if (closed) return;
            if (!LemoSecurityPolicy.validEntry(page.getUrl(), value)
                    || !LemoSecurityPolicy.isBridgeOrigin(ownerUrl) || !ownerUrl.equals(owner.getUrl())) {
                fail();
                return;
            }
            // value 已限定为带引号的 64 位小写十六进制。执行时再次核对顶层来源。
            owner.evaluateJavascript("(()=>{if(location.origin!=='" + LemoSecurityPolicy.APP_ORIGIN
                    + "')return false;sessionStorage.setItem('lemo.shared.entry.v1'," + value
                    + ");location.replace('/');return true})()", result -> {
                if (closed) return;
                if ("true".equals(result)) activity.closeAccountWindow();
                else fail();
            });
        });
    }

    @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        if (request.isForMainFrame()) view.post(this::fail);
    }

    @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
        if (request.isForMainFrame()) view.post(this::fail);
    }

    @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        fail();
        return true;
    }
}
