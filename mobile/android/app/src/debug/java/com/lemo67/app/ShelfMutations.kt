package com.lemo67.app

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.*

internal fun nonce() = UUID.randomUUID().toString().replace("-", "")
internal fun JSONArray.strings() = (0 until length()).map { getString(it) }

internal fun photoNames(row: JSONObject): List<String> {
    val files = when (val v = row.opt("photo")) {
        is JSONArray -> v.strings()
        is String -> listOf(v).filter { it.isNotEmpty() }
        else -> emptyList()
    }
    return files + row.optString("cloudPhotos").split(",").filter { it.matches(Regex("[a-zA-Z0-9]{28}[+]?")) }
        .map { "oss:" + it.take(28) }
}

internal val statuses = linkedMapOf("display" to "收藏展示", "reserved" to "预定中", "stash" to "堆积中", "done" to "已完成")

/** 原图文件名只用于向服务端寻址，本机查图仅用私有目录里的键。 */
internal data class Frame(val key: String, val remote: String = "")

internal data class ShelfForm(
    val owner: String, val id: String, val base: String, val name: String = "", val brand: String = "",
    val craft: String = "", val status: String = "done", val boxes: String = "1", val price: String = "",
    val date: String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()),
    val note: String = "", val mod: String = "", val frames: List<Frame> = emptyList(), val cover: Int = 0,
    val parentVersion: String = "", val releaseJan: String = "", val detachKit: Boolean = false
) {
    val original get() = JSONObject(base)
    val isNew get() = !original.has("id")
    // 新建重试始终复用同一个真实行号。编辑只承认打开时的行号，不能用同号业务记录替换。
    val recordId get() = if (isNew) original.optString("_legacyRow").ifEmpty { id.drop(3).take(15) } else original.getString("id")

    fun acceptsReceipt(row: JSONObject, activeOwner: String): Boolean {
        val key = row.optString("id")
        return owner == activeOwner && row.optString("ownerId") == owner &&
            (isNew || original.optString("ownerId") == owner) &&
            ownerPattern.matches(key) && key == recordId &&
            row.optString("legacyId").ifEmpty { key } == id && !row.isNull("updated") && row.getString("updated").isNotBlank()
    }

    val mixed get() = original.optString("cloudPhotos").isNotEmpty()
    val displayKeys get() = frames.mapIndexed { i, frame -> i to frame.key }.sortedBy { it.first != cover }.map { it.second }

    fun validate(): String? = when {
        original.needsLinkReview() -> "请先核对旧版改件关联"
        name.isBlank() || name.trim().length > 60 -> "请填写 1 至 60 字的藏品名称"
        brand.trim().length > 30 || craft.trim().length > 500 -> "品牌最多 30 字，制作说明最多 500 字"
        boxes.toIntOrNull() !in 1..99 -> "数量应为 1 至 99 盒"
        boxes.toInt() < original.optInt("boxes", 1) -> "减少盒数前，请在在线版确认分盒档案。"
        price.isNotBlank() && (price.toDoubleOrNull() ?: -1.0) !in 0.0..9999999.0 -> "请填写有效的入手价"
        !date.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")) || runCatching {
            SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { isLenient = false }.parse(date)
        }.isFailure -> "请按年-月-日填写有效日期"
        note.trim().length > 500 || mod.trim().length > 200 -> "私人备注最多 500 字，改件备注最多 200 字"
        status !in statuses || frames.size > 9 || (frames.isNotEmpty() && cover !in frames.indices) -> "请核对相册或状态"
        else -> null
    }

    private fun text() = JSONObject().put("name", name).put("brand", brand).put("craft", craft)
        .put("status", status).put("boxes", boxes).put("price", price).put("date", date)
        .put("note", note).put("mod", mod)

    fun fields(): JSONObject {
        val row = original
        val added = row.optString("addedAt").takeIf { it.take(10) == date } ?: "${date} 00:00:00.000Z"
        return JSONObject().put("modelName", name.trim()).put("brand", brand.trim()).put("craftNote", craft.trim())
            .put("status", status).put("boxes", boxes.toInt()).put("price", price.toDoubleOrNull() ?: JSONObject.NULL)
            .put("addedAt", added).put("note", note.trim()).apply {
                if (changeKit()) put("kitId", "").put("productLine", "")
                if (!isNew && row.has("_desiredKit") && !detachKit && releaseJan.isEmpty() &&
                    brand.trim() == row.optString("_desiredBrand")) {
                    put("kitId",row.getString("_desiredKit")).put("productLine",row.getString("_desiredLine"))
                }
                if (!isNew && frames.isEmpty()) row.optJSONObject("_preset")?.let { put("cover",it) }
                if (isNew) {
                    put("ownerId", owner)
                    put("legacyId", id)
                    if (row.has("_legacyRow") && brand.trim() == row.optString("brand")) {
                        if (row.optString("kitId").isNotBlank()) put("kitId", row.getString("kitId"))
                        if (row.optString("productLine").isNotBlank()) put("productLine", row.getString("productLine"))
                    }
                    put("isPublic", false)
                    put("cover", row.optJSONObject("_preset") ?: JSONObject().put("gradient", JSONArray(listOf("#ffe9ee", "#edf0fa"))))
                }
            }
    }

    fun change(draft: Boolean): ShelfDatabase.Change {
        require(ownerPattern.matches(owner) && id.isNotBlank())
        val content = text().put("detachKit", detachKit).put("releaseJan", releaseJan).put("base", base).put("cover", cover).put("parent", parentVersion)
            .put("frames", JSONArray(frames.map { JSONObject().put("key", it.key).put("remote", it.remote) }))
        val form = this
        return ShelfDatabase.Change().apply {
            owner = form.owner
            itemId = id
            kind = if (draft) "draft" else "job"
            state = if (draft) "draft" else "queued"
            version = nonce()
            payload = content.toString()
            saved = System.currentTimeMillis()
            title = name.trim().ifBlank { "未命名藏品" }
            photos = JSONArray(displayKeys).toString()
            if (!draft) {
                val row = original
                val updates = fields()
                updates.keys().forEach { row.put(it, updates.get(it)) }
                detail = row.toString()
            }
        }
    }

    // 用户继续编辑待办时，旧提交可能已经同步。只有上次回执和本机快照仍然对应，才能沿用它的文件名。
    fun forSubmit(dao: ShelfDatabase.Shelf): ShelfForm {
        if (parentVersion.isEmpty()) return this
        val ack = dao.change(owner, id, "ack") ?: return this
        if (ack.version != parentVersion) return this
        val row = dao.remote(owner, id) ?: return this
        val data = JSONObject(row.detail)
        if (data.getString("updated") != ack.detail || data.getString("id") != ack.payload) return this
        val names = JSONArray(ack.photos).strings().zip(photoNames(data)).toMap()
        // 上次提交期间可能又选了新型号，只有相同的选择才算已确认。
        val pendingJan = releaseJan.takeUnless { releaseKey() == ack.receipt }.orEmpty()
        return copy(base = row.detail, parentVersion = "", releaseJan = pendingJan, frames = frames.map { frame ->
            names[frame.key]?.let { frame.copy(remote = it) } ?: frame
        })
    }

    companion object {
        fun new(owner: String) = ShelfForm(owner, "om_" + nonce(), "{}")

        fun edit(row: ShelfDatabase.Piece): ShelfForm {
            val data = JSONObject(row.detail)
            check(data.getString("ownerId") == row.owner && row.section == "owned_models")
            val names = photoNames(data)
            val chosen = names.indexOf(data.optJSONObject("cover")?.optString("photo")).coerceAtLeast(0)
            // 列表副本按封面优先存放，编辑器还原原始顺序。
            val keys = JSONArray(row.photos).strings().toMutableList()
            check(keys.size == names.size)
            if (chosen > 0) keys.add(chosen, keys.removeAt(0))
            return ShelfForm(row.owner, row.itemId, row.detail, row.title, data.optString("brand"),
                data.optString("craftNote"), data.optString("status"), data.optInt("boxes", 1).coerceAtLeast(1).toString(),
                if (data.isNull("price")) "" else data.optString("price"), data.optString("addedAt").take(10),
                data.optString("note"), data.noteRows().noteText().takeIf { it.length <= 200 }.orEmpty(), frames = names.mapIndexed { i, n -> Frame(keys[i], n) }, cover = chosen)
        }

        fun resume(change: ShelfDatabase.Change): ShelfForm {
            val data = JSONObject(change.payload)
            val frames = data.getJSONArray("frames")
            return ShelfForm(change.owner, change.itemId, data.getString("base"), data.getString("name"),
                data.getString("brand"), data.optString("craft"), data.getString("status"), data.getString("boxes"),
                data.getString("price"), data.getString("date"), data.getString("note"), data.getString("mod"),
                (0 until frames.length()).map {
                    val f = frames.getJSONObject(it)
                    Frame(f.getString("key"), f.getString("remote"))
                }, data.getInt("cover"), if (change.kind == "job") change.version else data.optString("parent"), data.optString("releaseJan"), data.optBoolean("detachKit"))
        }
    }
}
