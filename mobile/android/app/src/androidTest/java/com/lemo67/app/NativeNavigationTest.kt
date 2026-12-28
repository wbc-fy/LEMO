package com.lemo67.app

import androidx.compose.ui.geometry.Offset
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class NativeNavigationTest {
    @get:Rule val screen = createAndroidComposeRule<NativeActivity>()

    @Test fun huaweiGuideInstructions() {
        val activity = screen.activity
        screen.runOnUiThread {
            val model = androidx.lifecycle.ViewModelProvider(activity)[ShelfModel::class.java]
            activity.setContent {
                Box(Modifier.fillMaxSize().background(colorResource(R.color.lemo_bg_page)).safeDrawingPadding(),
                    contentAlignment = androidx.compose.ui.Alignment.TopCenter) {
                    BackgroundGuide(model, StartupPath.HUAWEI) {}
                }
            }
        }
        screen.onNodeWithText("华为 · 设置方法").assertIsDisplayed()
        screen.onNodeWithText("先只开启「允许自启动」", substring = true).performScrollTo().assertIsDisplayed()
        screen.onNodeWithText("打开系统设置").performScrollTo().assertIsDisplayed()
        // 仅隔离模拟器的未登录合成页面可按需留样，不包含系统窗口。
        if (android.os.Build.VERSION.SDK_INT >= 26 && android.os.Build.PRODUCT.startsWith("sdk_") &&
            androidx.test.platform.app.InstrumentationRegistry.getArguments().getString("guidePreview") == "true") {
            screen.onNodeWithText("登录后可在这里查看待同步数量。").assertExists()
            val image = screen.onRoot().captureToImage().asAndroidBitmap()
            java.io.File(activity.cacheDir, "background-guide.png").outputStream().use {
                assertTrue(image.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it))
            }
        }
    }

    @Test fun backgroundGuideReturnsToOriginalPosition() {
        screen.onNodeWithText("我").performClick()
        val entry = screen.onNodeWithText("后台同步设置")
        entry.performScrollTo().assertIsDisplayed()
        val top = entry.fetchSemanticsNode().boundsInRoot.top
        entry.performTouchInput {
            down(center)
            moveBy(Offset(-width * 2f, 0f))
            up()
        }
        screen.onNodeWithText("个人中心").assertExists()
        entry.performClick()
        screen.onNodeWithText("登录后可在这里查看待同步数量。").assertIsDisplayed()
        for (label in listOf("打开系统设置", "打开应用信息", "系统状态")) {
            screen.onNodeWithText(label).performScrollTo().assertIsDisplayed()
        }
        screen.onNodeWithText("‹  返回").performClick()
        entry.assertIsDisplayed()
        assertEquals(top, entry.fetchSemanticsNode().boundsInRoot.top, 1f)
        entry.performTouchInput { longClick() }
        screen.onNodeWithText("‹  返回").assertIsDisplayed()
        screen.runOnUiThread { screen.activity.onBackPressedDispatcher.onBackPressed() }
        screen.onNodeWithText("个人中心").assertExists()
        entry.assertIsDisplayed()
    }

    @Test fun settingsFallbackAndBrandHints() {
        assertEquals(StartupPath.HUAWEI, startupPath("Huawei", "other"))
        assertEquals(StartupPath.HONOR, startupPath("HONOR", "HUAWEI"))
        assertEquals(StartupPath.XIAOMI, startupPath("Redmi", "Xiaomi"))
        assertEquals(StartupPath.OPPO, startupPath("OnePlus", "unknown"))
        assertEquals(StartupPath.VIVO, startupPath("other", "vivo"))
        assertEquals(StartupPath.ANDROID, startupPath("other", "unknown"))
        val details = appInfo(screen.activity)
        assertEquals("package:" + screen.activity.packageName, details.dataString)
        val attempted = mutableListOf<String?>()
        // 注入启动器，不跳出测试应用，不更改设备设置。
        assertTrue(showSettings(details, true) {
            attempted.add(it.action)
            if (it === details) throw android.content.ActivityNotFoundException()
        })
        assertEquals(listOf(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            android.provider.Settings.ACTION_SETTINGS), attempted)
        assertFalse(showSettings(details, false) { throw SecurityException() })
    }

    @Test fun guideCountsOnlyActiveOwnersSubmittedItems() {
        fun item(owner: String, status: String, type: String = "job") = ShelfDatabase.Change().also {
            it.owner = owner
            it.state = status
            it.kind = type
        }
        val jobs = listOf(item("a", "queued"), item("a", "retry"), item("a", "conflict"),
            item("a", "queued", "draft"), item("b", "working"))
        assertEquals("待同步 2 件，另有 1 件需返回展柜处理。", pendingSummary("a", jobs))
        assertEquals("已保存在本机，待同步 1 件。", pendingSummary("b", jobs))
        assertEquals("当前账号没有待同步的藏品。", pendingSummary("other", jobs))
        assertEquals("登录后可在这里查看待同步数量。", pendingSummary(null, jobs))
    }

    @Test fun onlyExplicitCommunityHandoff() {
        val notice = JSONObject().put("origin", "https://lemo67.net")
        val status = JSONObject().put("notice", notice).put("reason", "").put("revision", "a".repeat(64))
        assertTrue(communityAllowed(status, false))
        assertFalse(communityAllowed(status, true))
        assertFalse(communityAllowed(status.put("reason", "禁止"), false))
        status.put("reason", "")
        for (fake in listOf("https://lemo67.com", "https://lemo67.net.other", "http://lemo67.net")) {
            notice.put("origin", fake)
            assertFalse(communityAllowed(status, false))
        }
        status.remove("notice")
        assertTrue(communityAllowed(status.put("active", true), true))
        assertFalse(communityAllowed(status, false))
        assertFalse(communityAllowed(status.put("active", false), true))
        for (manage in listOf(false, true)) {
            val intent = communityIntent(manage)
            assertEquals("https://lemo67.com/community" + (if (manage) "?manage=1" else ""), intent.dataString)
            assertNull(intent.extras)
            assertNull(intent.clipData)
        }
    }

    @Test fun nativeTabsWorkWithoutSite() {
        screen.onNodeWithText("乐模国际版").assertIsDisplayed()
        screen.onNodeWithText("消息中心").assertDoesNotExist()
        screen.onNodeWithText("浏览社区").assertDoesNotExist()
        screen.onNodeWithText("切换到国内版").assertDoesNotExist()
        screen.onNodeWithText("查看迁移检查").performClick()
        screen.onNodeWithText("开始检查").assertIsDisplayed()
        screen.onNodeWithText("探索").performTouchInput {
            down(center)
            moveBy(Offset(0f, -height * 2f))
            up()
        }
        screen.onNodeWithText("开始检查").assertIsDisplayed()
        for ((tab, item) in listOf(
            "探索" to "模型资料库", "发布" to "投稿与草稿", "我" to "账号与设置",
            "展柜" to "查看完整展柜", "首页" to "国际社区"
        )) {
            screen.onNodeWithText(tab).performClick()
            screen.onNodeWithText(item).performScrollTo().assertIsDisplayed()
        }
    }

    @Test fun offlineLinkStaysInNativeApp() {
        org.junit.Assume.assumeTrue(
            androidx.test.platform.app.InstrumentationRegistry.getArguments().getString("phase1") == "verify"
        )
        screen.onNodeWithText("搜索作品").performScrollTo().performClick()
        screen.onNodeWithText("当前离线", substring = true).performScrollTo().assertIsDisplayed()
        screen.onNodeWithText("查看迁移检查").performScrollTo().performClick()
        screen.onNodeWithText("开始检查").assertIsDisplayed()
    }
}
