package com.lemo67.app

import android.os.Build
import android.content.ContextWrapper
import java.io.File
import androidx.room.Room
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import kotlinx.coroutines.runBlocking
import org.junit.*
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.json.JSONArray

class OfflineShelfTest {
    @get:Rule val ui = createEmptyComposeRule()
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val args get() = InstrumentationRegistry.getArguments()
    private val local = object : NativeApi() { override val base = "http://127.0.0.1:18724" }

    @Test fun atomicAndScoped() {
        val db = Room.inMemoryDatabaseBuilder(context, ShelfDatabase::class.java).build()
        try {
            val shelf = db.shelf()
            for (owner in listOf("first", "second")) {
                val rows = List(35) { n -> ShelfDatabase.Piece().also {
                    it.owner = owner; it.section = "owned_models"; it.itemId = "om_$n"; it.position = n
                } }
                val stamp = ShelfDatabase.Stamp().also { it.owner = owner; it.savedAt = 10 }
                shelf.replace(stamp, rows)
                // 模拟提交过程中的唯一键冲突，不能吞掉上次的完整快照。
                stamp.savedAt = 20
                assertTrue(runCatching { shelf.replace(stamp, listOf(rows.first(), rows.first())) }.isFailure)
                assertEquals(10L, shelf.stamp(owner).savedAt)
                assertEquals(35, shelf.count(owner, "owned_models"))
                val tail = shelf.page(owner, "owned_models", 24, 24)
                assertEquals(11, tail.size)
                assertTrue(tail.all { it.owner == owner })
            }
            assertEquals(0, shelf.count("another", "owned_models"))
        } finally { db.close() }
    }

    private fun lab(step: String) {
        assumeTrue(args.getString("phase2") == step)
        check(Build.PRODUCT.startsWith("sdk_") && context.packageName == "com.lemo67.app.debug" && !context.online())
    }

    private fun waitText(text: String) {
        ui.waitUntil(45000) { ui.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }
    }

    @Test fun accountsAndPhotos() {
        lab("login")
        val password = requireNotNull(args.getString("fixture"))
        val factory = ShelfModel.createApi
        ShelfModel.createApi = { local }
        try {
            ActivityScenario.launch(NativeActivity::class.java).use {
                fun login(name: String) {
                    waitText("登录乐模")
                    ui.onNodeWithText("登录乐模").performClick()
                    ui.onNodeWithTag("identity").performTextInput(name)
                    ui.onNodeWithTag("secret").performTextInput(password)
                    // 小屏输入密码后，软键盘可能将按钮挤出可见区域。
                    ui.onNodeWithText("登录").performScrollTo().assertIsDisplayed().assertIsEnabled().performClick()
                    waitText("已保存到本机")
                    waitText("刷新")
                }
                fun signOut() {
                    ui.onNodeWithText("我").performClick()
                    ui.onNodeWithText("退出并切换账号").performScrollTo().assertIsDisplayed().performClick()
                    waitText("已退出登录")
                    assertNull(SessionVault(context).restore())
                    assertNull(runBlocking { LegacyProbe.webAccount(context) })
                }
                login("shelftwo")
                ui.onNodeWithText("乙的独有藏品").assertIsDisplayed()
                val other = requireNotNull(SessionVault(context).restore())
                runBlocking {
                    LegacyProbe.transfer(context, other)
                    assertEquals(other.token, LegacyProbe.webAccount(context)?.token)
                }
                signOut()
                login("shelfone")
                ui.onNodeWithText("乙的独有藏品").assertDoesNotExist()
                val active = requireNotNull(SessionVault(context).restore())
                val repo = ShelfRepository(context, local)
                val all = repo.page(active.owner, "owned_models", 0)
                assertNotEquals(other.owner, active.owner)
                assertEquals(1, repo.page(other.owner, "owned_models", 0).total)
                assertEquals(62, all.total)
                assertEquals(24, all.rows.size)
                assertEquals(14, repo.page(active.owner, "owned_models", 48).rows.size)
                assertEquals(0, all.stamp!!.missing)
                val row = all.rows.first { row -> row.title == "赛道之星" }
                val photos = JSONArray(row.photos)
                assertEquals(2, photos.length())
                for (n in 0..1) assertNotNull(decodePhoto(repo.photo(active.owner, photos.getString(n)), 120))
                ui.onNodeWithText("赛道之星").performClick()
                ui.onNodeWithText("下一张").performScrollTo().assertIsDisplayed().assertIsEnabled().performClick()
                ui.onNodeWithText("2 / 2").assertIsDisplayed()
                ui.onNodeWithText("‹  返回展柜").performClick()
                ui.onNodeWithText("虚拟收藏").performClick()
                waitText("虚拟拼装")
                ui.onNodeWithText("收藏集").performClick()
                waitText("旅行纪念")
                ui.onNodeWithText("实体收藏").performClick()
                waitText("赛道之星")
                runBlocking {
                    val refreshed = local.refresh(active)
                    assertEquals(active.owner, refreshed.owner)
                    assertTrue(runCatching { local.password("shelffrozen", password) }.isFailure)
                }
            }
        } finally { ShelfModel.createApi = factory }
    }

