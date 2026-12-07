package com.lemo67.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LemoDownloadPolicyTest {

    private static final long NOW = 1_800_000_000L;

    @Test
    public void allowsOnlyModelDownloadsOnConfiguredModHosts() {
        assertTrue(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://mods.lemo67.com/mod-parts/ticket-1.glb?Expires=1800001000", NOW));
        assertTrue(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://lemo-mods-hb2.oss-cn-beijing.aliyuncs.com/mod-parts/private/a.stl?Expires=1800001000", NOW));
    }

    @Test
    public void rejectsOtherSubdomainsCleartextAndOtherFileTypes() {
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://lemo67.com/mod-parts/a.glb", NOW));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://api.lemo67.com/mod-parts/a.glb", NOW));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://evil.lemo67.com/mod-parts/a.glb", NOW));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "http://mods.lemo67.com/mod-parts/a.glb", NOW));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://mods.lemo67.com/other/a.glb", NOW));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://mods.lemo67.com/mod-parts/a.zip", NOW));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://mods.lemo67.com/mod-parts/a.glb/evil.exe", NOW));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://user:pass@mods.lemo67.com/mod-parts/a.glb", NOW));
    }

    @Test
    public void rejectsExpiredOrMalformedSignedUrls() {
        assertTrue(LemoDownloadPolicy.isExpired(
                "https://mods.lemo67.com/mod-parts/a.glb?Expires=1799999999", NOW));
        assertTrue(LemoDownloadPolicy.isExpired(
                "https://mods.lemo67.com/mod-parts/a.glb?Expires=not-a-number", NOW));
        assertFalse(LemoDownloadPolicy.isExpired(
                "https://mods.lemo67.com/mod-parts/a.glb?Expires=1800001000", NOW));
        assertFalse(LemoDownloadPolicy.isAllowedDownloadUrl(
                "https://mods.lemo67.com/mod-parts/a.glb?Expires=1799999999", NOW));
    }

    @Test
    public void sanitizesUntrustedFileNames() {
        assertEquals("a.glb", LemoDownloadPolicy.sanitizeFileName("../../a.glb", "https://mods.lemo67.com/mod-parts/x.glb"));
        assertEquals("evil__.glb", LemoDownloadPolicy.sanitizeFileName("evil<>.glb", "https://mods.lemo67.com/mod-parts/x.glb"));
        assertEquals("lemo-model.glb", LemoDownloadPolicy.sanitizeFileName("..", "https://mods.lemo67.com/mod-parts/x.glb"));
        assertEquals("", LemoDownloadPolicy.sanitizeFileName("a.exe", "https://mods.lemo67.com/mod-parts/x.zip"));
        assertTrue(LemoDownloadPolicy.sanitizeFileName("x".repeat(300) + ".glb", "https://mods.lemo67.com/mod-parts/x.glb").length() <= 120);
    }
}
