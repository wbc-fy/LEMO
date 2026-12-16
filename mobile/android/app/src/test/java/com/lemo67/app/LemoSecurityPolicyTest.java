package com.lemo67.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LemoSecurityPolicyTest {

    @Test
    public void offlineRetryOnlyRestoresReadingPaths() {
        assertEquals("/posts/p1", LemoSecurityPolicy.retryPath("GET", "https://lemo67.com/posts/p1?q=private#reply"));
        assertEquals("/", LemoSecurityPolicy.retryPath("POST", "https://lemo67.com/posts/p1"));
        assertEquals("/", LemoSecurityPolicy.retryPath("GET", "https://other.example/posts/p1"));
        assertEquals("/", LemoSecurityPolicy.retryPath("GET", "https://lemo67.com/verify/secret"));
        assertEquals("/", LemoSecurityPolicy.retryPath("GET", "https://lemo67.com/posts/../api/private"));
        assertEquals("/", LemoSecurityPolicy.retryPath("GET", "https://lemo67.com/posts/%2F%2Fexternal"));
    }

    @Test
    public void mainFrameOnlyAllowsLemoHttpsOrigins() {
        assertTrue(LemoSecurityPolicy.isAllowedMainFrame("https://lemo67.com/"));
        assertTrue(LemoSecurityPolicy.isAllowedMainFrame("https://lemo67.com/build/lm01?x=1#top"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://www.lemo67.com/login"));
        assertFalse(LemoSecurityPolicy.isBridgeOrigin("https://www.lemo67.com/login"));
    }

    @Test
    public void wwwIsCanonicalizedToApexBeforeBridgeInjection() {
        assertTrue(LemoSecurityPolicy.isWwwMainFrame("https://www.lemo67.com/login"));
        assertEquals("https://lemo67.com/login",
                LemoSecurityPolicy.canonicalMainFrame("https://www.lemo67.com/login"));
        assertEquals("https://lemo67.com/build/lm01?x=1#top",
                LemoSecurityPolicy.canonicalMainFrame("https://www.lemo67.com/build/lm01?x=1#top"));
        assertEquals("https://www.lemo67.com:8443/login",
                LemoSecurityPolicy.canonicalMainFrame("https://www.lemo67.com:8443/login"));
        assertEquals("https://lemo67.com/", LemoSecurityPolicy.canonicalMainFrame("https://lemo67.com/"));
    }

    @Test
    public void mainFrameRejectsLookalikesCleartextAndUserInfo() {
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("http://lemo67.com/"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://lemo67.com.evil.example/"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://api.lemo67.com/"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://lemo67.com@evil.example/"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("file:///sdcard/a.html"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("javascript:alert(1)"));
    }

    @Test
    public void developmentFrameOnlyAcceptsLocalHosts() {
        assertTrue(LemoSecurityPolicy.isAllowedDevelopmentFrame("http://10.0.2.2:3000/"));
        assertTrue(LemoSecurityPolicy.isAllowedDevelopmentFrame("http://localhost:3000/"));
        assertFalse(LemoSecurityPolicy.isAllowedDevelopmentFrame("http://192.168.1.20:3000/"));
        assertFalse(LemoSecurityPolicy.isAllowedDevelopmentFrame("https://lemo67.com.evil.example/"));
    }

    @Test
    public void externalUrlRequiresHttps() {
        assertTrue(LemoSecurityPolicy.isSafeExternalUrl("https://shop.example/item"));
        assertFalse(LemoSecurityPolicy.isSafeExternalUrl("http://shop.example/item"));
        assertFalse(LemoSecurityPolicy.isSafeExternalUrl("javascript:alert(1)"));
        assertFalse(LemoSecurityPolicy.isSafeExternalUrl("file:///sdcard/a.html"));
        assertFalse(LemoSecurityPolicy.isSafeExternalUrl("intent://scan/#Intent;scheme=zxing;end"));
        assertFalse(LemoSecurityPolicy.isSafeExternalUrl("https://user:pass@example.com/"));
        assertFalse(LemoSecurityPolicy.isSafeExternalUrl("https://example.com:8443/"));
    }

    @Test
    public void mailAndTelAreLimitedToTheirSchemes() {
        assertTrue(LemoSecurityPolicy.isSafeMailOrTel("mailto:hello@lemo67.com"));
        assertTrue(LemoSecurityPolicy.isSafeMailOrTel("tel:+8613800000000"));
        assertFalse(LemoSecurityPolicy.isSafeMailOrTel("https://lemo67.com/"));
    }

    @Test
    public void subresourcesAllowHttpsButBlockInsecureOrFileSchemes() {
        assertTrue(LemoSecurityPolicy.isAllowedSubresourceScheme("https://static.lemo67.com/a.css", false));
        assertTrue(LemoSecurityPolicy.isAllowedSubresourceScheme("https://challenges.cloudflare.com/turnstile", false));
        assertTrue(LemoSecurityPolicy.isAllowedSubresourceScheme("https://lemo-mods-hb2.oss-cn-beijing.aliyuncs.com/a.glb", false));
        assertFalse(LemoSecurityPolicy.isAllowedSubresourceScheme("http://static.lemo67.com/a.css", false));
        assertFalse(LemoSecurityPolicy.isAllowedSubresourceScheme("file:///sdcard/a.png", false));
        assertTrue(LemoSecurityPolicy.isAllowedSubresourceScheme("http://10.0.2.2:3000/a.png", true));
    }

    @Test
    public void localErrorPageIsRecognizedWithoutExternalBrowser() {
        assertTrue(LemoSecurityPolicy.isLocalAssetUrl("https://localhost/offline.html"));
        assertFalse(LemoSecurityPolicy.isLocalAssetUrl("https://lemo67.com/offline.html"));
    }
}
