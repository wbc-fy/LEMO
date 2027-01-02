package com.lemo67.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun Primary(title: String, enabled: Boolean, click: () -> Unit) {
    Action(Modifier.fillMaxWidth().heightIn(min = 48.dp).background(
        if (enabled) colorResource(R.color.lemo_primary) else muted, RoundedCornerShape(12.dp)
    ), click, solid = true, enabled = enabled) { Label(title, 16, it, true) }
}

@Composable
internal fun Link(title: String, enabled: Boolean = true, click: () -> Unit) {
    Action(Modifier.heightIn(min = 44.dp), click, if (enabled) ink else muted, enabled = enabled) {
        Label(title, 15, it, true)
    }
}

@Composable
internal fun Tabs(labels: List<String>, active: Int, change: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth()) {
        labels.forEachIndexed { index, label ->
            val current = active == index
            Action(Modifier.weight(1f).semantics { selected = current }.heightIn(min = 48.dp),
                { change(index) }, if (current) ink else muted) { color ->
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Label(label, 15, color, current)
                    Spacer(Modifier.padding(top = 6.dp).size(24.dp, 3.dp)
                        .background(if (current) colorResource(R.color.lemo_primary) else Color.Transparent, RoundedCornerShape(2.dp)))
                }
            }
        }
    }
}

@Composable
private fun Entry(title: String, value: String, type: KeyboardType, enabled: Boolean, tag: String, change: (String) -> Unit) {
    BasicTextField(value, change, Modifier.testTag(tag).fillMaxWidth().semantics { contentDescription = title }
        .background(Color(0xfff5f5f5), RoundedCornerShape(12.dp)).padding(16.dp),
        enabled = enabled, singleLine = true, textStyle = TextStyle(color = ink, fontSize = 16.sp),
        keyboardOptions = KeyboardOptions(keyboardType = type, autoCorrectEnabled = false),
        cursorBrush = SolidColor(colorResource(R.color.lemo_primary)),
        visualTransformation = if (type == KeyboardType.Password || type == KeyboardType.NumberPassword)
            PasswordVisualTransformation() else VisualTransformation.None,
        decorationBox = { field ->
            Box(contentAlignment = Alignment.CenterStart) {
                if (value.isEmpty()) Label(title, 15, muted)
                field()
            }
        })
}

@Composable
internal fun SignIn(model: ShelfModel, offline: Boolean, close: () -> Unit, openVerification: () -> Unit) {
    var phone by remember { mutableStateOf(false) }
    var identity by remember { mutableStateOf("") }
    var secret by remember { mutableStateOf("") }
    var consent by remember { mutableStateOf(false) }
    val enabled = !model.busy
    val back = { if (model.pending != null || model.busy) model.logout(); close() }
    BackHandler { back() }
    Column(Modifier.widthIn(max = 480.dp).fillMaxSize().verticalScroll(rememberScrollState())
        .padding(horizontal = 24.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Link("‹  返回", click = back)
        Image(painterResource(R.drawable.splash_logo), "乐模", Modifier.size(54.dp))
        Label(if (model.pending != null) "确认年龄" else "登录乐模", 26, bold = true)
        if (model.pending != null) {
            Label("请如实选择。未成年人需在在线版使用适龄功能。", 15, muted)
            if (model.onboarding) {
                for ((band, title) in listOf("child" to "未满 14 周岁", "14-15" to "14–15 周岁", "16-17" to "16–17 周岁")) {
                    Link(title, enabled) { model.declare(band) }
                }
            } else Link("未满 18 周岁，前往在线版确认", enabled) { openVerification() }
            Primary("我已满 18 周岁", enabled) { model.declare("adult") }
        } else {
            Tabs(listOf("账号密码", "手机验证码"), if (phone) 1 else 0) {
                if (enabled && phone != (it == 1)) {
                    phone = it == 1
                    identity = ""
                    secret = ""
                    consent = false
                }
            }
            Entry(if (phone) "中国大陆手机号" else "用户名或邮箱", identity,
                if (phone) KeyboardType.Phone else KeyboardType.Text, enabled, "identity") {
                identity = if (phone) it.filter(Char::isDigit).take(11) else it.take(254)
                if (phone) secret = ""
            }
            Entry(if (phone) "6 位短信验证码" else "密码", secret,
                if (phone) KeyboardType.NumberPassword else KeyboardType.Password, enabled, "secret") {
                secret = if (phone) it.filter(Char::isDigit).take(6) else it.take(256)
            }
            if (phone) {
                Label("请在在线版完成人机验证并获取短信，再返回这里输入验证码。首次验证会注册账号，未满 14 周岁请勿注册。", 14, muted)
                Link("前往验证并获取短信", enabled, openVerification)
                Link(if (consent) "✓ 已同意隐私政策与用户协议" else "□ 我已阅读并同意隐私政策与用户协议", enabled) {
                    consent = !consent
                }
            }
            val valid = if (phone) consent && identity.matches(Regex("1[3-9][0-9]{9}")) && secret.length == 6
                else identity.isNotBlank() && secret.isNotEmpty()
            Primary(if (model.busy) "正在验证…" else if (phone) "验证并登录" else "登录", valid && enabled) {
                model.login(identity, secret, phone)
                secret = ""
            }
            if (BuildConfig.LEMO_HOST == "lemo67.com") Link("使用本机在线版账号", enabled, model::useWebAccount)
        }
        if (offline) Label("当前离线，恢复网络后再登录。", 14, muted)
        if (model.notice.isNotBlank()) Label(model.notice, 14, ink)
    }
}
