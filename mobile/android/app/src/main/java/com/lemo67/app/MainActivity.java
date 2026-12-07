package com.lemo67.app;

import android.Manifest;
import android.app.AlertDialog;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * LEMO Android 容器入口。
 *
 * 只做壳层能力，不复制前端：
 * - 系统栏/刘海/键盘 inset 交给原生 padding，避免线上固定头尾被状态栏压住；
 * - 返回键优先 WebView 历史；
 * - 启动页盖住远程首屏白屏；
 * - 模型下载走系统 DownloadManager；
 * - WebView 调试只在 debug 构建开启。
 */
public class MainActivity extends BridgeActivity {

    private static final String APP_URL = "https://lemo67.com/";
    private static final long EXIT_CONFIRM_WINDOW_MS = 2000L;

    private View splashOverlay;
    private Runnable hideSplashRunnable;
    private boolean splashHidden;
    private boolean rendererDialogShown;
    private long lastBackAt;
    private Uri pendingDownloadUri;
    private String pendingDownloadDisposition;
    private String pendingDownloadMime;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureSystemBars();
        applyWindowInsets();
        configureWebView();
        addSplashOverlay();
        registerBackHandler();
    }

    private void configureSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.parseColor("#FAFAFA")));

        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setAppearanceLightStatusBars(true);
        controller.setAppearanceLightNavigationBars(true);
    }

    private void applyWindowInsets() {
        View root = findViewById(android.R.id.content);
        if (root == null) return;
        root.setBackgroundColor(Color.parseColor("#FAFAFA"));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            Insets cutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            int left = Math.max(bars.left, cutout.left);
            int top = Math.max(bars.top, cutout.top);
            int right = Math.max(bars.right, cutout.right);
            int bottom = Math.max(Math.max(bars.bottom, cutout.bottom), ime.bottom);
            view.setPadding(left, top, right, bottom);
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(root);
    }

    private void configureWebView() {
        WebView webView = bridge == null ? null : bridge.getWebView();
        if (webView == null) return;

        webView.setBackgroundColor(Color.parseColor("#FAFAFA"));
        WebSettings settings = webView.getSettings();
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        // 站点使用 PocketBase localStorage 会话；Turnstile 在 iframe 中需要第三方 cookie。
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        bridge.setWebViewClient(new LemoWebViewClient(this, bridge));
        webView.setWebChromeClient(new LemoWebChromeClient(bridge));
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            Uri uri = Uri.parse(url);
            if (LemoDownloader.isDownloadResponse(uri, contentDisposition, mimeType)) {
                LemoDownloader.start(this, webView, uri, contentDisposition, mimeType);
            }
        });
    }

    private void addSplashOverlay() {
        ViewGroup root = findViewById(android.R.id.content);
        if (root == null) return;
        splashOverlay = getLayoutInflater().inflate(R.layout.view_splash, root, false);
        splashOverlay.setClickable(true);
        root.addView(splashOverlay, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        hideSplashRunnable = this::hideSplash;
        splashOverlay.postDelayed(hideSplashRunnable, 12000L);
    }

    private void hideSplash() {
        if (splashHidden || splashOverlay == null) return;
        splashHidden = true;
        View overlay = splashOverlay;
        splashOverlay = null;
        if (hideSplashRunnable != null) {
            overlay.removeCallbacks(hideSplashRunnable);
            hideSplashRunnable = null;
        }
        ViewGroup parent = (ViewGroup) overlay.getParent();
        overlay.animate()
                .alpha(0f)
                .setDuration(180L)
                .withEndAction(() -> {
                    if (parent != null) parent.removeView(overlay);
                })
                .start();
    }

    public void onWebPageFinished() {
        hideSplash();
    }

    public void onRendererGone() {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || rendererDialogShown) return;
            rendererDialogShown = true;
            new AlertDialog.Builder(this)
                    .setTitle("页面渲染中断")
                    .setMessage("3D 工作台占用的显存较多，页面渲染进程刚刚被系统回收。重新加载后可以继续。")
                    .setPositiveButton("重新加载", (dialog, which) -> recreate())
                    .setNegativeButton("退出", (dialog, which) -> finish())
                    .setCancelable(false)
                    .show();
        });
    }

    private void registerBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = bridge == null ? null : bridge.getWebView();
                if (webView == null) {
                    finish();
                    return;
                }
                String current = webView.getUrl();
                if (isOfflineUrl(current)) {
                    finish();
                    return;
                }
                if (webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                long now = System.currentTimeMillis();
                if (now - lastBackAt <= EXIT_CONFIRM_WINDOW_MS) {
                    finish();
                } else {
                    lastBackAt = now;
                    Toast.makeText(MainActivity.this, "再按一次返回键退出乐模", Toast.LENGTH_SHORT).show();
                }
            }
        });
    }

    private boolean isOfflineUrl(String url) {
        return url != null && url.contains("/offline.html");
    }

    void queueDownload(Uri uri, String contentDisposition, String mimeType) {
        pendingDownloadUri = uri;
        pendingDownloadDisposition = contentDisposition;
        pendingDownloadMime = mimeType;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != LemoDownloader.REQUEST_WRITE_STORAGE) return;
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (granted && pendingDownloadUri != null) {
            LemoDownloader.enqueue(
                    this,
                    bridge == null ? null : bridge.getWebView(),
                    pendingDownloadUri,
                    pendingDownloadDisposition,
                    pendingDownloadMime
            );
        } else if (!granted) {
            Toast.makeText(this, "需要存储权限才能保存模型文件", Toast.LENGTH_LONG).show();
        }
        pendingDownloadUri = null;
        pendingDownloadDisposition = null;
        pendingDownloadMime = null;
    }
}
