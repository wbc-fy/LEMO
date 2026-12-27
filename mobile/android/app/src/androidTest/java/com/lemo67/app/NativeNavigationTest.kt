package com.lemo67.app

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class NativeNavigationTest {
    @get:Rule val screen = createAndroidComposeRule<NativeActivity>()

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
