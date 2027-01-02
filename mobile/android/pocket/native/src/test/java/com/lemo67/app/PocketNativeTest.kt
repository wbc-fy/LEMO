package com.lemo67.app

import org.junit.Assert.*
import org.junit.Test

class PocketNativeTest {
    @Test fun petCyclesLocally() {
        assertEquals(4, (1..4).map(::petMood).distinct().size)
        assertEquals(petMood(1), petMood(5))
    }

    @Test fun pocketHasItsOwnSandboxAndUsesTheOriginalCatalog() {
        assertEquals("com.lemo67.pocket.nativeapp", BuildConfig.APPLICATION_ID)
        assertEquals("https://api.lemo67.com", BuildConfig.NATIVE_BASE)
        val kit = KitEntry("123456", "飞翼", "万代", "2026")
        assertTrue(kit.matches("万代 123"))
        assertFalse(kit.matches("万代 999"))
    }
}
