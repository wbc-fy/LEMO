package com.lemo67.app

import android.content.Context
import android.os.Build
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.room.Room
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.*
import androidx.work.testing.WorkManagerTestInitHelper
import java.io.IOException
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.*
import org.junit.Assert.*
import org.junit.Assume.assumeTrue

/** 由 check-native-shelf 控制断网、进程退出和本地后端，禁止在个人设备或正式环境执行。 */
class ShelfWriteTest {
    @get:Rule val ui = createEmptyComposeRule()
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val args get() = InstrumentationRegistry.getArguments()
    private val vault get() = SessionVault(context)
    private val table = "/api/collections/owned_models/records"
    private var uploads = 0
    private var dropResponse = true
    private val api = object : NativeApi() {
        override val base = "http://127.0.0.1:18724"
        override fun patch(path: String, token: String, body: JSONObject?, album: List<UploadImage>?): JSONObject {
            val response = super.patch(path, token, body, album)
            if (album != null) {
                uploads++
                if (dropResponse) {
                    dropResponse = false
                    throw IOException("模拟照片已写入但未收到回执")
                }
            }
            return response
        }
    }

    private fun lab(step: String) {
        assumeTrue(args.getString("phase2") == step)
        check(Build.PRODUCT.startsWith("sdk_") && context.packageName == "com.lemo67.app.debug" && !context.online())
    }

    @Test fun migrateSnapshot() {
        val name = "shelf-v1-" + nonce()
        try {
            context.openOrCreateDatabase(name, Context.MODE_PRIVATE, null).use { db ->
                db.execSQL("CREATE TABLE pieces(owner TEXT NOT NULL,section TEXT NOT NULL,itemId TEXT NOT NULL," +
                    "title TEXT NOT NULL,detail TEXT NOT NULL,photos TEXT NOT NULL,position INTEGER NOT NULL," +
                    "PRIMARY KEY(owner,section,itemId))")
                db.execSQL("CREATE INDEX index_pieces_owner_section_position ON pieces(owner,section,position)")
                db.execSQL("CREATE TABLE stamps(owner TEXT NOT NULL PRIMARY KEY,savedAt INTEGER NOT NULL,missing INTEGER NOT NULL)")
                db.execSQL("INSERT INTO pieces VALUES('owner','owned_models','om_test','旧藏品','{}','[]',0)")
                db.execSQL("INSERT INTO stamps VALUES('owner',123,0)")
                db.version = 1
            }
            val migrated = Room.databaseBuilder(context, ShelfDatabase::class.java, name)
                .addMigrations(ShelfDatabase.FROM_ONE).build()
            try {
                val dao = migrated.shelf()
                assertEquals(123L, dao.stamp("owner").savedAt)
                assertEquals("旧藏品", dao.page("owner", "owned_models", 1, 0).single().title)
                assertTrue(dao.changes("owner", "draft").isEmpty())
            } finally { migrated.close() }
        } finally { context.deleteDatabase(name) }
    }

    @Test fun prepareLocalDraft() {
        lab("prepare")
        val password = requireNotNull(args.getString("fixture"))
        val account = api.password("shelfwriter", password)
        val other = api.password("shelftwo", password)
        assertFalse(api.check(account).getBoolean("required"))
        vault.save(account)
        val repo = ShelfRepository(context, api)
        val frames = List(9) { i -> repo.importPicture(account.owner) { LegacySeedTest.sample(i).inputStream() } }
        val draft = ShelfForm.new(account.owner).copy(name = "原生九图", frames = frames, cover = 6,
            price = "128.5", note = "离线草稿", craft = "水性漆上色", mod = "手工改件")
        repo.dao.write(draft.change(true))
        assertTrue(repo.dao.changes(other.owner, "draft").isEmpty())
        assertTrue(repo.dao.changes(account.owner, "job").isEmpty())
        assertEquals(0, repo.dao.count(account.owner, "owned_models"))
        assertNotNull(draft.copy(frames = frames + frames.first()).validate())
    }

