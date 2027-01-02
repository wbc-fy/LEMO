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

    @Test fun existingProductFields() {
        val old = contract.getJSONObject("existing")
        val saved = form.copy(name = old.getString("name"), brand = old.getString("brand"),
            base = old.put("id","0123456789abcde").put(KIT_ROWS, org.json.JSONArray()).toString())
        fun compare(key: String, body: JSONObject) {
            val expected = contract.getJSONObject(key)
            assertEquals(expected.get("name"),body.get("modelName"))
            for (field in listOf("brand","kitId","productLine")) assertEquals(expected.get(field),body.get(field))
        }
        compare("detached",saved.copy(detachKit = true).fields())
        val next = saved.selectKit("新型号","寿屋","1234567890123")
        val body = next.fields()
        next.applyProduct(body,JSONObject().put("key",next.releaseKey()).put("product",contract.get("switched")))
        compare("switched",body)
    }

    @Test fun editBindingAndHistory() {
        val expected = contract.getJSONObject("edit")
        val original = JSONObject(row.toString()).put("id", "0123456789abcde").put("updated","v1")
            .put(KIT_ROWS, expected.getJSONArray("expected")).put("brand","万代")
        val unchanged = form.copy(base = original.toString(), brand = "万代")
        assertFalse(unchanged.fields().has("kitId"))
        val changed = ShelfForm.resume(unchanged.copy(brand = expected.getString("brand")).change(true))
        val patch = changed.kitPatch(changed.fields())
        for (key in listOf("brand","kitId","productLine")) assertEquals(expected.get(key), patch.get(key))
        assertEquals("tagfixture00001", patch.getJSONObject("kitChange").getJSONArray("expected").getString(0))
        assertEquals("tagfixture00001",patch.getJSONObject("kitChange").getString("keep"))
        val detached = unchanged.copy(detachKit = true)
        assertEquals("", detached.kitPatch(detached.fields()).getJSONObject("kitChange").getString("keep"))
        val replacement = unchanged.copy(releaseJan = "4580886848690")
        val fields = replacement.fields()
        replacement.applyProduct(fields,contract.getJSONObject("release"))
        assertEquals("gallerykit00001",fields.getString("kitId"))
        assertEquals("甲 / 乙",listOf(PartNote("b","乙"),PartNote("a","甲")).noteText())
    }

    @Test fun shortLegacyIdAndOfflineEdit() {
        val item = legacyForm(owner,"om_01abcdef",row,form.frames,7)
        assertEquals(15,item.recordId.length)
        assertEquals(item.recordId,ShelfForm.resume(item.change(true)).recordId)
        assertEquals("om_01abcdef",item.fields().getString("legacyId"))
        assertNotEquals(item.recordId,legacyRecord(contract.getString("site"),item.id))
        val edit = JSONObject("""{"base":"v1","values":{"name":"旧版草稿"},"changed":["name"],
            "album":{"original":[],"keep":[],"coverIndex":7}}""")
        val base = form.copy(base = """{"updated":"v1","id":"0123456789abcde"}""",frames = emptyList())
        val restored = requireNotNull(restoreEdit(base,edit,form.frames))
        assertEquals("旧版草稿",restored.name)
        assertEquals(7,restored.cover)
        assertEquals(9,restored.frames.size)
        assertEquals(form.note,restored.note)
        assertNull(restoreEdit(base,edit.put("base","v0"),form.frames))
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
