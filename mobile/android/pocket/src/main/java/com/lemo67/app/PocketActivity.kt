package com.lemo67.app

import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts.GetContent
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.core.view.WindowCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class PocketActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val prefs = getSharedPreferences("cabinet", MODE_PRIVATE)
        val initial = runCatching { prefs.getString("v1", null)?.let(::decodeCollection) ?: CollectionState() }
        setContent {
            if (initial.isSuccess) Studio(initial.getOrThrow()) {
                prefs.edit().putString("v1", it.encode()).apply()
            } else Box(Modifier.safeDrawingPadding().padding(24.dp)) {
                Label("暂时无法打开本机展柜，已保留原始资料。请勿清除应用数据。", 16)
            }
        }
    }
}

private val states = listOf("堆积", "制作中", "完成")
private val modes = listOf("经典展台", "灯光陈列", "自由拼贴")
private val night = Color(0xff171821)

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Studio(initial: CollectionState, store: (CollectionState) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var cabinet by remember { mutableStateOf(initial) }
    var previous by remember { mutableStateOf<CollectionState?>(null) }
    var library by rememberSaveable { mutableStateOf(false) }
    var edit by rememberSaveable { mutableStateOf(false) }
    var target by rememberSaveable { mutableStateOf("new") }
    var selected by rememberSaveable { mutableStateOf("") }
    var form by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val demo = cabinet.pieces.isEmpty()
    val rows = cabinet.pieces.ifEmpty { samples }
    val focus = cabinet.pieces.find { it.id == selected }
    fun note(text: String) = Toast.makeText(context, text, Toast.LENGTH_SHORT).show()
    fun save(new: CollectionState) {
        previous = cabinet
        cabinet = new
        store(new)
    }
    fun add(item: Entry) {
        save(cabinet.feature(item))
        library = false
        selected = item.id
        note("已入柜")
    }
    val picker = rememberLauncherForActivityResult(GetContent()) { uri ->
        if (uri != null) scope.launch {
            busy = true
            try {
                val key = withContext(Dispatchers.IO) { context.storePhoto(uri) }
                when (target) {
                    "background" -> save(cabinet.copy(background = key))
                    "sticker" -> save(cabinet.copy(sticker = Entry("装饰", key), mode = 0))
                    "new" -> add(Entry("我的作品", key))
                    else -> cabinet.pieces.find { it.id == target }?.let { save(cabinet.update(it.copy(image = key))) }
                }
            } catch (_: Exception) { note("无法导入，请检查图片和存储空间") }
            finally { busy = false }
        }
    }
    fun pick(kind: String) {
        if (busy) return
        target = kind
        picker.launch("image/*")
    }
    fun prompt(kind: String, value: String = "") {
        form = kind
        name = value
    }
    BackHandler(edit || library) { edit = false; library = false }

    Column(Modifier.fillMaxSize().background(Color.White).safeDrawingPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 9.dp).heightIn(min = 54.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Label(if (library) "模型库" else "乐模随身", 17, bold = true)
            Spacer(Modifier.weight(1f))
            if (busy) Label("处理中…", 13, muted)
            else if (edit) {
                if (previous != null) Tool("撤销") {
                    previous?.let { cabinet = it; store(it) }
                    previous = null
                }
                Tool("完成", true) { edit = false }
            } else {
                if (!library) {
                    Tool("装修") { edit = true }
                    Tool("分享") { prompt("分享") }
                }
                Tool("＋ 入柜", true) { prompt("入柜") }
            }
        }
        if (library) {
            KitBrowser(Modifier.weight(1f).fillMaxWidth(), cabinet.pieces.map { it.jan }) {
                add(Entry(it.name, jan = it.jan, brand = it.brand))
            }
        } else {
            val dark = cabinet.mode == 1 || cabinet.background.isNotEmpty()
            val fg = if (dark) Color.White else ink
            Box(Modifier.weight(1f).fillMaxWidth().background(if (dark) night else if (cabinet.mode == 2) Color(0xffede8e0) else Color.White)) {
                if (cabinet.background.isNotEmpty()) {
                    Photo(cabinet.background, Modifier.matchParentSize(), 1024)
                    Box(Modifier.matchParentSize().background(Color.Black.copy(alpha = .53f)))
                }
                LazyColumn(Modifier.fillMaxSize()) {
                    item {
                        if (cabinet.mode == 0) {
                            Hero(cabinet, rows, demo, edit, { save(cabinet.update(it)) }) {
                                if (demo) prompt("入柜") else selected = it.id
                            }
                        } else Row(Modifier.padding(16.dp)) {
                            Label(cabinet.name, 19, fg, true)
                            Spacer(Modifier.weight(1f))
                            Label(if (demo) "示例展柜" else "${rows.size} 件藏品", 14, fg)
                        }
                    }
                    stickyHeader {
                        Row(Modifier.fillMaxWidth().background(if (dark) night else Color.White)) {
                            modes.forEachIndexed { i, text ->
                                val active = cabinet.mode == i
                                Action(Modifier.weight(1f), { if (!active) save(cabinet.copy(mode = i)) }, normal = fg) {
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        Box(Modifier.height(49.dp), contentAlignment = Alignment.Center) {
                                            Label(text, 15, it, active)
                                        }
                                        Spacer(Modifier.width(58.dp).height(2.dp).background(if (active) red else Color.Transparent))
                                    }
                                }
                            }
                        }
                    }
                    if (demo) item {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Label("示例展柜 · 首次入柜后自动替换", 12, fg)
                            Spacer(Modifier.weight(1f))
                            Tool("试用这组", true) { save(cabinet.copy(pieces = samples)) }
                        }
                    }
                    if (cabinet.mode == 2 && edit && !demo) item {
                        Box(Modifier.padding(14.dp)) { Label("拖动照片，双指缩放或旋转。滑动空白处翻页。", 13, fg) }
                    }
                    val count = if (cabinet.mode == 1) 3 else 2
                    items((rows.size + count - 1) / count) { line ->
                        val group = rows.subList(line * count, minOf(rows.size, (line + 1) * count))
                        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            group.forEachIndexed { col, piece ->
                                val collage = cabinet.mode == 2
                                val shelf = cabinet.mode == 1
                                val frame = if (collage) Modifier.pose(piece, edit && !demo, col) { save(cabinet.update(it)) }
                                    .graphicsLayer { shadowElevation = 6.dp.toPx() }.background(Color.White).padding(7.dp) else Modifier
                                Action(Modifier.weight(1f).then(frame), {
                                    if (demo) prompt("入柜") else selected = piece.id
                                }, normal = if (collage) ink else fg) { color ->
                                    Column(Modifier.fillMaxWidth()) {
                                        if (shelf) Box(Modifier.fillMaxWidth().height(20.dp).background(
                                            Brush.verticalGradient(listOf(Color(0x88ffdd96),Color.Transparent))))
                                        Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(6.dp))) {
                                            Photo(piece.image, Modifier.matchParentSize(), 480, piece.title)
                                        }
                                        Spacer(Modifier.height(6.dp))
                                        Label(piece.title.take(if (shelf) 8 else 18), 14, color, true)
                                        if (!demo) Label(states[piece.status], 12, color)
                                    }
                                }
                            }
                            repeat(count - group.size) { Spacer(Modifier.weight(1f)) }
                        }
                        if (cabinet.mode == 1) Spacer(Modifier.fillMaxWidth().height(3.dp).background(Color(0xffd9b888)))
                    }
                    item { Spacer(Modifier.height(72.dp)) }
                }
            }
            if (edit) {
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(6.dp)) {
                    Tool("改柜名") { prompt("柜名", cabinet.name) }
                    Tool("背景") { pick("background") }
                    Tool("小乐贴纸") { save(cabinet.copy(sticker = Entry("小乐", "wink"), mode = 0)) }
                    Tool("自选立绘") { pick("sticker") }
                    Tool("清除装饰") { save(cabinet.copy(sticker = null, background = "")) }
                }
                Label(if (cabinet.mode == 0) "贴纸在展台上可拖动、缩放、旋转" else "切换到经典展台可编辑立绘", 12, muted)
            }
        }
        if (!edit) Row(Modifier.fillMaxWidth().heightIn(min = 58.dp)) {
            listOf("展柜", "模型库").forEachIndexed { i, title ->
                Action(Modifier.weight(1f).height(54.dp), { library = i == 1 },
                    normal = if (library == (i == 1)) red else muted) { Label(title, 16, it, true) }
            }
        }
    }

    if (form.isNotEmpty()) {
        Panel(form, { form = "" }) {
            when (form) {
                "入柜" -> {
                    Tool("从相册添加", true) { form = ""; pick("new") }
                    Tool("从模型库选择") { library = true; form = "" }
                    Tool("手动录入") { prompt("新藏品") }
                }
                "分享" -> {
                    Label("生成收藏合影，包含柜名、背景、贴纸与前 12 件展品的封面和名称。请确认后再选择分享对象。", 14)
                    Tool("生成并分享", true) {
                        form = ""
                        scope.launch {
                            busy = true
                            try {
                                val intent = withContext(Dispatchers.IO) { context.poster(cabinet, rows.take(12)) }
                                context.startActivity(Intent.createChooser(intent, "分享展柜"))
                            } catch (_: Exception) { note("生成失败，请检查存储空间或分享应用") }
                            finally { busy = false }
                        }
                    }
                }
                "移出展柜" -> {
                    Label("确认移出「${focus?.title}」？", 15)
                    Tool("确认移出", true) {
                        save(cabinet.copy(pieces = cabinet.pieces.filterNot { it.id == selected }))
                        form = ""
                        selected = ""
                    }
                }
                else -> {
                    Input(name, "输入名称") { name = it.take(60) }
                    Tool("保存", true) {
                        val value = name.trim()
                        if (value.isEmpty()) note("请填写名称") else {
                            when (form) {
                                "柜名" -> save(cabinet.copy(name = value))
                                "新藏品" -> add(Entry(value))
                                else -> focus?.let { save(cabinet.update(it.copy(title = value))) }
                            }
                            form = ""
                        }
                    }
                }
            }
            Tool("取消") { form = "" }
        }
    } else if (focus != null) {
        Panel(focus.title, { selected = "" }) {
            Photo(focus.image, Modifier.fillMaxWidth().height(184.dp), 640, focus.title)
            if (focus.jan.isNotBlank()) Label("${focus.brand} · ${focus.jan}", 13, muted)
            Row {
                states.forEachIndexed { i, t -> Tool(t, i == focus.status) { save(cabinet.update(focus.copy(status = i))) } }
            }
            Row {
                Tool("换照片") { pick(focus.id) }
                Tool("改名") { prompt("藏品名称", focus.title) }
                Tool("移出") { prompt("移出展柜") }
            }
            Tool("设为镇柜之作", true) { save(cabinet.feature(focus).copy(mode = 0)); selected = "" }
            Tool("完成") { selected = "" }
        }
    }
}