    private fun click(title: String) {
        ui.waitUntil(18000) { ui.onAllNodesWithText(title).fetchSemanticsNodes().isNotEmpty() }
        ui.onNodeWithText(title).performClick()
    }

    @Test fun editDisconnected() {
        lab("draft")
        val owner = requireNotNull(vault.restore()).owner
        val repo = ShelfRepository(context, api)
        val dao = repo.dao
        val draft = ShelfForm.resume(dao.changes(owner, "draft").single())
        assertEquals(6, draft.cover)
        assertTrue(draft.frames.all { repo.photo(owner, it.key).length() > 0 })
        val factory = ShelfModel.createApi
        ShelfModel.createApi = { api }
        try {
            ActivityScenario.launch(NativeActivity::class.java).use {
                click("打开我的展柜")
                click("草稿 1")
                click("继续编辑")
                ui.onNodeWithText("9 / 9").assertExists()
                click("保存到展柜")
                click("原生九图")
                click("编辑藏品")
                ui.onNodeWithTag("藏品名称").performTextReplacement("重启后已编辑")
                click("保存到展柜")
                click("已存本机 · 后台同步设置 ›")
                ui.onNodeWithText("已保存在本机，待同步 1 件。").assertIsDisplayed()
                click("‹  返回")
                click("重启后已编辑")
                ui.onNodeWithText("待联网同步").assertExists()
            }
        } finally { ShelfModel.createApi = factory }
        val job = dao.changes(owner, "job").single()
        val restored = ShelfForm.resume(job)
        assertEquals("重启后已编辑", restored.name)
        assertEquals(draft.frames, restored.frames)
        assertEquals(6, restored.cover)
        assertEquals(1, dao.count(owner, "owned_models"))
        assertTrue(dao.changes(owner, "draft").isEmpty())
        assertTrue(dao.changes("another", "job").isEmpty())
        val work = WorkManager.getInstance(context).getWorkInfosForUniqueWork("shelf-$owner").get()
        assertTrue(work.any { it.state == WorkInfo.State.ENQUEUED })
    }

