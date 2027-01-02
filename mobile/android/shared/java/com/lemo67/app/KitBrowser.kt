package com.lemo67.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray

internal val red = Color(0xffff2442)

internal data class KitEntry(val jan: String, val name: String, val brand: String, val date: String) {
    fun matches(query: String) = query.trim().split(' ').all {
        "$name $brand $jan".contains(it, ignoreCase = true)
    }
}

@Composable
internal fun Input(value: String, placeholder: String, change: (String) -> Unit) {
    BasicTextField(value, change, Modifier.fillMaxWidth().background(Color(0xfff4f5f7),
        RoundedCornerShape(10.dp)).padding(13.dp), singleLine = true, textStyle = TextStyle(ink, 16.sp),
        decorationBox = { content -> Box { if (value.isEmpty()) Label(placeholder, 14, muted); content() } })
}

@Composable
internal fun Tool(text: String, active: Boolean = false, click: () -> Unit) {
    Action(Modifier.heightIn(min = 44.dp).padding(horizontal = 9.dp), click,
        normal = if (active) red else ink) { Label(text, 14, it, active) }
}

/** 公开目录的离线子集。只将型号交给调用方，账号版仍需确认表单。 */
@Composable
internal fun KitBrowser(modifier: Modifier, owned: List<String> = emptyList(), add: (KitEntry) -> Unit) {
    val context = LocalContext.current
    val rows = remember {
        val data = JSONArray(context.assets.open("kitReleaseSeed.json").bufferedReader().use { it.readText() })
        List(data.length()) { i ->
            val o = data.getJSONObject(i)
            KitEntry(o.getString("jan"), o.getString("name"), o.getString("brand"), o.getString("date"))
        }
    }
    var q by rememberSaveable { mutableStateOf("") }
    Column(modifier.padding(horizontal = 16.dp)) {
        Input(q, "搜索型号、品牌或条码") { q = it.take(80) }
        Spacer(Modifier.height(8.dp))
        Label("离线精选 · ${rows.size} 款", 13, muted)
        key(q) {
            val matches = rows.filter { it.matches(q) }
            LazyColumn {
                if (matches.isEmpty()) item { Label("没有匹配的型号，请换个关键词", 15) }
                items(matches) { kit ->
                    val n = owned.count { it == kit.jan }
                    Row(Modifier.padding(vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Label(kit.name, 15, bold = true)
                            Label("${kit.brand}  ·  ${kit.date}", 13, muted)
                            Label(kit.jan, 12, muted)
                            if (n > 0) Label("已拥有 × $n", 12, red)
                        }
                        Tool(if (n > 0) "再入一盒" else "＋ 入柜", true) { add(kit) }
                    }
                    Spacer(Modifier.fillMaxWidth().height(1.dp).background(divider))
                }
            }
        }
    }
}
