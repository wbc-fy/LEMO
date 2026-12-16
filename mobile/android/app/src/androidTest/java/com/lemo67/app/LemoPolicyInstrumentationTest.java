package com.lemo67.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * 设备上的原生策略冒烟。
 *
 * 为什么不在 CI 里启动 MainActivity：标准 GitHub Linux runner 没有 KVM，
 * 只能用 TCG 软件模拟；TCG 下 WebView/Chromium renderer 会在 Activity 启动
 * 阶段崩溃（本机硬件加速模拟器上同一用例通过）。因此 CI 的 Instrumentation
 * job 只验证壳层纯 Java 策略在真实 Android 运行时可用；Activity/WebView
 * 冒烟留给真机与硬件加速模拟器（见测试报告真机清单）。
 */
@RunWith(AndroidJUnit4.class)
public class LemoPolicyInstrumentationTest {

    @Test
    public void securityPolicyRunsOnDevice() {
        assertTrue(LemoSecurityPolicy.isAllowedMainFrame("https://lemo67.com/build/lm01"));
        String legacy = "https://www.lemo67.com/login";
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame(legacy));
        assertFalse(LemoSecurityPolicy.isBridgeOrigin(legacy));
        String canonical = LemoSecurityPolicy.canonicalMainFrame(legacy);
        assertEquals("https://lemo67.com/login", canonical);
        assertTrue(LemoSecurityPolicy.isBridgeOrigin(canonical));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://evil.lemo67.com/"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("http://lemo67.com/"));
        assertTrue(LemoSecurityPolicy.isSafeExternalUrl("https://shop.example/item"));
        assertFalse(LemoSecurityPolicy.isSafeExternalUrl("http://shop.example/item"));
        assertTrue(LemoSecurityPolicy.isAllowedSubresourceScheme("https://static.lemo67.com/a.css", false));
        assertFalse(LemoSecurityPolicy.isAllowedSubresourceScheme("http://static.lemo67.com/a.css", false));
    }

    @Test
    public void downloadPolicyRunsOnDevice() {
        long now = 1_800_000_000L;
        assertTrue(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://mods.lemo67.com/mod-parts/a.glb?Expires=1800001000", now));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://lemo67.com/mod-parts/a.glb", now));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://mods.lemo67.com/other/a.glb", now));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://mods.lemo67.com/mod-parts/a.zip", now));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://mods.lemo67.com/mod-parts/a.glb?Expires=1799999999", now));
        // 旧版授权回归：已授权必须回到 PREFLIGHT，而不是直接入队。
        assertEquals(LemoDownloadPolicy.Decision.REQUEST_PERMISSION,
                LemoDownloadPolicy.decideStart(
                        "https://mods.lemo67.com/mod-parts/a.glb?Expires=1800001000", now, true, false));
        assertEquals(LemoDownloadPolicy.Decision.PREFLIGHT,
                LemoDownloadPolicy.decideStart(
                        "https://mods.lemo67.com/mod-parts/a.glb?Expires=1800001000", now, true, true));
    }
}