    @Test fun reconnectAndRetry() {
        lab("resume")
        val account = requireNotNull(vault.restore())
        val repo = ShelfRepository(context, api)
        val dao = repo.dao
        val owner = account.owner
        val job = dao.changes(owner, "job").single()
        val newer = ShelfForm.resume(job).copy(name = "未提交的新草稿").change(true)
        dao.write(newer)
        fun drain() = runBlocking { ShelfSync(context, repo, api, account) { true }.drain() }
        fun list() = api.json(table, account.token).getJSONArray("items")
        val factory = ShelfModel.createApi
        ShelfModel.createApi = { api }
        try {
            // 提交后已切号时，即使网络条件满足，也不能用另一账号的会话上传原账号待办。
            val other = api.password("shelftwo", requireNotNull(args.getString("fixture")))
            vault.save(other)
            WorkManagerTestInitHelper.initializeTestWorkManager(context)
            val manager = WorkManager.getInstance(context)
            fun connect() {
                scheduleShelf(context, owner)
                val id = manager.getWorkInfosForUniqueWork("shelf-$owner").get()
                    .single { it.state == WorkInfo.State.ENQUEUED }.id
                requireNotNull(WorkManagerTestInitHelper.getTestDriver(context)).setAllConstraintsMet(id)
                ui.waitUntil(30000) { manager.getWorkInfoById(id).get()!!.state.isFinished }
                assertEquals(WorkInfo.State.SUCCEEDED, manager.getWorkInfoById(id).get()!!.state)
            }
            connect()
            assertEquals(0, list().length())
            assertEquals("queued", dao.change(owner, job.itemId, "job").state)
            assertTrue(dao.changes(other.owner, "job").isEmpty())
            assertTrue(dao.changes(other.owner, "draft").isEmpty())
            vault.save(account)
            val retry = drain()
            assertEquals("retry", dao.change(owner, job.itemId, "job").state)
            assertTrue(retry)
            val names = photoNames(list().getJSONObject(0))
            assertEquals(9, names.size)
            connect()
            assertEquals(1, uploads)
            assertTrue(dao.changes(owner, "job").isEmpty())
            assertEquals(newer.version, dao.change(owner, job.itemId, "draft").version)
            assertFalse(drain())
            assertEquals(1, list().length())
            val row = list().getJSONObject(0)
            assertEquals(names, photoNames(row))
            assertEquals(names[6], row.getJSONObject("cover").getString("photo"))
            assertEquals("重启后已编辑", row.getString("modelName"))
            assertEquals("离线草稿", row.getString("note"))
            assertEquals("水性漆上色", row.getString("craftNote"))
            assertFalse(row.getBoolean("isPublic"))
            assertEquals(1, api.json("/api/collections/owned_model_parts/records", account.token).getInt("totalItems"))
            val revised = ShelfForm.resume(newer).forSubmit(dao)
            assertFalse(revised.isNew)
            assertEquals(names, revised.frames.map { it.remote })
            assertEquals("未提交的新草稿", revised.name)
            runBlocking { repo.pull(account) }
            assertEquals(revised.displayKeys, org.json.JSONArray(dao.remote(owner, job.itemId).photos).strings())
            val edit = ShelfForm.edit(dao.remote(owner, job.itemId))
            assertEquals(6, edit.cover)
            assertEquals("手工改件", edit.mod)
            val replacement = edit.copy(mod = "更新改件", note = "断网编辑", frames = edit.frames.reversed(), cover = 2)
            dao.write(replacement.change(false))
            assertFalse(drain())
            assertTrue(dao.changes(owner, "job").isEmpty())
            val changed = list().getJSONObject(0)
            assertEquals("断网编辑", changed.getString("note"))
            assertEquals(photoNames(changed)[2], changed.getJSONObject("cover").getString("photo"))
            fun notes() = api.json("/api/collections/owned_model_parts/records", account.token).getJSONArray("items")
            assertEquals(1, notes().length())
            assertEquals("更新改件", notes().getJSONObject(0).getString("note"))
            dao.write(ShelfForm.edit(dao.remote(owner, job.itemId)).copy(mod = "").change(false))
            assertFalse(drain())
            assertEquals(0, notes().length())
            dao.write(edit.copy(note = "过时的改动").change(false))
            assertFalse(drain())
            assertEquals("conflict", dao.change(owner, job.itemId, "job").state)
            assertEquals("断网编辑", list().getJSONObject(0).getString("note"))

            // 再模拟一次回执丢失。另一端只换第 3 张封面，手机仍想选第 7 张。
            val current = ShelfForm.edit(dao.remote(owner, job.itemId))
            val next = current.copy(frames = current.frames.reversed(), cover = 6).change(false)
            dao.write(next)
            dropResponse = true
            assertTrue(drain())
            val uploaded = list().getJSONObject(0)
            val order = photoNames(uploaded)
            val otherCover = uploaded.getJSONObject("cover").put("photo", order[2])
            api.patch("$table/${uploaded.getString("id")}", account.token, JSONObject().put("cover", otherCover))
            val sent = uploads
            assertFalse(drain())
            val conflict = dao.change(owner, job.itemId, "job")
            assertEquals("conflict", conflict.state)
            assertEquals(6, ShelfForm.resume(conflict).cover)
            assertEquals(sent, uploads)
            val latest = list().getJSONObject(0)
            assertEquals(order, photoNames(latest))
            assertEquals(order[2], latest.getJSONObject("cover").getString("photo"))
            assertEquals(newer.version, dao.change(owner, job.itemId, "draft").version)
            val minimal = ShelfForm.new(owner).copy(name = "纯文字入柜")
            dao.write(minimal.change(false))
            assertFalse(drain())
            assertEquals("纯文字入柜", dao.remote(owner, minimal.id).title)
            assertEquals(2, list().length())
        } finally {
            ShelfModel.createApi = factory
            vault.clear()
        }
    }
}
