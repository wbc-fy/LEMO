package com.lemo67.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.AtomicFile
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest

internal val sections = linkedMapOf("owned_models" to "实体收藏", "virtual_collectibles" to "虚拟收藏",
    "collection_sets" to "收藏集")

internal data class LocalPage(val rows: List<ShelfDatabase.Piece>, val total: Int,
                              val stamp: ShelfDatabase.Stamp?)

internal fun decodePhoto(file: File, edge: Int): Bitmap? {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    if (options.outWidth < 1 || options.outHeight < 1) return null
    while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize.coerceAtLeast(1) > edge * 2)
        options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
    options.inJustDecodeBounds = false
    return BitmapFactory.decodeFile(file.path, options)
}

internal class ShelfRepository(context: Context, private val api: NativeApi,
                               db: ShelfDatabase = ShelfDatabase.open(context)) {
    private val dao = db.shelf()
    private val root = File(context.noBackupFilesDir, "shelf-photos")

    fun page(owner: String, section: String, offset: Int, size: Int = 24): LocalPage =
        dao.readPage(owner, section, size, offset).let { LocalPage(it.rows, it.count, it.stamp) }

    fun members(owner: String, ids: List<String>) =
        ids.distinct().chunked(200).flatMap { dao.members(owner, it) }.associateBy { it.itemId }

    // 文件名仅由固定的 API 文件路径派生，不接受服务端提供的文件系统路径。
    fun photo(owner: String, key: String): File {
        require(ownerPattern.matches(owner) && key.matches(Regex("[0-9a-f]{64}")))
        return File(root, "$owner/$key")
    }

    private fun download(account: Account, key: String, path: String) {
        val target = photo(account.owner, key)
        val bytes = api.photo(path, account.token)
        val saved = AtomicFile(target)
        val output = saved.startWrite()
        try {
            output.write(bytes)
            saved.finishWrite(output)
        } catch (e: Exception) {
            saved.failWrite(output)
            throw e
        }
        val bitmap = decodePhoto(target, 128)
        if (bitmap == null) {
            saved.delete()
            throw IOException()
        }
        bitmap.recycle()
    }

    private suspend fun rows(account: Account, table: String): List<JSONObject> {
        val filter = Uri.encode("ownerId='${account.owner}'")
        val rows = mutableListOf<JSONObject>()
        val ids = mutableSetOf<String>()
        var page = 1
        var expected = -1
        do {
            currentCoroutineContext().ensureActive()
            val response = api.json("/api/collections/$table/records?filter=$filter&sort=-created,-id&page=$page&perPage=60",
                account.token)
            val count = response.getInt("totalItems")
            if (page == 1) expected = count
            check(expected == count && response.getInt("page") == page)
            val items = response.getJSONArray("items")
            check(items.length() > 0 || expected == 0)
            for (i in 0 until items.length()) {
                val row = items.getJSONObject(i)
                check(row.getString("ownerId") == account.owner && ids.add(row.getString("id")))
                rows.add(row)
            }
            page++
        } while (rows.size < expected)
        check(rows.size == expected)
        return rows
    }

    /** 先完整校验三个分区的所有分页，换页中断时上次快照仍可用。 */
    suspend fun pull(account: Account, published: suspend () -> Unit = {}) = writes.withLock {
        val records = sections.keys.associateWith { rows(account, it) }
        val pieces = mutableListOf<ShelfDatabase.Piece>()
        val kept = mutableSetOf<String>()
        val pending = linkedMapOf<String, String>()
        for ((table, entries) in records) {
            for ((index, row) in entries.withIndex()) {
                currentCoroutineContext().ensureActive()
                val piece = ShelfDatabase.Piece().apply {
                    owner = account.owner
                    section = table
                    itemId = row.optString("legacyId").ifBlank { row.getString("id") }
                    position = index
                    title = row.getString(if (table == "collection_sets") "title" else "modelName")
                    detail = row.toString()
                }
                val id = row.getString("id")
                require(id.matches(Regex("[A-Za-z0-9_-]+")))
                val files = row.optJSONArray("photo") ?: JSONArray().apply {
                    (row.opt("photo") as? String)?.takeIf { it.isNotBlank() }?.let { put(it) }
                }
                val cover = row.optJSONObject("cover")?.optString("photo")
                val photos = JSONArray()
                val names = (0 until files.length()).map { files.getString(it) } +
                    row.optString("cloudPhotos").split(",").filter { it.matches(Regex("[a-zA-Z0-9]{28}[+]?")) }
                        .map { "oss:" + it.take(28) }
                for (name in names.sortedBy { it != cover }) {
                    currentCoroutineContext().ensureActive()
                    require(name.isNotEmpty() && name != "." && name != ".." && '/' !in name && '\\' !in name)
                    val thumb = if (name.substringAfterLast('.').lowercase() in listOf("png", "jpg", "jpeg")) "?thumb=1080x0" else ""
                    val path = if (name.matches(Regex("oss:[a-zA-Z0-9]{28}")))
                        "/api/cabinet/photos?id=" + name.drop(4) + "&edge=1440&preview=1"
                    else "/api/files/$table/$id/" + Uri.encode(name) + thumb
                    val key = MessageDigest.getInstance("SHA-256").digest(path.toByteArray())
                        .joinToString("") { "%02x".format(it) }
                    if (photo(account.owner, key).length() == 0L) pending[key] = path
                    photos.put(key)
                    kept.add(key)
                }
                piece.photos = photos.toString()
                pieces.add(piece)
            }
        }
        currentCoroutineContext().ensureActive()
        val stamp = ShelfDatabase.Stamp().also {
            it.owner = account.owner
            it.savedAt = System.currentTimeMillis()
            it.missing = pending.size
        }
        // 弱网先保存完整目录，图片可稍后补齐。进程中断后的下次刷新按已有文件续传。
        dao.replace(stamp, pieces)
        published()
        var failed = 0
        for ((key, path) in pending) {
            currentCoroutineContext().ensureActive()
            try {
                download(account, key, path)
                stamp.missing--
                failed = 0
                if (stamp.missing % 8 == 0) {
                    dao.mark(stamp)
                    published()
                }
            } catch (denied: AccessDenied) { throw denied }
            catch (_: IOException) { if (++failed >= 3) break }
        }
        dao.mark(stamp)
        // 只在数据库提交成功后清理本账号已无引用的旧图。缓存目录与旧版待办彻底分开。
        File(root, account.owner).listFiles()?.filter { it.name.matches(Regex("[0-9a-f]{64}")) &&
            it.name !in kept }?.forEach { it.delete() }
    }

    fun compareLegacy(context: Context, owner: String): String {
        val file = File(context.cacheDir, "cabinet-preview/$owner/inventory.json")
        if (!file.isFile || dao.stamp(owner) == null) return ""
        val old = JSONObject(file.readText())
        check(old.getString("owner") == owner)
        val ids = dao.ids(owner, "owned_models").toSet()
        val previous = mutableSetOf<String>()
        for (rows in listOfNotNull(old.optJSONArray("added"), old.optJSONObject("snapshot")?.optJSONArray("models"))) {
            for (i in 0 until rows.length()) previous.add(rows.getJSONObject(i).getString("id"))
        }
        return "旧版实体缓存 ${previous.size} 件，本机已同步 ${ids.size} 件，旧缓存中有 ${(previous - ids).size} 件未匹配。"
    }

    private companion object { val writes = Mutex() }
}
