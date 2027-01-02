package com.lemo67.app

import org.json.JSONObject
import java.security.MessageDigest

// 只在国际调试包人工演练，正式发行和随身版均不接受旧库。
internal val canMigrate get() = BuildConfig.DEBUG && BuildConfig.APPLICATION_ID == "com.lemo67.app.debug" &&
    BuildConfig.LEMO_HOST == "lemo67.net"

internal val legacyItem = Regex("om_[a-zA-Z0-9_-]{4,80}")
internal fun legacyHash(input: String): String = MessageDigest.getInstance("SHA-256")
    .digest(input.toByteArray()).joinToString("") { "%02x".format(it) }
internal fun legacyRecord(owner: String, id: String) = legacyHash("handoff:$owner:$id").take(15)

// Web 短编号仍作业务编号，不能截短当作 PocketBase 真实行号。用户确认前仅生成草稿。
internal fun legacyForm(owner: String, id: String, values: JSONObject, frames: List<Frame>, cover: Int): ShelfForm {
    require(legacyItem.matches(id))
    val brand = values.optString("brand")
    val base = JSONObject().put("_legacyRow", legacyRecord(owner, id)).put("brand", brand)
    if (!values.isNull("addedAt")) base.put("addedAt", values.getString("addedAt"))
    val kit = values.optString("kitId")
    require(kit.isEmpty() || kit.matches(Regex("[a-z0-9]{15}")))
    base.put("kitId", kit).put("productLine", values.optString("productLine"))
    val initial = ShelfForm(owner, id, base.toString())
    return initial.copy(name = values.optString("modelName", values.optString("name")), brand = brand,
        craft = values.optString("craftNote"), status = values.optString("status", initial.status),
        boxes = values.optString("boxes", "1"), price = if (values.isNull("price")) "" else values.optString("price"),
        date = values.optString("addedAt").take(10).ifEmpty { initial.date },
        note = values.optString("note"), mod = values.optString("modNote"), frames = frames,
        cover = if (frames.isEmpty()) 0 else cover.also { require(it in frames.indices) })
}

// 只重放确实改过的字段。版本或原相册已变化时保留完整旧稿待核对。
internal fun restoreEdit(current: ShelfForm, edit: JSONObject, local: List<Frame>): ShelfForm? {
    val row = current.original
    if (edit.optString("base").isBlank() || edit.optString("base") != row.getString("updated")) return null
    val values = edit.getJSONObject("values")
    val changed = edit.getJSONArray("changed").strings()
    if (changed.any { it !in setOf("name","brand","price","boxes","status","craftNote","note","modNote","coverIndex") }) return null
    fun text(key: String, old: String) = if (key !in changed) old else if (values.isNull(key)) "" else values.optString(key)
    var next = current.copy(name = text("name",current.name), brand = text("brand",current.brand),
        price = text("price",current.price), boxes = text("boxes",current.boxes), status = text("status",current.status),
        craft = text("craftNote",current.craft), note = text("note",current.note))
    if ("modNote" in changed) {
        // 主行版本不能证明关系表未变。没有旧备注行基线时不替换现有说明。
        if (!edit.optBoolean("tagsLoaded") || row.noteRows().isNotEmpty()) return null
        next = next.copy(mod = text("modNote",""))
    }
    val album = edit.optJSONObject("album") ?: return next
    if (!album.isNull("confirmed") || album.getJSONArray("original").strings() != photoNames(row)) return null
    val kept = album.getJSONArray("keep").strings()
    if (kept.distinct().size != kept.size) return null
    val frames = kept.map { name -> current.frames.singleOrNull { it.remote == name } ?: return null } + local
    if (frames.size > 9) return null
    val index = if (album.isNull("coverIndex")) current.frames.getOrNull(current.cover)?.let { frames.indexOf(it).coerceAtLeast(0) } ?: 0
        else album.getInt("coverIndex")
    if (frames.isNotEmpty() && index !in frames.indices) return null
    return next.copy(frames = frames, cover = index)
}
