package com.lemo67.app

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.junit.Rule
import org.junit.Test

class NativeNavigationTest {
    @get:Rule val screen = createAndroidComposeRule<NativeActivity>()

    @Test fun nativeTabsWorkWithoutSite() {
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
            "展柜" to "查看完整展柜", "首页" to "浏览社区"
        )) {
            screen.onNodeWithText(tab).performClick()
            screen.onNodeWithText(item).assertIsDisplayed()
        }
    }

    @Test fun offlineLinkStaysInNativeApp() {
        org.junit.Assume.assumeTrue(
            androidx.test.platform.app.InstrumentationRegistry.getArguments().getString("phase1") == "verify"
        )
        screen.onNodeWithText("浏览社区").performClick()
        screen.onNodeWithText("当前离线", substring = true).assertIsDisplayed()
        screen.onNodeWithText("查看迁移检查").performClick()
        screen.onNodeWithText("开始检查").assertIsDisplayed()
    }
}
