package com.lemo67.app

import android.app.ActivityManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import java.util.Locale

/** 品牌只用于提供设置搜索词，不用于推断手机的授权状态。 */
internal enum class StartupPath(val title: String, val keywords: String) {
    HUAWEI("华为", "应用启动管理"),
    HONOR("荣耀", "应用启动管理"),
    XIAOMI("小米 / Redmi", "自启动、应用智能省电"),
    OPPO("OPPO / 一加 / 真我", "自启动管理、应用耗电管理"),
    VIVO("vivo / iQOO", "自启动、后台耗电管理"),
    ANDROID("Android", "应用电池用量、后台运行")
}

internal fun startupPath(brand: String, maker: String): StartupPath {
    for (value in listOf(brand, maker)) when (value.trim().lowercase(Locale.ROOT)) {
        "honor" -> return StartupPath.HONOR
        "huawei" -> return StartupPath.HUAWEI
        "xiaomi", "redmi", "poco" -> return StartupPath.XIAOMI
        "oppo", "oneplus", "realme" -> return StartupPath.OPPO
        "vivo", "iqoo" -> return StartupPath.VIVO
    }
    return StartupPath.ANDROID
}

internal fun appInfo(context: Context) = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
    Uri.fromParts("package", context.packageName, null))

// 仅在本人点选时使用 Android 公开设置入口，不申请豁免，不依赖厂商私有组件。
internal fun showSettings(details: Intent, preferDetails: Boolean, launch: (Intent) -> Unit): Boolean {
    val settings = Intent(Settings.ACTION_SETTINGS)
    val choices = if (preferDetails) listOf(details, settings) else listOf(settings, details)
    return choices.any { intent ->
        try {
            launch(intent)
            true
        } catch (_: ActivityNotFoundException) { false }
        catch (_: SecurityException) { false }
    }
}

private data class BatteryStatus(val saving: Boolean?, val restricted: Boolean?)

private fun batteryStatus(context: Context) = BatteryStatus(
    runCatching { context.getSystemService(PowerManager::class.java)?.isPowerSaveMode }.getOrNull(),
    if (Build.VERSION.SDK_INT >= 28) runCatching {
        context.getSystemService(ActivityManager::class.java)?.isBackgroundRestricted
    }.getOrNull() else null
)

internal fun pendingSummary(owner: String?, jobs: List<ShelfDatabase.Change>): String {
    if (owner == null) return "登录后可在这里查看待同步数量。"
    val mine = jobs.filter { it.owner == owner && it.kind == "job" }
    val pending = mine.count { it.state in retryStates }
    val review = mine.size - pending
    return when {
        mine.isEmpty() -> "当前账号没有待同步的藏品。"
        review > 0 -> "待同步 $pending 件，另有 $review 件需返回展柜处理。"
        else -> "已保存在本机，待同步 $pending 件。"
    }
}

@Composable
internal fun GuideEntry(open: () -> Unit) {
    Action(Modifier.fillMaxWidth().heightIn(min = 52.dp)
        .background(Color.White, RoundedCornerShape(12.dp)), click = open) { color ->
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Label("后台同步设置", 16, color, true)
                Label("重启或锁屏后没有自动同步时查看", 13, muted)
            }
            Label("›", 18, color)
        }
    }
}

@Composable
private fun GuideStep(number: Int, text: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.sizeIn(minWidth = 24.dp, minHeight = 24.dp).background(soft, CircleShape),
            contentAlignment = Alignment.Center) { Label(number.toString(), 14, bold = true) }
        Label(text, 15)
    }
}

@Composable
internal fun BackgroundGuide(model: ShelfModel,
    path: StartupPath = startupPath(Build.BRAND, Build.MANUFACTURER), back: () -> Unit) {
    val context = LocalContext.current
    val manager = path == StartupPath.HUAWEI || path == StartupPath.HONOR
    var power by remember { mutableStateOf(batteryStatus(context)) }
    var cannotOpen by remember { mutableStateOf(false) }
    val lifecycle = (context as? NativeActivity)?.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) power = batteryStatus(context)
        }
        lifecycle?.addObserver(observer)
        onDispose { lifecycle?.removeObserver(observer) }
    }
    BackHandler(onBack = back)
    fun go(details: Boolean) {
        cannotOpen = !showSettings(appInfo(context), details) { context.startActivity(it) }
    }
    Column(Modifier.widthIn(max = 560.dp).fillMaxSize().padding(horizontal = 20.dp)) {
        Link("‹  返回", click = back)
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Label("后台同步设置", 24, bold = true)
            Column(Modifier.fillMaxWidth().background(soft, RoundedCornerShape(16.dp)).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Label(pendingSummary(model.account?.owner, model.jobs), 16, bold = true)
                Label("手机重启后先解锁并联网。若仍有待办，打开原账号展柜即可继续，无需重复入柜。草稿需手动提交。", 14)
            }
            Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(16.dp)).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Label(path.title + " · 设置方法", 17, bold = true)
                GuideStep(1, "在系统设置中搜索「" + path.keywords.replace("、", "」或「") + "」。")
                if (manager) {
                    GuideStep(2, "找到「乐模国际版」，关闭自动管理，选择手动管理。")
                    GuideStep(3, if (path == StartupPath.HUAWEI)
                        "先只开启「允许自启动」。若重启后仍未同步，再检查关联启动和后台活动。"
                        else "检查是否允许自启动和后台活动。选项名称因系统版本而异。")
                } else {
                    GuideStep(2, "找到「乐模国际版」，检查是否允许自启动和后台运行。")
                    GuideStep(3, "如果应用电池用量被设为受限，可改为允许后台使用。选项名称因系统版本而异。")
                }
                Label("只调整本应用即可。允许后台运行可能增加耗电。保持原设置也能离线保存。", 13, muted)
                Primary(if (manager) "打开系统设置" else "打开应用信息", true) { go(!manager) }
                Link(if (manager) "打开应用信息" else "打开系统设置") { go(manager) }
                if (cannotOpen) Label("无法打开设置，请在手机的设置里按上方步骤查找。", 14)
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Label("系统状态", 16, bold = true)
                Label(when (power.saving) {
                    true -> "省电模式已开启，同步可能延后。"
                    false -> "省电模式未开启。"
                    null -> "无法读取省电模式。"
                }, 14)
                Label(when (power.restricted) {
                    true -> "Android 已限制本应用在后台运行。"
                    false -> "Android 未报告后台限制。"
                    null -> "无法读取 Android 后台限制。"
                }, 14)
                Label("厂商的启动开关需在系统设置中手动核对。", 14, muted)
            }
        }
    }
}
