package com.lemo67.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LemoDownloadPolicyTest {

    private static final long NOW = 1_800_000_000L;

    @Test
    public void pairedModelsRequirePinnedHostScopedKeyAndFreshGet() {
        String host = "11111111111111111111111111111111.r2.cloudflarestorage.com";
        long now = 1735689600L;
        String url = "https://" + host + "/lemo-intl-mods/mod-parts/owner/file.processed.v1-lease.glb" +
            "?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=20250101T000000Z&X-Amz-Expires=300" +
            "&X-Amz-Credential=22222222222222222222222222222222%2F20250101%2Fauto%2Fs3%2Faws4_request" +
            "&X-Amz-SignedHeaders=host&X-Amz-Signature=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        assertTrue(LemoDownloadPolicy.signedModel(java.net.URI.create(url), now, host));
        assertTrue(LemoDownloadPolicy.signedModel(java.net.URI.create(url.replace("file.processed.v1-lease.glb","model.stl")),now,host));
        for (String bad : new String[] {url.replace("https:","http:"), url.replace(host,"other."+host),
                url.replace("intl-mods","intl-backup"), url.replace("owner/","owner/../"),url.replace(".glb",".zip"),
                url.replace("300","900"),url+"&X-Amz-Expires=1",url.replace("=host","=content-length%3Bhost")}) {
            assertFalse(LemoDownloadPolicy.signedModel(java.net.URI.create(bad), now, host));
        }
        assertEquals(host.equals(BuildConfig.LEMO_R2_DOWNLOAD_HOST), LemoDownloadPolicy.isAllowedDownloadUrl(url,now));
        assertFalse(LemoDownloadPolicy.signedModel(java.net.URI.create(url), now+296, host));
        assertFalse(LemoDownloadPolicy.canEnqueue(url, "https://mods.lemo67.com/mod-parts/a.glb", 10, "model/gltf-binary", now));
    }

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

    @Test
    public void fileNameComesFromFinalUrlPathOnly() {
        assertEquals("b.glb", LemoDownloadPolicy.fileNameFromUrl(
                "https://mods.lemo67.com/mod-parts/b.glb?Expires=1800001000"));
        assertEquals("c.stl", LemoDownloadPolicy.fileNameFromUrl(
                "https://lemo-mods-hb2.oss-cn-beijing.aliyuncs.com/mod-parts/c.stl#frag"));
        assertEquals("", LemoDownloadPolicy.fileNameFromUrl(null));
        assertEquals("", LemoDownloadPolicy.fileNameFromUrl("https://mods.lemo67.com/"));
        assertEquals("", LemoDownloadPolicy.fileNameFromUrl("not a url"));
    }

    /** 权限负向回归：未授权 → 请求权限；已授权 → 必须重新预检，不能直接入队。 */
    @Test
    public void decideStartRoutesGrantedPermissionBackToPreflight() {
        String url = "https://mods.lemo67.com/mod-parts/a.glb?Expires=1800001000";
        assertEquals(LemoDownloadPolicy.Decision.REQUEST_PERMISSION,
                LemoDownloadPolicy.decideStart(url, NOW, true, false));
        assertEquals(LemoDownloadPolicy.Decision.PREFLIGHT,
                LemoDownloadPolicy.decideStart(url, NOW, true, true));
        assertEquals(LemoDownloadPolicy.Decision.PREFLIGHT,
                LemoDownloadPolicy.decideStart(url, NOW, false, false));
    }

    @Test
    public void decideStartRejectsInvalidOrExpiredUrlRegardlessOfPermission() {
        String expired = "https://mods.lemo67.com/mod-parts/a.glb?Expires=1799999999";
        assertEquals(LemoDownloadPolicy.Decision.REJECT,
                LemoDownloadPolicy.decideStart(expired, NOW, true, false));
        assertEquals(LemoDownloadPolicy.Decision.REJECT,
                LemoDownloadPolicy.decideStart(expired, NOW, true, true));
        assertEquals(LemoDownloadPolicy.Decision.REJECT,
                LemoDownloadPolicy.decideStart("http://mods.lemo67.com/mod-parts/a.glb", NOW, true, true));
        assertEquals(LemoDownloadPolicy.Decision.REJECT,
                LemoDownloadPolicy.decideStart("https://evil.example/mod-parts/a.glb", NOW, false, false));
        assertEquals(LemoDownloadPolicy.Decision.REJECT,
                LemoDownloadPolicy.decideStart(null, NOW, false, true));
    }

    /** 入队前必须已有通过预检的最终 URL；原始 URL 只用于去重。 */
    @Test
    public void canEnqueueRequiresVerifiedAllowedFinalUrl() {
        String original = "https://mods.lemo67.com/mod-parts/a.glb?Expires=1800001000";
        String finalUrl = "https://lemo-mods-hb2.oss-cn-beijing.aliyuncs.com/mod-parts/b.glb?Expires=1800001000";
        assertTrue(LemoDownloadPolicy.canEnqueue(original, finalUrl, 1024L, "model/gltf-binary", NOW));
        // 头部未给长度（-1）仍可入队；0 字节与超限拒绝。
        assertFalse(LemoDownloadPolicy.canEnqueue(original, finalUrl, -1L, null, NOW));
        assertFalse(LemoDownloadPolicy.canEnqueue(original, finalUrl, 0L, "model/gltf-binary", NOW));
        assertFalse(LemoDownloadPolicy.canEnqueue(
                original, finalUrl, LemoDownloadPolicy.MAX_DOWNLOAD_BYTES + 1L, "model/gltf-binary", NOW));
        // 最终 URL 不合规 / 缺失：即便预检对象存在也不能入队。
        assertFalse(LemoDownloadPolicy.canEnqueue(original, null, 1024L, "model/gltf-binary", NOW));
        assertFalse(LemoDownloadPolicy.canEnqueue(
                original, "https://evil.example/mod-parts/b.glb", 1024L, "model/gltf-binary", NOW));
        assertFalse(LemoDownloadPolicy.canEnqueue(
                original, "http://mods.lemo67.com/mod-parts/b.glb", 1024L, "model/gltf-binary", NOW));
        assertFalse(LemoDownloadPolicy.canEnqueue(original, finalUrl, 1024L, "text/html; charset=utf-8", NOW));
        // 原始 URL 已过期同样拒绝。
        assertFalse(LemoDownloadPolicy.canEnqueue(
                "https://mods.lemo67.com/mod-parts/a.glb?Expires=1799999999",
                finalUrl, 1024L, "model/gltf-binary", NOW));
    }
}
