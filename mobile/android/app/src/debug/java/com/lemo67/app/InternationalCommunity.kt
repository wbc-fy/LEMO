package com.lemo67.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject

internal fun communityAllowed(status: JSONObject, manage: Boolean): Boolean {
    // 停止接收新用户后，仍允许已有授权的用户进入管理页撤回。
    if (manage) return status.opt("active") == true
    val revision = status.opt("revision") as? String ?: return false
    return status.optJSONObject("notice")?.opt("origin") == "https://lemo67.net" &&
        status.opt("reason") == "" && revision.matches(Regex("[a-f0-9]{64}"))
}

/** 浏览器独立登录，避免携带展柜 WebView 的插件、登录凭据与本地存储。 */
internal fun communityIntent(manage: Boolean): Intent = Intent(Intent.ACTION_VIEW, Uri.parse(
    if (manage) "https://lemo67.com/community?manage=1" else "https://lemo67.com/community"
)).addCategory(Intent.CATEGORY_BROWSABLE)

@Composable
internal fun InternationalCommunity(model: ShelfModel, manage: Boolean, signIn: () -> Unit) {
    val activity = LocalContext.current as? NativeActivity ?: return
    val account = model.account
    if (manage && account == null) return
    val scope = rememberCoroutineScope()
    var checking by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    Column {
        Label(if (manage) "国际社区授权" else "国际社区", 16, bold = true)
        Label(if (manage) "可在浏览器中查看或撤回授权。退出 App 后，浏览器仍需单独退出。"
            else "论坛、评论和私信在浏览器中打开。请核对浏览器登录的账号，首次进入需单独授权。", 14, muted)
        Link(when {
            checking -> "正在检查服务…"
            account == null -> "登录后查看社区"
            manage -> "在浏览器中管理授权"
            else -> "在浏览器中进入国际社区"
        }, !checking && !model.busy) {
            if (account == null) return@Link signIn()
            if (!activity.online()) {
                message = "当前离线，联网后可再试。"
                return@Link
            }
            checking = true
            message = ""
            scope.launch {
                try {
                    val available = model.communityAvailable(account, manage)
                    if (model.account !== account || !activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))
                        return@launch
                    if (available) activity.startActivity(communityIntent(manage))
                    else message = if (manage) "当前没有可管理的授权。" else "国际社区暂未开放或此账号尚不符合条件。"
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: ActivityNotFoundException) {
                    message = "未找到可用的浏览器。"
                } catch (_: Exception) {
                    message = "暂时无法确认国际社区状态，请稍后再试。"
                } finally { checking = false }
            }
        }
        if (message.isNotEmpty()) Label(message, 14, muted)
    }
}
