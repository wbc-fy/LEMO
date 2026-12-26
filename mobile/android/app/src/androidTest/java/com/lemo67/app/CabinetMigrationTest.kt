package com.lemo67.app

import android.content.Context
import android.content.ContextWrapper
import android.database.sqlite.SQLiteDatabase
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class CabinetMigrationTest {
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val owner = "aaaaaaaaaaaaaaa"

    @Test fun emptyAndUnconfirmedUploads() = runBlocking {
        val root = File(context.cacheDir, "native-test-" + System.nanoTime())
        val isolated = object : ContextWrapper(context) {
            override fun getCacheDir() = root
            override fun getFilesDir() = root
            override fun getDatabasePath(name: String) = File(root, name)
        }
        suspend fun run(): Inventory {
            val data = JSONObject().put("owner", owner).put("added", JSONArray()).put("tasks", JSONArray())
            val archive = CabinetArchive(isolated, data)
            archive.importWeb { error("没有网页照片") }
            archive.importNative()
            return archive.commit()
        }
        try {
            assertEquals(Inventory(0, 0, 0, 0, 0, false, 0), run())
            val path = isolated.getDatabasePath("cabinet-outbox.db")
            assertFalse(path.exists())
            SQLiteDatabase.openOrCreateDatabase(path, null).use { db ->
                db.version = 1
                db.execSQL("CREATE TABLE jobs (id TEXT PRIMARY KEY, owner TEXT, payload TEXT, done INTEGER)")
                for (done in 0..1) {
                    val id = "om_only$done"
                    val row = JSONObject().put("ownerId", owner).put("legacyId", id)
                    val payload = JSONObject().put("row", row).put("types", JSONArray().put("image/png"))
                    db.execSQL("INSERT INTO jobs VALUES (?,?,?,?)",
                        arrayOf(owner + "_" + id, owner, payload.toString(), done))
                }
            }
            CabinetQueue.photo(isolated, owner + "_om_only0", 0).writeBytes(LegacySeedTest.sample(0))
            assertEquals(Inventory(0, 2, 1, 0, 2, false, 0), run())
        } finally {
            root.deleteRecursively()
        }
    }

    /** 旧 APK 写样本、adb install -r 后运行，不能用全新安装冒充覆盖升级。 */
    @Test fun verifyAfterUpgrade() = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("phase1") == "verify")
        val expected = Inventory(1, 2, 9, 1, 0, true, 1)
        val directory = File(context.cacheDir, "cabinet-preview/$owner")
        repeat(2) {
            assertEquals(expected, LegacyProbe.inspect(context))
            val raw = File(directory, "inventory.json").readText()
            assertFalse(raw.contains("fixture-never-transfer"))
            assertFalse(raw.contains("unowned-never-transfer"))
            assertFalse(raw.contains("bbbbbbbbbbbbbbb"))
            val json = JSONObject(raw)
            assertEquals(7, json.getJSONObject("journal").getInt("version"))
            assertTrue(json.getJSONObject("journal").getBoolean("dirty"))
            assertEquals("草稿", json.getJSONObject("draft").getString("name"))
            val job = json.getJSONArray("tasks").getJSONObject(0)
            assertEquals("part1", job.getJSONArray("parts").getString(0))
            assertEquals("试装备注", job.getString("modNote"))
            assertEquals(3, job.getInt("coverIndex"))
            val images = job.getJSONArray("images")
            assertEquals(9, directory.listFiles()!!.count { it.extension == "bin" })
            repeat(9) { n ->
                val bytes = LegacySeedTest.sample(n)
                val ref = images.getJSONObject(n).getString("blob")
                val file = File(directory, "$ref.bin")
                assertArrayEquals(bytes, file.readBytes())
                val bitmap = android.graphics.BitmapFactory.decodeFile(file.path)
                assertEquals(256, bitmap.width)
                assertEquals(192, bitmap.height)
                bitmap.recycle()
                assertArrayEquals(bytes, CabinetQueue.photo(context, owner + "_om_test1", n).readBytes())
            }
        }
    }

    @Test fun interruptedImportAndMismatchedQueue() = runBlocking {
        val root = File(context.cacheDir, "archive-test-" + System.nanoTime())
        val isolated = object : ContextWrapper(context) {
            override fun getCacheDir() = root
            override fun getFilesDir() = root
            override fun getDatabasePath(name: String) = File(root, name)
        }
        val directory = File(root, "cabinet-preview/$owner")
        fun sample(): CabinetArchive {
            val item = JSONObject().put("ownerId", owner).put("id", "om_test1")
            val photos = JSONArray()
            repeat(2) { photos.put(JSONObject().put("size", 3).put("type", "image/jpeg")) }
            val job = JSONObject().put("item", item).put("coverIndex", 1).put("images", photos)
            return CabinetArchive(isolated, JSONObject().put("owner", owner)
                .put("added", JSONArray()).put("tasks", JSONArray().put(job)))
        }
        try {
            var number = 0
            val partial = sample()
            try {
                partial.importWeb {
                    if (number++ > 0) throw java.io.IOException("模拟中断")
                    byteArrayOf(1, 2, 3)
                }
                fail("部分导入不能提交")
            } catch (_: java.io.IOException) { /* 重试时应复用第一张照片 */ }
            assertFalse(File(directory, "inventory.json").exists())
            val first = directory.listFiles()!!.single()
            val stamp = first.lastModified()
            val key = owner + "_om_test1"
            val payload = JSONObject().put("row", JSONObject().put("ownerId", owner).put("legacyId", "om_test1"))
                .put("types", JSONArray().put("image/jpeg").put("image/jpeg")).put("coverIndex", 1)
            SQLiteDatabase.openOrCreateDatabase(isolated.getDatabasePath("cabinet-outbox.db"), null).use {
                it.version = 1
                it.execSQL("CREATE TABLE jobs (id TEXT PRIMARY KEY, owner TEXT, payload TEXT, done INTEGER DEFAULT 0)")
                it.execSQL("INSERT INTO jobs(id,owner,payload) VALUES (?,?,?)",
                    arrayOf(key, owner, payload.toString()))
            }
            // 同样大小、内容不同，另一张缺失。两个问题应归于同一项，不应覆盖原件。
            CabinetQueue.photo(isolated, key, 0).writeBytes(byteArrayOf(3, 2, 1))
            val retry = sample()
            retry.importWeb { byteArrayOf(1, 2, 3) }
            retry.importNative()
            assertEquals(Inventory(0, 1, 2, 0, 1, false, 0), retry.commit())
            assertEquals(stamp, first.lastModified())
            assertArrayEquals(byteArrayOf(3, 2, 1), CabinetQueue.photo(isolated, key, 0).readBytes())
            assertFalse(CabinetQueue.photo(isolated, key, 1).exists())
        } finally {
            root.deleteRecursively()
        }
    }
}