    @Test fun restartDisconnected() {
        lab("offline")
        ActivityScenario.launch(NativeActivity::class.java).use { activity ->
            waitText("打开我的展柜")
            ui.onNodeWithText("打开我的展柜").performClick()
            waitText("赛道之星")
            ui.onNodeWithText("赛道之星").performClick()
            ui.onNodeWithText("下一张").performScrollTo().assertIsDisplayed().assertIsEnabled().performClick()
            waitText("2 / 2")
            // 回到前台会重新查询 Room。同一相册仍应停在当前照片。
            activity.moveToState(androidx.lifecycle.Lifecycle.State.STARTED)
            activity.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
            ui.waitForIdle()
            ui.onNodeWithText("2 / 2").assertIsDisplayed()
            ui.onNodeWithText("‹  返回展柜").performClick()
            ui.onNodeWithText("刷新").performClick()
            waitText("保留上次保存")
            ui.onNodeWithText("赛道之星").assertIsDisplayed()
            ui.onNodeWithText("乙的独有藏品").assertDoesNotExist()
        }
    }

    @Test fun interruptedPhotoSync() = runBlocking {
        lab("images")
        val active = local.password("shelfone", requireNotNull(args.getString("fixture")))
        val db = Room.inMemoryDatabaseBuilder(context, ShelfDatabase::class.java).build()
        val root = File(context.cacheDir, "isolated-shelf-" + System.nanoTime())
        val isolated = object : ContextWrapper(context) {
            override fun getNoBackupFilesDir() = root
        }
        try {
            val repo = ShelfRepository(isolated, local, db)
            // 目录事务刚提交就中断，不许显示“图片已全部保存”。
            val attempt = runCatching { repo.pull(active) { throw kotlinx.coroutines.CancellationException() } }
            assertTrue(attempt.exceptionOrNull() is kotlinx.coroutines.CancellationException)
            val catalog = repo.page(active.owner, "owned_models", 0)
            assertEquals(62, catalog.total)
            assertEquals(5, catalog.stamp!!.missing)
            repo.pull(active)
            assertEquals(0, db.shelf().stamp(active.owner).missing)
            val ids = listOf(catalog.rows[0].itemId, catalog.rows[1].itemId)
            assertEquals(2, repo.members(active.owner, ids).size)
            assertTrue(repo.members("another", ids).isEmpty())
            assertEquals(5, root.walk().count { it.isFile })
        } finally {
            db.close()
            root.deleteRecursively()
        }
    }

    @Test fun phoneAndAge() {
        lab("sms")
        val revision = org.json.JSONObject(context.assets.open("public/policies.json").bufferedReader().use {
            it.readText()
        }).getString("revision")
        val pending = local.phone("13800000000", "123456", revision)
        assertTrue(local.check(pending).getBoolean("required"))
        assertEquals("adult", local.check(pending, "adult").getString("band"))
        assertFalse(local.check(local.refresh(pending)).getBoolean("required"))
    }
}
