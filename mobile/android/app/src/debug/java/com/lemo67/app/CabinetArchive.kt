package com.lemo67.app

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.AtomicFile
import android.util.Base64
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/** 未经原生重新登录，只展示数量，不展示身份、图片和个人内容。 */
internal data class Inventory(
    val saved: Int, val pending: Int, val photos: Int, val matched: Int,
    val needsReview: Int, val hasJournal: Boolean, val drafts: Int
)

/**
 * 独立缓存里的迁移试算。照片按内容复用，最后原子提交清单。
 * 旧库、旧文件以及上传调度器均不写入。正式接管前仍由原客户端同步。
 */
internal class CabinetArchive(private val context: Context, private val manifest: JSONObject,
                              private val destination: File? = null) {
    private val owner = manifest.getString("owner").also { require(it.matches(Regex("[a-zA-Z0-9]{15}"))) }
    private val directory = destination ?: File(context.cacheDir, "cabinet-preview/$owner")
    private val web = mutableMapOf<String, JSONObject>()
    private val native = mutableMapOf<String, JSONObject>()
    private val saved = mutableSetOf<String>()
    private val matched = mutableSetOf<String>()
    private val issues = mutableSetOf<String>()
    private var photoCount = 0

    private fun write(file: File, bytes: ByteArray) {
        val atomic = AtomicFile(file)
        val output = atomic.startWrite()
        try {
            output.write(bytes)
            atomic.finishWrite(output)
        } catch (error: Exception) {
            atomic.failWrite(output)
            throw error
        }
        check(atomic.readFully().contentEquals(bytes))
    }

    private fun photo(bytes: ByteArray): String {
        require(bytes.size in 1..MAX_PHOTO)
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        val name = Base64.encodeToString(digest, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        val target = File(directory, "$name.bin")
        if (!target.exists() || target.length() != bytes.size.toLong() || !target.readBytes().contentEquals(bytes)) {
            write(target, bytes)
        }
        return name
    }

    suspend fun importWeb(read: suspend (Int) -> ByteArray) {
        check(directory.mkdirs() || directory.isDirectory)
        val snapshot = manifest.optJSONObject("snapshot")
        for (rows in listOfNotNull(manifest.getJSONArray("added"), snapshot?.getJSONArray("models"))) {
            for (i in 0 until rows.length()) {
                val item = rows.getJSONObject(i)
                check(item.getString("ownerId") == owner)
                saved.add(item.getString("id"))
            }
        }
        val tasks = manifest.getJSONArray("tasks")
        for (i in 0 until tasks.length()) {
            val task = tasks.getJSONObject(i)
            val item = task.getJSONObject("item")
            val id = item.getString("id")
            check(item.getString("ownerId") == owner && id.matches(ITEM) && web.put(id, task) == null)
            val images = task.getJSONArray("images")
            require(images.length() <= 9)
            for (n in 0 until images.length()) {
                val image = images.getJSONObject(n)
                val size = image.getInt("size")
                require(size in 1..MAX_PHOTO)
                val bytes = read(size)
                check(bytes.size == size)
                image.put("blob", photo(bytes))
                photoCount++
            }
        }
    }

    suspend fun importEdits(read: suspend (Int) -> ByteArray) {
        val edits = manifest.getJSONArray("edits")
        for (i in 0 until edits.length()) {
            val images = edits.getJSONObject(i).getJSONArray("images")
            require(images.length() <= 9)
            for (n in 0 until images.length()) {
                val image = images.getJSONObject(n)
                val size = image.getInt("size")
                require(size in 1..MAX_PHOTO)
                val bytes = read(size)
                check(bytes.size == size)
                image.put("blob", photo(bytes))
                photoCount++
            }
        }
    }

    suspend fun importNative() {
        val path = context.getDatabasePath("cabinet-outbox.db")
        if (!path.exists()) return
        SQLiteDatabase.openDatabase(path.path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
            check(db.version == 1)
            db.rawQuery("SELECT id, payload, done FROM jobs WHERE owner = ? ORDER BY id", arrayOf(owner)).use { cursor ->
                while (cursor.moveToNext()) {
                    currentCoroutineContext().ensureActive()
                    val key = cursor.getString(0)
                    val job = JSONObject(cursor.getString(1))
                    val row = job.getJSONObject("row")
                    val id = row.getString("legacyId")
                    check(row.getString("ownerId") == owner && id.matches(ITEM) && key == owner + "_" + id)
                    val types = job.getJSONArray("types")
                    val done = cursor.getInt(2)
                    check(types.length() in 1..9 && done in 0..1)
                    val other = web[id]
                    val images = other?.getJSONArray("images")
                    val blobs = JSONArray()
                    job.put("done", done).put("blobs", blobs)
                    if (destination != null) {
                        // 旧队列可能来自不同版本。仅保留展柜业务字段，拒绝复制未知凭据。
                        val filtered = JSONObject()
                        for (field in listOf("legacyId","ownerId","modelName","brand","kitId","productLine",
                                "price","boxes","addedAt","note","craftNote","status","isPublic","marketPartIds"))
                            if (row.has(field)) filtered.put(field, row.get(field))
                        native[id] = JSONObject().put("row", filtered).put("done", done).put("types", types)
                            .put("blobs", blobs).put("coverIndex", job.getInt("coverIndex"))
                    } else native[id] = job
                    // 旧上传器会在 done 后清理文件。仍需网页端回执和标签，不能据此宣告同步成功。
                    if (done == 1 || other == null || images?.length() != types.length() ||
                        row.optString("modelName") != other.getJSONObject("item").optString("modelName") ||
                        job.getInt("coverIndex") != maxOf(0, other.getInt("coverIndex"))) issues.add(id)
                    if (done == 0) {
                        for (n in 0 until types.length()) {
                            val file = CabinetQueue.photo(context, key, n)
                            if (!file.isFile || file.length() !in 1L..MAX_PHOTO.toLong()) {
                                issues.add(id)
                                blobs.put(JSONObject.NULL)
                                continue
                            }
                            val digest = photo(file.readBytes())
                            blobs.put(digest)
                            val image = images?.optJSONObject(n)
                            if (image == null) photoCount++
                            if (image?.getString("blob") != digest || image.getString("type") != types.getString(n))
                                issues.add(id)
                        }
                    }
                    if (id !in issues) matched.add(id)
                }
            }
        }
    }

    fun commit(): Inventory {
        val pending = web.keys + native.keys
        val jobs = JSONObject()
        native.forEach { (id, job) -> jobs.put(id, job) }
        manifest.put("native", jobs).put("review", JSONArray(issues)).put("format", 1)
        val bytes = manifest.toString().toByteArray()
        val name = if (destination == null) "inventory.json" else legacyHash(manifest.toString()) + ".json"
        write(File(directory, name), bytes)
        return Inventory((saved - pending).size, pending.size, photoCount, matched.size, issues.size,
            manifest.has("journal") || manifest.has("previousJournal"),
            listOf("draft", "setDraft").count { !manifest.isNull(it) } + manifest.optInt("editDrafts"))
    }

    private companion object {
        const val MAX_PHOTO = 5 * 1024 * 1024
        val ITEM = Regex("om_[a-zA-Z0-9_-]{4,80}")
    }
}
