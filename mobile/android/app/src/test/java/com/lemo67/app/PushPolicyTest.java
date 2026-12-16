package com.lemo67.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class PushPolicyTest {
    @Test public void onlyActiveInboxSignals() {
        assertTrue(PushPolicy.allowed("inbox", 11, 10));
        assertFalse(PushPolicy.allowed("inbox", 10, 10));
        assertFalse(PushPolicy.allowed("inbox", 0, 10));
        assertFalse(PushPolicy.allowed(null, 11, 10));
        assertFalse(PushPolicy.allowed("https://example.org", 11, 10));
    }
}
