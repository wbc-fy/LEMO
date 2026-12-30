package com.lemo67.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LemoSecurityPolicyTest {
    @Test public void onlyInternationalPageOpensFixedAccountEntry() {
        String original = "https://lemo67.net/login";
        String account = "https://lemo67.com/community";
        boolean global = "lemo67.net".equals(BuildConfig.LEMO_HOST);
        assertEquals(global, LemoSecurityPolicy.opensAccount(original, account, false));
        assertFalse(LemoSecurityPolicy.opensAccount(original, account, true));
        assertFalse(LemoSecurityPolicy.opensAccount("https://localhost/", account, false));
        assertFalse(LemoSecurityPolicy.opensAccount(original, account + "?return=foo", false));
        assertFalse(LemoSecurityPolicy.opensAccount(original, account + "#secret", false));
        assertFalse(LemoSecurityPolicy.opensAccount("https://lemo67.net.evil/", account, false));
        if (global) assertFalse(LemoSecurityPolicy.isBridgeOrigin(account));
    }

    @Test public void onlyOriginalLoginAndExactHandoffDocuments() {
        boolean global = "lemo67.net".equals(BuildConfig.LEMO_HOST);
        assertEquals(global, LemoSecurityPolicy.allowsAccountDocument("GET", "https://lemo67.com/login?returnTo=%2Fcommunity"));
        assertEquals(global, LemoSecurityPolicy.allowsAccountDocument("POST", "https://lemo67.net/sso"));
        assertFalse(LemoSecurityPolicy.allowsAccountDocument("GET", "https://lemo67.net/sso"));
        assertFalse(LemoSecurityPolicy.allowsAccountDocument("POST", "https://lemo67.net/sso?key=x"));
        assertFalse(LemoSecurityPolicy.allowsAccountDocument("POST", "https://lemo67.com/community"));
        for (String invalid : new String[]{"http://lemo67.com", "https://lemo67.com:8443/", "https://user@lemo67.com/",
                "https://lemo67.com.evil/", "file:///x", "javascript:void(0)", "https://lemo67.net/"}) {
            assertFalse(LemoSecurityPolicy.allowsAccountDocument("GET", invalid));
        }
    }

    @Test public void handoffRequiresExactOriginAndProof() {
        String page = "https://lemo67.net/sso";
        String proof = "\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\"";
        assertEquals("lemo67.net".equals(BuildConfig.LEMO_HOST), LemoSecurityPolicy.validEntry(page, proof));
        assertFalse(LemoSecurityPolicy.validEntry("https://lemo67.com/sso", proof));
        assertFalse(LemoSecurityPolicy.validEntry(page + "#", proof));
        assertFalse(LemoSecurityPolicy.validEntry(page, proof.substring(1)));
        assertFalse(LemoSecurityPolicy.validEntry(page, proof + ";x()"));
        assertFalse(LemoSecurityPolicy.validEntry(page, null));
    }

    @Test public void onlyTargetHasBridge() {
        String other = "lemo67.net".equals(BuildConfig.LEMO_HOST) ? "lemo67.com" : "lemo67.net";
        assertTrue(LemoSecurityPolicy.isBridgeOrigin("https://" + BuildConfig.LEMO_HOST));
        assertFalse(LemoSecurityPolicy.isBridgeOrigin("https://" + other));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://" + other + "/"));
    }


    @Test
    public void offlineRetryOnlyRestoresReadingPaths() {
        assertEquals("/posts/p1", LemoSecurityPolicy.retryPath("GET", "https://" + BuildConfig.LEMO_HOST + "/posts/p1?q=private#reply"));
        assertEquals("/", LemoSecurityPolicy.retryPath("POST", "https://" + BuildConfig.LEMO_HOST + "/posts/p1"));
        assertEquals("/", LemoSecurityPolicy.retryPath("GET", "https://other.example/posts/p1"));
        assertEquals("/", LemoSecurityPolicy.retryPath("GET", "https://" + BuildConfig.LEMO_HOST + "/verify/secret"));
        assertEquals("/", LemoSecurityPolicy.retryPath("GET", "https://" + BuildConfig.LEMO_HOST + "/posts/../api/private"));
        assertEquals("/", LemoSecurityPolicy.retryPath("GET", "https://" + BuildConfig.LEMO_HOST + "/posts/%2F%2Fexternal"));
    }

    @Test
    public void mainFrameOnlyAllowsLemoHttpsOrigins() {
        assertTrue(LemoSecurityPolicy.isAllowedMainFrame("https://" + BuildConfig.LEMO_HOST + "/"));
        assertTrue(LemoSecurityPolicy.isAllowedMainFrame("https://" + BuildConfig.LEMO_HOST + "/build/lm01?x=1#top"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://www." + BuildConfig.LEMO_HOST + "/login"));
        assertFalse(LemoSecurityPolicy.isBridgeOrigin("https://www." + BuildConfig.LEMO_HOST + "/login"));
    }

    @Test
    public void wwwIsCanonicalizedToApexBeforeBridgeInjection() {
        assertTrue(LemoSecurityPolicy.isWwwMainFrame("https://www." + BuildConfig.LEMO_HOST + "/login"));
        assertEquals("https://" + BuildConfig.LEMO_HOST + "/login",
                LemoSecurityPolicy.canonicalMainFrame("https://www." + BuildConfig.LEMO_HOST + "/login"));
        assertEquals("https://" + BuildConfig.LEMO_HOST + "/build/lm01?x=1#top",
                LemoSecurityPolicy.canonicalMainFrame("https://www." + BuildConfig.LEMO_HOST + "/build/lm01?x=1#top"));
        assertEquals("https://www." + BuildConfig.LEMO_HOST + ":8443/login",
                LemoSecurityPolicy.canonicalMainFrame("https://www." + BuildConfig.LEMO_HOST + ":8443/login"));
        assertEquals("https://" + BuildConfig.LEMO_HOST + "/", LemoSecurityPolicy.canonicalMainFrame("https://" + BuildConfig.LEMO_HOST + "/"));
    }

    @Test
    public void mainFrameRejectsLookalikesCleartextAndUserInfo() {
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("http://" + BuildConfig.LEMO_HOST + "/"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://" + BuildConfig.LEMO_HOST + ".evil.example/"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://api." + BuildConfig.LEMO_HOST + "/"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("https://" + BuildConfig.LEMO_HOST + "@evil.example/"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("file:///sdcard/a.html"));
        assertFalse(LemoSecurityPolicy.isAllowedMainFrame("javascript:alert(1)"));
    }

    @Test
    public void developmentFrameOnlyAcceptsLocalHosts() {
        assertTrue(LemoSecurityPolicy.isAllowedDevelopmentFrame("http://10.0.2.2:3000/"));
        assertTrue(LemoSecurityPolicy.isAllowedDevelopmentFrame("http://localhost:3000/"));
        assertFalse(LemoSecurityPolicy.isAllowedDevelopmentFrame("http://192.168.1.20:3000/"));
        assertFalse(LemoSecurityPolicy.isAllowedDevelopmentFrame("https://" + BuildConfig.LEMO_HOST + ".evil.example/"));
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
        assertTrue(LemoSecurityPolicy.isSafeMailOrTel("mailto:hello@" + BuildConfig.LEMO_HOST));
        assertTrue(LemoSecurityPolicy.isSafeMailOrTel("tel:+8613800000000"));
        assertFalse(LemoSecurityPolicy.isSafeMailOrTel("https://" + BuildConfig.LEMO_HOST + "/"));
    }

    @Test
    public void subresourcesAllowHttpsButBlockInsecureOrFileSchemes() {
        assertTrue(LemoSecurityPolicy.isAllowedSubresourceScheme("https://static." + BuildConfig.LEMO_HOST + "/a.css", false));
        assertTrue(LemoSecurityPolicy.isAllowedSubresourceScheme("https://challenges.cloudflare.com/turnstile", false));
        assertTrue(LemoSecurityPolicy.isAllowedSubresourceScheme("https://lemo-mods-hb2.oss-cn-beijing.aliyuncs.com/a.glb", false));
        assertFalse(LemoSecurityPolicy.isAllowedSubresourceScheme("http://static." + BuildConfig.LEMO_HOST + "/a.css", false));
        assertFalse(LemoSecurityPolicy.isAllowedSubresourceScheme("file:///sdcard/a.png", false));
        assertTrue(LemoSecurityPolicy.isAllowedSubresourceScheme("http://10.0.2.2:3000/a.png", true));
    }

    @Test
    public void localErrorPageIsRecognizedWithoutExternalBrowser() {
        assertTrue(LemoSecurityPolicy.isLocalAssetUrl("https://localhost/offline.html"));
        assertFalse(LemoSecurityPolicy.isLocalAssetUrl("https://" + BuildConfig.LEMO_HOST + "/offline.html"));
    }
}
