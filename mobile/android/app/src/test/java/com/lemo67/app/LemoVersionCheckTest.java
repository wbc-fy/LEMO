package com.lemo67.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LemoVersionCheckTest {

    private static final String MANIFEST = "{"
            + "\"latestVersionCode\": 12,"
            + "\"updateUrl\": \"https://lemo67.com/help\","
            + "\"feedbackUrl\": \"https://lemo67.com/help\""
            + "}";

    @Test
    public void parsesLatestVersionAndSafeUrls() {
        LemoVersionCheck.Manifest manifest = LemoVersionCheck.parse(MANIFEST);
        assertNotNull(manifest);
        assertEquals(12, manifest.latestVersionCode);
        assertEquals("https://lemo67.com/help", manifest.updateUrl);
        assertEquals("https://lemo67.com/help", manifest.feedbackUrl);
    }

    @Test
    public void rejectsMissingOrInvalidVersion() {
        assertNull(LemoVersionCheck.parse("{}"));
        assertNull(LemoVersionCheck.parse("{\"latestVersionCode\": 0}"));
        assertNull(LemoVersionCheck.parse("{\"latestVersionCode\": \"12\"}"));
    }

    @Test
    public void onlyPromptsWhenRemoteVersionIsNewer() {
        LemoVersionCheck.Manifest manifest = LemoVersionCheck.parse(MANIFEST);
        assertTrue(LemoVersionCheck.isUpdateAvailable(11, manifest));
        assertFalse(LemoVersionCheck.isUpdateAvailable(12, manifest));
        assertFalse(LemoVersionCheck.isUpdateAvailable(13, manifest));
        assertFalse(LemoVersionCheck.isUpdateAvailable(1, null));
    }

    @Test
    public void rejectsExternalAndNonHttpsUrls() {
        assertEquals("", LemoVersionCheck.safeUrl("https://evil.example/update"));
        assertEquals("", LemoVersionCheck.safeUrl("http://lemo67.com/help"));
        assertEquals("", LemoVersionCheck.safeUrl("javascript:alert(1)"));
        assertEquals("https://lemo67.com/help", LemoVersionCheck.safeUrl("https://lemo67.com/help"));
    }
}
