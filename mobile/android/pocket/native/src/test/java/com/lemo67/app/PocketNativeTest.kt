package com.lemo67.app

import org.junit.Assert.*
import org.junit.Test
import org.json.JSONObject
import java.io.*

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

    @Test fun selectionSurvivesLoginWithoutCarryingOverAnOwnerOrARecord() {
        val choice = KitSelection(KitEntry("4580886848690", "测试机体", "万代", "2026"))
        val bytes = ByteArrayOutputStream()
        ObjectOutputStream(bytes).use { it.writeObject(choice) }
        val returned = ObjectInputStream(bytes.toByteArray().inputStream()).use { it.readObject() as KitSelection }
        val first = choice.prefill(ShelfForm.new("ownerfixture001"))
        val second = returned.prefill(ShelfForm.new("ownerfixture002"))
        assertNotEquals(first.owner, second.owner)
        assertNotEquals(first.id, second.id)
        for (form in listOf(first, second)) {
            assertEquals("测试机体", form.name)
            assertEquals("万代", form.brand)
            val queued = ShelfForm.resume(form.change(false))
            assertEquals(form.recordId, queued.recordId)
            assertEquals("bandai-4580886848690", queued.releaseKey())
            val body = queued.fields()
            queued.applyProduct(body, JSONObject().put("key", queued.releaseKey()).put("product", JSONObject.NULL))
            assertFalse(body.has("kitId"))
        }
    }
}
