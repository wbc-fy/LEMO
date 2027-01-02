package com.lemo67.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

internal data class Entry(
    val title: String, val image: String = "", val jan: String = "", val brand: String = "",
    val status: Int = 0, val id: String = UUID.randomUUID().toString(),
    val x: Float = 0f, val y: Float = 0f, val scale: Float = 1f, val angle: Float = 0f
)

internal data class CollectionState(
    val name: String = "我的展柜", val mode: Int = 0, val background: String = "",
    val pieces: List<Entry> = emptyList(), val sticker: Entry? = null
) {
    fun encode(): String = JSONObject().apply {
        put("name", name)
        put("mode", mode)
        put("background", background)
        put("pieces", JSONArray().apply { pieces.forEach { put(it.json()) } })
        sticker?.let { put("sticker", it.json()) }
    }.toString()

    fun update(item: Entry) = if (item.id == sticker?.id) copy(sticker = item)
        else copy(pieces = pieces.map { if (it.id == item.id) item else it })

    fun feature(item: Entry) = copy(pieces = listOf(item) + pieces.filterNot { it.id == item.id })
}

private fun Entry.json() = JSONObject().apply {
    put("title", title)
    put("image", image)
    put("jan", jan)
    put("brand", brand)
    put("status", status)
    put("id", id)
    put("x", x.toDouble())
    put("y", y.toDouble())
    put("scale", scale.toDouble())
    put("angle", angle.toDouble())
}

private fun JSONObject.entry() = Entry(getString("title"), getString("image"), getString("jan"),
    getString("brand"), getInt("status"), getString("id"), getDouble("x").toFloat(),
    getDouble("y").toFloat(), getDouble("scale").toFloat(), getDouble("angle").toFloat())

internal fun decodeCollection(raw: String): CollectionState {
    val data = JSONObject(raw)
    val rows = data.getJSONArray("pieces")
    return CollectionState(data.getString("name"), data.getInt("mode"), data.getString("background"),
        List(rows.length()) { rows.getJSONObject(it).entry() }, data.optJSONObject("sticker")?.entry())
}

internal val samples = listOf(Entry("赤焰彗星", "comet"), Entry("苍蓝骑士", "blue"),
    Entry("绯扇武者", "samurai"), Entry("银翼 GT", "gt"))

internal fun Context.storePhoto(uri: Uri): String {
    val image = decodePhoto { requireNotNull(contentResolver.openInputStream(uri)) }
    val file = File(filesDir, UUID.randomUUID().toString())
    try {
        file.outputStream().use {
            check(image.compress(if (image.hasAlpha()) Bitmap.CompressFormat.PNG
                else Bitmap.CompressFormat.JPEG, 91, it))
        }
        return file.name
    } catch (e: Exception) {
        file.delete()
        throw e
    } finally { image.recycle() }
}

internal fun Context.bitmap(key: String, size: Int): Bitmap? {
    if (key.isEmpty()) return null
    val resource = when (key) {
        "comet" -> R.drawable.comet
        "blue" -> R.drawable.blue
        "gt" -> R.drawable.gt
        "samurai" -> R.drawable.samurai
        "wink" -> R.drawable.wink
        else -> 0
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    fun read() = if (resource != 0) BitmapFactory.decodeResource(resources, resource, options)
        else BitmapFactory.decodeFile(File(filesDir, UUID.fromString(key).toString()).path, options)
    read()
    options.inJustDecodeBounds = false
    options.inSampleSize = 1
    while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize > size * 2) {
        options.inSampleSize *= 2
    }
    return read()
}
