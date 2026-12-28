package com.lemo67.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ShelfWakeTest {
    private val wifi = ShelfLink(internet = true, vpn = false, suspended = false, portal = false)
    private val vpn = wifi.copy(vpn = true)

    @Test fun vpnOnlyIsNotAConnection() {
        assertFalse(vpn.online { emptySequence() })
        assertFalse(vpn.online { sequenceOf(vpn, wifi.copy(suspended = true),
            wifi.copy(portal = true), wifi.copy(internet = false)) })
        assertTrue(vpn.online { sequenceOf(vpn, wifi) })
    }

    @Test fun regularLinksAndPortal() {
        assertTrue(wifi.online { error("普通网络不遍历其他链路") })
        assertFalse(wifi.copy(portal = true).online { sequenceOf(wifi) })
        assertFalse(vpn.copy(internet = false).online { sequenceOf(wifi) })
        assertFalse(vpn.copy(suspended = true).online { sequenceOf(wifi) })
    }
}
