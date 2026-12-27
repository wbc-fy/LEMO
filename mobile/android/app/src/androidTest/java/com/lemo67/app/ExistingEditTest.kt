package com.lemo67.app

import android.os.Build
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.*
import org.junit.Assert.*
import java.io.IOException

/** 只编辑后端预先存在的样本。断网步骤由外部脚本断开反向转发并在步骤之间强停。 */
class ExistingEditTest {
    @get:Rule val ui = createEmptyComposeRule()
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val args get() = InstrumentationRegistry.getArguments()
    private val vault get() = SessionVault(context)
    private var uploads = 0
    private var covers = 0
    private val api = object : NativeApi() {
        override val base = "http://127.0.0.1:18724"
        override fun patch(path: String, token: String, body: JSONObject?, album: List<UploadImage>?): JSONObject {
            if (album != null) uploads++
            if (body?.has("cover") == true && ++covers == 1) throw IOException("封面请求中断")
            return super.patch(path, token, body, album)
        }
    }
    private val repo get() = ShelfRepository(context, api)
    private val dao get() = repo.dao

    private fun lab(step: String) {
        Assume.assumeTrue(args.getString("phase2") == step)
        check(Build.PRODUCT.startsWith("sdk_") && context.packageName == "com.lemo67.app.debug" && !context.online())
    }

    private fun login(handle: String) = api.password(handle, requireNotNull(args.getString("fixture"))).also {
        check(!api.check(it).getBoolean("required"))
        vault.save(it)
    }

    private fun waitText(label: String) {
        ui.waitUntil(18000) { ui.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun click(label: String) {
        waitText(label)
        ui.onNodeWithText(label).performClick()
    }

    private fun screen(block: (ActivityScenario<NativeActivity>) -> Unit) {
        val factory = ShelfModel.createApi
        ShelfModel.createApi = { api }
        try {
            ActivityScenario.launch(NativeActivity::class.java).use {
                click("打开我的展柜")
                block(it)
            }
        } finally { ShelfModel.createApi = factory }
    }

    @Test fun syncExisting() {
        lab("existing")
        val a = login("shelfeditor")
        runBlocking { repo.pull(a) }
        assertEquals("原有藏品", dao.remote(a.owner, "om_existing").title)
    }

    @Test fun saveExistingOffline() {
        lab("edit")
        val owner = requireNotNull(vault.restore()).owner
        val photos = List(9) { i -> repo.importPicture(owner) { LegacySeedTest.sample(i + 10).inputStream() } }
        screen { activity ->
            click("原有藏品")
            click("编辑藏品")
            ui.onNodeWithTag("藏品名称").performTextReplacement("离线编辑九图")
            activity.onActivity {
                val model = ViewModelProvider(it)[ShelfModel::class.java]
                val form = requireNotNull(model.form)
                assertFalse(form.isNew)
                model.change(form.copy(note = "只改已有藏品", frames = photos))
            }
            // 照片位于横向滚动区。先把外层表单滚到相册下方，再横向滚到第七张。
            ui.onNodeWithText("设为封面").performScrollTo().assertIsDisplayed()
            ui.onNodeWithContentDescription("照片7").performScrollTo().assertIsDisplayed().performClick()
            ui.onNodeWithText("设为封面").performScrollTo().assertIsDisplayed().assertIsEnabled().performClick()
            ui.waitForIdle()
            activity.onActivity {
                assertEquals(6, requireNotNull(ViewModelProvider(it)[ShelfModel::class.java].form).cover)
            }
            click("存草稿")
            waitText("草稿 1")
        }
        val draft = ShelfForm.resume(dao.changes(owner, "draft").single())
        assertEquals("om_existing", draft.id)
        assertEquals(6, draft.cover)
        assertEquals(photos, draft.frames)
        assertTrue(dao.changes(owner, "job").isEmpty())
    }

    @Test fun switchAndReturn() {
        lab("switch")
        val a = requireNotNull(vault.restore())
        val b = login("shelftwo")
        assertNotEquals(a.owner, b.owner)
        assertTrue(dao.changes(b.owner, "draft").isEmpty())
        screen {
            click("草稿")
            waitText("还没有草稿")
            ui.onNodeWithText("离线编辑九图").assertDoesNotExist()
        }
        assertEquals(a.owner, login("shelfeditor").owner)
    }

    @Test fun restoreAndSubmit() {
        lab("restore")
        val owner = requireNotNull(vault.restore()).owner
        screen { activity ->
            click("草稿 1")
            click("继续编辑")
            waitText("9 / 9")
            activity.onActivity {
                val form = requireNotNull(ViewModelProvider(it)[ShelfModel::class.java].form)
                assertEquals(6, form.cover)
                assertEquals("只改已有藏品", form.note)
                assertEquals("离线编辑九图", form.name)
                assertFalse(form.isNew)
            }
            click("保存修改")
            waitText("待联网同步")
        }
        assertEquals(1, dao.count(owner, "owned_models"))
        assertTrue(dao.changes(owner, "draft").isEmpty())
    }

    @Test fun finishCoverOnly() {
        lab("cover")
        val account = requireNotNull(vault.restore())
        val owner = account.owner
        val pending = ShelfForm.resume(dao.changes(owner, "job").single())
        val id = pending.original.getString("id")
        fun remote(): JSONObject {
            val list = api.json("/api/collections/owned_models/records", account.token)
            assertEquals(1, list.getInt("totalItems"))
            return list.getJSONArray("items").getJSONObject(0).also { assertEquals(id, it.getString("id")) }
        }
        fun drain() = runBlocking { ShelfSync(context, repo, api, account) { true }.drain() }
        try {
            assertEquals("原有藏品", remote().getString("modelName"))
            assertTrue(drain())
            val job = dao.changes(owner, "job").single()
            assertEquals("photos", JSONObject(job.receipt).getString("stage"))
            val order = photoNames(remote())
            assertEquals(9, order.distinct().size)
            assertFalse(drain())
            assertFalse(drain())
            assertEquals(1, uploads)
            assertEquals(2, covers)
            assertTrue(dao.changes(owner, "job").isEmpty())
            val saved = remote()
            assertEquals("离线编辑九图", saved.getString("modelName"))
            assertEquals("只改已有藏品", saved.getString("note"))
            assertEquals(order, photoNames(saved))
            assertEquals(order[6], saved.getJSONObject("cover").getString("photo"))
            val hashes = order.mapIndexed { i, name ->
                val file = api.photo("/api/files/owned_models/$id/$name", account.token)
                assertArrayEquals(repo.photo(owner, pending.frames[i].key).readBytes(), file)
                file.contentHashCode()
            }
            assertEquals(9, hashes.distinct().size)
        } finally { vault.clear() }
    }
}
