package com.lemo67.app

import org.json.JSONArray
import org.json.JSONObject

internal fun ShelfForm.releaseKey(): String? {
    if (releaseJan.isEmpty()) return null
    require(releaseJan.matches(Regex("[0-9]{13}")))
    return when (brand) {
        "万代" -> "bandai-$releaseJan"
        "寿屋" -> "koto-$releaseJan"
        else -> null
    }
}

internal fun ShelfForm.applyProduct(body: JSONObject, reply: JSONObject) {
    require(reply.getString("key") == releaseKey() && reply.has("product"))
    if (reply.isNull("product")) {
        require(isNew) // 更换已有关联必须先取得唯一匹配，未命中不能悄悄清除。
        return
    }
    val tags = reply.getJSONObject("product")
    val id = tags.getString("kitId")
    require(Regex("[a-z0-9]{15}").matches(id) && tags.getString("brand") == brand)
    val line = tags.getString("productLine")
    require(line.isEmpty() || line.startsWith("$brand · "))
    body.put("kitId", id).put("productLine", line)
}

// 只在 Room 快照保存关系基线，不作为 owned_models 的字段上传。
internal const val NOTES = "_localPartNotes"
internal data class PartNote(val id: String, val note: String) {
    fun json() = JSONObject().put("id", id).put("note", note)
}
internal fun JSONObject.noteRows(): List<PartNote> {
    val rows = optJSONArray(NOTES) ?: return emptyList()
    return (0 until rows.length()).map {
        val row = rows.getJSONObject(it)
        PartNote(row.getString("id").also { id -> require(ownerPattern.matches(id)) }, row.getString("note"))
    }
}
internal fun JSONObject.storeNotes(rows: List<PartNote>) {
    put(NOTES, JSONArray(rows.map { it.json() }))
}

internal fun JSONObject.partNote(): PartNote {
    require(getString("modPartId").isEmpty() && getString("siteRef").isEmpty())
    return PartNote(getString("id").also { require(ownerPattern.matches(it)) }, getString("note"))
}

// 对应 @lemo/cabinet/links.noteCompatible。只删除原来读到的行，允许写入后丢失回包。
internal fun noteCompatible(old: List<PartNote>, now: List<PartNote>, target: String): Boolean {
    val desired = target.trim()
    if (if (desired.isEmpty()) now.isEmpty() else now.singleOrNull()?.note == desired) return true
    return (desired.isEmpty() || now.any { it.note == desired } || now.containsAll(old)) &&
        now.all { it in old || (desired.isNotEmpty() && it.note == desired) }
}

internal fun List<PartNote>.noteText() = sortedBy { it.id }.joinToString(" / ") { it.note.trim() }

// 对齐 collectionTags.editProduct，保留已经入柜的名称，即使它与原目录标题相同。
internal fun ShelfForm.selectKit(title: String, maker: String, jan: String) =
    copy(name = name.ifBlank { title.take(60) }, brand = maker, releaseJan = jan, detachKit = false)

internal const val KIT_ROWS = "_localKitRows"
internal fun ShelfForm.changeKit(): Boolean = !isNew &&
    (original.has("_desiredKit") || releaseJan.isNotEmpty() || brand.trim() != original.optString("brand") || detachKit)

internal fun ShelfForm.kitPatch(body: JSONObject): JSONObject {
    if (!changeKit()) return body
    val ids = original.getJSONArray(KIT_ROWS)
    // 单独改品牌不解除另一站的隐藏关系。只有用户明确解除或重新选型才移除。
    val keep = if (!detachKit && releaseJan.isEmpty() && ids.length() == 1) ids.getString(0) else ""
    return JSONObject(body.toString()).put("kitChange",
        JSONObject().put("expected", ids).put("next", "").put("keep", keep))
}
