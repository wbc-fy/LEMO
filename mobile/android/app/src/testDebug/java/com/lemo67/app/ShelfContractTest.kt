package com.lemo67.app

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class ShelfContractTest {
    private val contract = JSONObject(requireNotNull(javaClass.getResourceAsStream("/cabinet-contract.json"))
        .bufferedReader().use { it.readText() })
    private val row = contract.getJSONObject("row")
    private val owner = row.getString("ownerId")
    private val form = ShelfForm.new(owner).copy(id = row.getString("legacyId"), name = " 星尘机甲 ",
        brand = "测试工坊", boxes = "2", price = "123.5", date = "2026-12-12",
        craft = "公开制作说明", note = "仅本人可见",
        frames = List(contract.getInt("photos")) { Frame("f$it") }, cover = contract.getInt("coverIndex"))

    @Test fun webFieldsAndOfflineResume() {
        assertNull(form.validate())
        assertEquals(contract.getJSONArray("statuses").strings(), statuses.keys.toList())
        val fields = form.fields()
        row.keys().forEach {
            if (row.get(it) is Number) assertEquals(it, row.getDouble(it), fields.getDouble(it), 0.0)
            else assertEquals(it, row.get(it), fields.get(it))
        }
        assertEquals("f7", form.displayKeys.first())
        assertNotNull(form.copy(frames = form.frames + Frame("extra")).validate())
        assertNotNull(form.copy(cover = 9).validate())
        assertNotNull(form.copy(boxes = "100").validate())
        assertNotNull(form.copy(status = "unknown").validate())
        for (draft in listOf(true, false)) {
            val restored = ShelfForm.resume(form.change(draft))
            assertEquals(form.recordId, restored.recordId)
            assertEquals(form.displayKeys, restored.displayKeys)
            assertEquals(form.note, restored.note)
        }
    }

    @Test fun acceptOnlyOriginalAccountAndRow() {
        val receipt = form.fields().put("id", "0123456789abcde").put("updated", "v1")
        assertTrue(form.acceptsReceipt(receipt, owner))
        assertFalse(form.acceptsReceipt(receipt, contract.getString("site")))
        val edit = form.copy(base = receipt.toString())
        assertFalse(edit.fields().has("ownerId"))
        assertFalse(edit.fields().has("isPublic"))
        assertFalse(edit.fields().has("kitId"))
        for (key in listOf("ownerId", "id", "legacyId", "updated")) {
            val wrong = JSONObject(receipt.toString()).put(key, if (key == "updated") "" else "otherfixture001")
            assertFalse(form.acceptsReceipt(wrong, owner))
            assertFalse(edit.acceptsReceipt(wrong, owner))
        }
    }

    @Test fun offlineProduct() {
        val reply = contract.getJSONObject("release")
        val chosen = form.copy(brand = "万代", releaseJan = "4580886848690")
        for (draft in listOf(true, false)) {
            val restored = ShelfForm.resume(chosen.change(draft))
            assertEquals(reply.getString("key"), restored.releaseKey())
            val body = restored.fields()
            restored.applyProduct(body, reply)
            assertEquals("gallerykit00001", body.getString("kitId"))
            assertEquals("万代 · 高达", body.getString("productLine"))
            val unbound = restored.fields()
            restored.applyProduct(unbound, JSONObject(reply.toString()).put("product", JSONObject.NULL))
            assertFalse(unbound.has("kitId"))
            assertThrows(IllegalArgumentException::class.java) {
                restored.applyProduct(body, JSONObject(reply.toString()).put("key", "wrong"))
            }
        }
    }

    @Test fun freeNoteRetry() {
        val cases = contract.getJSONArray("notes")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONArray(i)
            fun notes(index: Int) = c.getJSONArray(index).strings().map { PartNote(it, it) }
            assertEquals(c.getBoolean(3), noteCompatible(notes(0), notes(1), c.getString(2)))
        }
        val snapshot = JSONObject()
        snapshot.storeNotes(listOf(PartNote("0123456789abcde", "手工改件")))
        assertEquals("手工改件", snapshot.noteRows().single().note)
        assertFalse(noteCompatible(snapshot.noteRows(), listOf(PartNote("123456789abcdef", "手工改件")), ""))
    }

    @Test fun serverConflict() {
        val errors = contract.getJSONArray("errors")
        for (i in 0 until errors.length()) {
            val e = errors.getJSONObject(i)
            assertEquals(e.getBoolean("conflict"), cabinetConflict(e.getInt("status"), e.getJSONObject("response").toString()))
        }
        assertFalse(cabinetConflict(400, "invalid"))
    }
}
