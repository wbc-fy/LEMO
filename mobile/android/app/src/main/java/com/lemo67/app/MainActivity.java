package com.lemo67.app;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

/**
 * LEMO Android 容器入口。
 *
 * 只做壳层能力，不复制前端：
 * - 系统栏/刘海/键盘 inset 交给原生 padding；
 * - 返回键优先 WebView 历史；
 * - 启动页盖住远程首屏白屏；
 * - 模型下载先经过 LemoDownloadPolicy 预检，再交给系统 DownloadManager；
 * - 渲染进程崩溃/被系统回收时销毁失效 WebView，带恢复次数上限地重建 Activity。
 */
public class MainActivity extends BridgeActivity {

    private static final long EXIT_CONFIRM_WINDOW_MS = 2000L;
    private static final long RECOVERY_WINDOW_MS = 10 * 60_000L;
    private static final String RECOVERY_PREFS = "lemo_shell_recovery";
    private static final String KEY_LAST_RECOVERY = "last_recovery_at";
    private static final String KEY_RECOVERY_COUNT = "recovery_count";

    private View splashOverlay;
    private Runnable hideSplashRunnable;
    private boolean splashHidden;
    private boolean recoveryDialogShowing;
    private boolean versionCheckStarted;
    private boolean lastBackAtSet;
    private long lastBackAt;
    private Uri pendingDownloadUri;
    private String pendingDownloadDisposition;
    private String pendingDownloadMime;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(LemoPush.class);
        registerPlugin(CabinetQueue.class);
        super.onCreate(savedInstanceState);
        configureSystemBars();
        applyWindowInsets();
        configureWebView();
        if (BuildConfig.DEBUG && getIntent().hasExtra("nativeSection")) {
            openNativeSection();
        }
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
        // Android 边缘拉伸会带动网页内 fixed 导航一起移动。
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = webView.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " LemoAndroid/"
                + BuildConfig.VERSION_CODE + "/" + BuildConfig.VERSION_NAME);
        // target=_blank 仍需多窗口回调，但只能由 LemoWebChromeClient 的用户手势路径打开。
        settings.setSupportMultipleWindows(true);
        hardenWebView(settings);

        // 站点使用 PocketBase localStorage 会话；Turnstile 在 iframe 中需要第三方 cookie。
        // 不把外部页面装进 WebView，桥仍只注入 app origin。
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        bridge.setWebViewClient(new LemoWebViewClient(this, bridge));
        webView.setWebChromeClient(new LemoWebChromeClient(bridge));
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            // 不再在这里重复判策略：唯一决策点在 LemoDownloadPolicy，
            // 唯一入队入口是 LemoDownloader.start（与导航拦截共用）。
            LemoDownloader.start(this, webView, Uri.parse(url), contentDisposition, mimeType);
        });
    }

    static void hardenWebView(WebSettings settings) {
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSaveFormData(false);
        settings.setSavePassword(false);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
    }

    private LemoAccountWindow accountWindow;

    void openAccountWindow(WebView owner) {
        if (accountWindow == null && !isFinishing() && !isDestroyed()) {
            accountWindow = new LemoAccountWindow(this, owner);
            accountWindow.open();
        }
    }

    boolean closeAccountWindow() {
        if (accountWindow == null) return false;
        LemoAccountWindow window = accountWindow;
        accountWindow = null;
        window.close();
        return true;
    }

    @Override public void onDestroy() {
        closeAccountWindow();
        super.onDestroy();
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
        splashOverlay.postDelayed(hideSplashRunnable = this::hideSplash, 12000L);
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

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openInbox();
    }

    // 原生试验页只传固定栏目，不接受外部 URL，沿用当前包的站点及网页登录状态。
    private void openNativeSection() {
        if (bridge == null || bridge.getWebView() == null) return;
        String section = getIntent().getStringExtra("nativeSection");
        if (!("kits".equals(section) || "mod-parts".equals(section) || "publish".equals(section)
                || "cabinet".equals(section) || "me".equals(section)
                || "help".equals(section) || "search".equals(section) || "login".equals(section))) return;
        WebView view = bridge.getWebView();
        view.stopLoading();
        view.loadUrl(Uri.parse(bridge.getServerUrl()).buildUpon().path("/" + section)
                .clearQuery().fragment(null).build().toString());
    }

    private void openInbox() {
        if (BuildConfig.DEBUG || !LemoMessages.OPEN.equals(getIntent().getAction()) || bridge == null) return;
        WebView view = bridge.getWebView();
        if (view == null || !LemoSecurityPolicy.isBridgeOrigin(view.getUrl())) return;
        getIntent().setAction(null);
        view.loadUrl("https://" + LemoSecurityPolicy.APP_HOST + "/messages");
    }

    public void onWebPageFinished() {
        openInbox();
        hideSplash();
        checkVersionOnce();
    }

    /**
     * Alpha 版本检测：只读站点静态 app-version.json，后台线程执行；
     * 网络失败静默忽略，不阻塞首屏、不弹错误。
     */
    private void checkVersionOnce() {
        // 独立调试包使用本地构建号，不能和正式版清单比较。
        if (BuildConfig.DEBUG || versionCheckStarted || isFinishing() || isDestroyed()) return;
        versionCheckStarted = true;
        Thread worker = new Thread(() -> {
            LemoVersionCheck.Manifest manifest = LemoVersionCheck.fetch();
            if (!LemoVersionCheck.isUpdateAvailable(BuildConfig.VERSION_CODE, manifest)) return;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                String updateUrl = LemoVersionCheck.safeUrl(manifest.updateUrl);
                String feedbackUrl = LemoVersionCheck.safeUrl(manifest.feedbackUrl);
                AlertDialog.Builder builder = new AlertDialog.Builder(MainActivity.this)
                        .setTitle("发现新版本")
                        .setMessage("当前版本 " + BuildConfig.VERSION_NAME
                                + "，可用更新的构建号为 " + manifest.latestVersionCode
                                + "。")
                        .setNegativeButton("稍后", null);
                if (!updateUrl.isEmpty() && !updateUrl.equals(feedbackUrl)) {
                    builder.setPositiveButton("查看更新", (dialog, which) -> openExternalUrl(updateUrl));
                }
                if (!feedbackUrl.isEmpty()) {
                    builder.setNeutralButton("问题反馈", (dialog, which) -> openExternalUrl(feedbackUrl));
                }
                builder.show();
            });
        }, "lemo-version-check");
        worker.setDaemon(true);
        worker.start();
    }

    private void openExternalUrl(String url) {
        if (!LemoSecurityPolicy.isSafeExternalUrl(url)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) {
            showSecurityToast("没有可打开该链接的应用");
        }
    }

    void showSecurityToast(String message) {
        if (isFinishing() || isDestroyed()) return;
        runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_SHORT).show());
    }

    /** 渲染进程崩溃/被系统回收：先销毁失效 WebView，再按次数上限重建 Activity。 */
    public void onRendererGone(RenderProcessGoneDetail detail) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || recoveryDialogShowing) return;
            boolean crashed = Build.VERSION.SDK_INT >= 26 && detail != null && detail.didCrash();
            SharedPreferences prefs = getSharedPreferences(RECOVERY_PREFS, MODE_PRIVATE);
            long now = System.currentTimeMillis();
            long last = prefs.getLong(KEY_LAST_RECOVERY, 0L);
            int count = now - last <= RECOVERY_WINDOW_MS
                    ? prefs.getInt(KEY_RECOVERY_COUNT, 0) + 1
                    : 1;
            prefs.edit()
                    .putLong(KEY_LAST_RECOVERY, now)
                    .putInt(KEY_RECOVERY_COUNT, count)
                    .apply();

            destroyBrokenWebView();

            if (!crashed && count <= 2) {
                // 系统内存回收不是页面 bug：静默重建，保留 localStorage 会话。
                recreate();
                return;
            }
            showRecoveryDialog(count);
        });
    }

    private void destroyBrokenWebView() {
        closeAccountWindow();
        Bridge currentBridge = bridge;
        if (currentBridge == null) return;
        WebView webView = currentBridge.getWebView();
        if (webView != null) {
            try {
                webView.stopLoading();
                ViewParent parent = webView.getParent();
                if (parent instanceof ViewGroup) {
                    ((ViewGroup) parent).removeView(webView);
                }
                webView.removeAllViews();
                webView.destroy();
            } catch (Exception ignored) {
                // WebView 已进入不可用状态时，后续 recreate 仍会创建新实例。
            }
        }
        // 先通知插件销毁，再断开引用，避免 BridgeActivity.onDetachedFromWindow 二次 destroy。
        try {
            currentBridge.onDestroy();
        } catch (Exception ignored) {
            // 插件清理失败不应阻塞 Activity 重建。
        }
        bridge = null;
    }

    private void showRecoveryDialog(int count) {
        if (isFinishing() || isDestroyed() || recoveryDialogShowing) return;
        recoveryDialogShowing = true;
        AlertDialog.Builder builder = new AlertDialog.Builder(this)
                .setTitle("页面渲染中断")
                .setMessage(count > 2
                        ? "页面渲染多次中断，可能是当前设备显存或 WebView 版本不兼容。建议退出后更新 Android System WebView 再试。"
                        : "页面渲染进程刚刚崩溃。重新加载后可以继续；本地登录状态会保留。")
                .setCancelable(false)
                .setNegativeButton("退出", (dialog, which) -> {
                    recoveryDialogShowing = false;
                    finish();
                });
        if (count <= 2) {
            builder.setPositiveButton("重新加载", (dialog, which) -> {
                recoveryDialogShowing = false;
                recreate();
            });
        }
        builder.show();
    }

    private void registerBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (closeAccountWindow()) return;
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
                if (BuildConfig.DEBUG && getIntent().hasExtra("nativeSection")) {
                    finish();
                    return;
                }
                long now = System.currentTimeMillis();
                if (lastBackAtSet && now - lastBackAt <= EXIT_CONFIRM_WINDOW_MS) {
                    finish();
                } else {
                    lastBackAt = now;
                    lastBackAtSet = true;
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
            LemoDownloader.resumeAfterPermission(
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
