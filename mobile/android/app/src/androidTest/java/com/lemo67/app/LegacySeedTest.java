package com.lemo67.app;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

import android.app.Instrumentation;
import android.content.Context;
import android.graphics.Bitmap;
import android.os.Build;
import android.util.Base64;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Random;
import java.util.Scanner;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** 在尚未包含 Kotlin 的基线 APK 上运行。必须显式选择全新模拟器，禁止覆盖现有记录。 */
public final class LegacySeedTest {
    // 可解码且大于一个分块。使用固定种子，保证每张图都不同且可复核。
    static byte[] sample(int index) {
        int[] pixels = new int[256 * 192];
        Random random = new Random(index);
        for (int i = 0; i < pixels.length; i++) pixels[i] = random.nextInt() | 0xff000000;
        Bitmap image = Bitmap.createBitmap(pixels, 256, 192, Bitmap.Config.ARGB_8888);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        assertTrue(image.compress(Bitmap.CompressFormat.PNG, 100, bytes));
        image.recycle();
        assertTrue(bytes.size() > 131072);
        return bytes.toByteArray();
    }

    @Test public void seedBeforeUpgrade() throws Exception {
        assumeTrue("seed".equals(InstrumentationRegistry.getArguments().getString("phase1")));
        Instrumentation runner = InstrumentationRegistry.getInstrumentation();
        Context context = runner.getTargetContext();
        assertEquals("com.lemo67.app.debug", context.getPackageName());
        assertTrue(Build.PRODUCT.startsWith("sdk_"));
        assertFalse(context.getDatabasePath("cabinet-outbox.db").exists());
        String script;
        try (InputStream input = runner.getContext().getAssets().open("seed-cabinet.js");
             Scanner scanner = new Scanner(input, "UTF-8").useDelimiter("\\A")) {
            script = scanner.next();
        }
        CountDownLatch ready = new CountDownLatch(1);
        WebView[] views = new WebView[1];
        runner.runOnMainSync(() -> {
            WebView page = new WebView(context);
            views[0] = page;
            page.getSettings().setBlockNetworkLoads(true);
            page.getSettings().setDomStorageEnabled(true);
            page.getSettings().setJavaScriptEnabled(true);
            page.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView view, String url) { ready.countDown(); }
            });
            page.loadDataWithBaseURL("https://lemo67.com/", "<!doctype html>", "text/html", "UTF-8", null);
        });
        try {
            assertTrue(ready.await(20, TimeUnit.SECONDS));
            runner.runOnMainSync(() -> views[0].evaluateJavascript("window.samples = []", null));
            for (int n = 0; n < 9; n++) {
                String value = Base64.encodeToString(sample(n), Base64.NO_WRAP);
                runner.runOnMainSync(() -> views[0].evaluateJavascript("samples.push('" + value + "')", null));
            }
            runner.runOnMainSync(() -> views[0].evaluateJavascript(script, null));
            AtomicInteger result = new AtomicInteger();
            for (int i = 0; i < 100 && result.get() == 0; i++) {
                Thread.sleep(100);
                runner.runOnMainSync(() -> views[0].evaluateJavascript("window.seedResult || 0",
                    value -> result.set(Integer.parseInt(value))));
            }
            assertEquals(1, result.get());
        } finally {
            runner.runOnMainSync(() -> views[0].destroy());
        }

        String owner = "aaaaaaaaaaaaaaa", key = owner + "_om_test1";
        JSONArray types = new JSONArray();
        for (int i = 0; i < 9; i++) {
            types.put("image/png");
            byte[] bytes = sample(i);
            try (FileOutputStream out = new FileOutputStream(CabinetQueue.photo(context, key, i))) {
                out.write(bytes);
            }
        }
        JSONObject row = new JSONObject().put("ownerId", owner).put("legacyId", "om_test1").put("modelName", "试装");
        JSONObject job = new JSONObject().put("row", row).put("types", types).put("coverIndex", 3);
        try (CabinetQueue.Store store = new CabinetQueue.Store(context)) {
            store.getWritableDatabase().execSQL("INSERT INTO jobs(id,owner,payload) VALUES (?,?,?)",
                new Object[]{key, owner, job.toString()});
            store.getWritableDatabase().execSQL("INSERT INTO jobs(id,owner,payload) VALUES (?,?,?)",
                new Object[]{"bbbbbbbbbbbbbbb_om_test1", "bbbbbbbbbbbbbbb", "{}"});
        }
    }
}
