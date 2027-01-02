package com.lemo67.app

import org.junit.Assert.*
import org.junit.Test

class PocketTest {
    @Test fun copiesAreIndependent() {
        val first = Entry("试作机", jan = "123")
        val second = Entry("试作机", jan = "123")
        val original = CollectionState(pieces = listOf(first, second))
        val result = original.update(second.copy(status = 2, x = .3f))
        assertEquals(listOf(0, 2), result.pieces.map { it.status })
        assertEquals(0f, first.x)
        assertEquals(listOf(second, first), original.feature(second).pieces)
        assertTrue(CollectionState().pieces.isEmpty())
    }

    @Test fun catalogMatchesBrandAndPartNumber() {
        val kit = KitEntry("123456", "HG 试作机", "乐模", "2027")
        assertTrue(kit.matches("乐模 hg 456"))
        assertFalse(kit.matches("MG"))
    }
}
