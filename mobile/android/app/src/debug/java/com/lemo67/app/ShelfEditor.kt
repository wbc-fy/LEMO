package com.lemo67.app

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import kotlinx.coroutines.*

@Composable
internal fun ShelfEditor(model: ShelfModel, form: ShelfForm, done: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var importing by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var camera by rememberSaveable { mutableStateOf("") }
    var chosen by rememberSaveable { mutableIntStateOf(0) }
    val enabled = !importing && !model.writing
    val latest by rememberUpdatedState(form)
    fun change(next: ShelfForm) {
        message = ""
        model.change(next)
    }
    fun add(uris: List<Uri>, capture: String = "") {
        if (uris.isEmpty() && capture.isEmpty()) return
        if (uris.size > 9 - form.frames.size) {
            message = "相册最多九张，还可添加 ${9 - form.frames.size} 张"
            return
        }
        importing = true
        scope.launch {
            try {
                val frames = withContext(Dispatchers.IO) {
                    if (capture.isNotEmpty()) {
                        val file = captureFile(context, capture)
                        listOf(model.repo.importPicture(form.owner) { file.inputStream() })
                    } else uris.map { model.repo.importSelection(context, form.owner, it) }
                }
                val updated = latest.frames + frames
                chosen = updated.lastIndex
                change(latest.copy(frames = updated))
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { message = "未能保存图片，请检查格式与可用空间。" }
            finally {
                if (capture.isNotEmpty()) captureFile(context, capture).delete()
                importing = false
            }
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { add(it) }
    val take = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val key = camera
        camera = ""
        if (key.isNotEmpty()) {
            if (ok) add(emptyList(), key) else captureFile(context, key).delete()
        }
    }
    var pickingKit by rememberSaveable { mutableStateOf(false) }
    val scroll = rememberScrollState()
    if (pickingKit) {
        BackHandler { pickingKit = false }
        Column(Modifier.fillMaxSize()) {
            Tool("‹ 返回编辑") { pickingKit = false }
            KitBrowser(Modifier.weight(1f).fillMaxWidth()) { kit ->
                change(form.selectKit(kit.name, kit.brand, kit.jan))
                pickingKit = false
            }
        }
        return
    }
    BackHandler { if (enabled) model.back(done) }
    Column(Modifier.widthIn(max = 640.dp).fillMaxSize().padding(horizontal = 16.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween) {
            Link("存草稿", enabled) { model.save(false, done) }
            Label(if (form.isNew) "添加藏品" else "编辑藏品", 18, bold = true)
            Label("${form.frames.size} / 9", 14, muted)
        }
        Column(Modifier.weight(1f).verticalScroll(scroll).testTag("editorScroll"),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(14.dp)).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Field("藏品名称", form.name, "输入名称", 60, enabled) { change(form.copy(name = it)) }
                Label("收藏状态", 14, muted)
                Tabs(statuses.values.toList(), statuses.keys.indexOf(form.status)) {
                    if (enabled) change(form.copy(status = statuses.keys.elementAt(it)))
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    Link("拍照", enabled && !form.mixed && form.frames.size < 9) {
                        try {
                            camera = nonce()
                            val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider",
                                captureFile(context, camera))
                            take.launch(uri)
                        } catch (_: Exception) {
                            camera = ""
                            message = "无法打开相机，请使用相册。"
                        }
                    }
                    Link("从相册选择", enabled && !form.mixed && form.frames.size < 9) {
                        try { picker.launch("image/*") }
                        catch (_: Exception) { message = "没有可用的图片选择器。" }
                    }
                }
                if (form.mixed) Label("此相册含云端原图，照片增删和排序请使用在线版。", 13, muted)
                if (form.frames.isNotEmpty()) {
                    val selected = chosen.coerceIn(form.frames.indices)
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        form.frames.forEachIndexed { i, frame ->
                            val image by produceState<ImageBitmap?>(null, frame) {
                                value = withContext(Dispatchers.IO) {
                                    decodePhoto(model.repo.photo(form.owner, frame.key), 200)?.asImageBitmap()
                                }
                            }
                            val shape = RoundedCornerShape(10.dp)
                            val stroke = if (selected == i) colorResource(R.color.lemo_primary) else Color.Transparent
                            Action(Modifier.size(84.dp).clip(shape).border(2.dp, stroke, shape).padding(3.dp)
                                .semantics { contentDescription = "照片${i + 1}" }, { chosen = i }, enabled = enabled) {
                                Box(Modifier.fillMaxSize().clip(shape).background(soft)) {
                                    image?.let { Image(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
                                    Box(Modifier.background(Color(0xaa333333), RoundedCornerShape(6.dp)).padding(2.dp)) {
                                        Label(if (form.cover == i) " 封面 " else " ${i + 1} ", 12, Color.White, true)
                                    }
                                }
                            }
                        }
                    }
                    fun move(to: Int) {
                        val list = form.frames.toMutableList()
                        val cover = list[form.cover]
                        list.add(to, list.removeAt(selected))
                        chosen = to
                        change(form.copy(frames = list, cover = list.indexOf(cover)))
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Link("设为封面", enabled && selected != form.cover) { change(form.copy(cover = selected)) }
                        Link("前移", enabled && !form.mixed && selected > 0) { move(selected - 1) }
                        Link("后移", enabled && !form.mixed && selected < form.frames.lastIndex) { move(selected + 1) }
                        Link("移除", enabled && !form.mixed) {
                            val list = form.frames.toMutableList()
                            list.removeAt(selected)
                            chosen = 0
                            change(form.copy(frames = list, cover = list.indexOf(form.frames[form.cover]).coerceAtLeast(0)))
                        }
                    }
                }
            }
            Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(14.dp)).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (!form.isNew) {
                    val ready = form.original.has(KIT_ROWS)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Link(if (ready) "更换型号" else "刷新展柜后可更换型号", enabled && ready) { pickingKit = true }
                        Link("解除关联", enabled && ready && !form.detachKit) {
                            change(form.copy(releaseJan = "", detachKit = true))
                        }
                    }
                    if (form.releaseJan.isNotEmpty()) Label("待核对型号 · " + form.releaseJan, 13, muted)
                    else if (form.changeKit() && (form.detachKit || !form.original.has("_desiredKit"))) Label("保存后解除原型号和产品线", 13, muted)
                }
                Field("品牌", form.brand, "选填", 30, enabled && (form.isNew || form.original.has(KIT_ROWS))) { change(form.copy(brand = it, releaseJan = if (it == form.brand) form.releaseJan else "")) }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(Modifier.weight(1f)) {
                        Field("盒数", form.boxes, "1", 2, enabled, KeyboardType.Number) { change(form.copy(boxes = it)) }
                    }
                    Box(Modifier.weight(1f)) {
                        Field("入手价（元）", form.price, "选填", 12, enabled, KeyboardType.Decimal) { change(form.copy(price = it)) }
                    }
                }
                Field("入柜日期", form.date, "年-月-日", 10, enabled) { change(form.copy(date = it)) }
                Field("私人备注", form.note, "只有自己可见", 500, enabled) { change(form.copy(note = it)) }
                Field("制作说明", form.craft, "选填，藏品公开后可见", 500, enabled) { change(form.copy(craft = it)) }
                val source = form.original
                source.optJSONObject("_preset")?.takeIf { form.frames.isEmpty() }?.let {
                    Label("旧版封面 " + it.optString("emoji"), 14, muted)
                }
                if (source.has("_desiredKit") && !form.detachKit && form.releaseJan.isBlank() &&
                    form.brand.trim() == source.optString("_desiredBrand")) {
                    Label("旧稿型号 " + source.optString("_desiredKit").ifBlank { "解除" } + " " + source.optString("_desiredLine"), 14, muted)
                }
                if (source.has("_pendingNote") && source.optBoolean("_linksChecked")) {
                    Label("旧稿说明留作参考 · " + source.getString("_pendingNote").ifBlank { "清空" }, 14, muted)
                }
                if (source.needsLinkReview()) {
                    val refs = listOf("_pending_modPartIds","_pending_marketPartIds").flatMap {
                        source.optJSONArray(it)?.strings().orEmpty()
                    }
                    Label("旧稿缺少改件关系基线，请在网页版核对。保留线上关联后可以保存其他修改。" + refs.joinToString("、"), 14, muted)
                    if (source.has("_pendingNote")) {
                        Label("旧稿改件说明 · " + source.getString("_pendingNote").ifBlank { "清空" }, 14, muted)
                    }
                    Link("保留线上关联，继续编辑", enabled) {
                        change(form.copy(base = source.put("_linksChecked",true).toString()))
                    }
                }
                val longNotes = form.original.noteRows().noteText().length > 200
                Field("改件说明", form.mod, if (longNotes) "历史说明超过 200 字，原样保留" else "选填，公开藏品的说明也会公开", 200, enabled && !longNotes) { change(form.copy(mod = it)) }
            }
            Label(if (form.original.optBoolean("isPublic")) "此藏品已公开，保存后将同步修改。" else
                "仅自己可见。草稿留在本机，保存到展柜后联网自动同步。", 13, muted)
            Spacer(Modifier.height(4.dp))
        }
        Box(Modifier.padding(vertical = 8.dp)) {
            Label(when {
                importing -> "正在保存照片…"
                message.isNotBlank() -> message
                else -> model.editorMessage
            }, 14, muted)
        }
        Primary(if (model.writing) "正在保存…" else if (form.isNew) "保存到展柜" else "保存修改", enabled) {
            message = ""
            model.save(true, done)
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
internal fun Field(title: String, value: String, hint: String, max: Int, enabled: Boolean,
                  type: KeyboardType = KeyboardType.Text, update: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Label(title, 14, muted)
        BasicTextField(value, { if (it.length <= max) update(it) },
            Modifier.testTag(title).semantics { contentDescription = title }.fillMaxWidth()
                .background(Color(0xfff5f5f5), RoundedCornerShape(10.dp)).padding(12.dp),
            enabled = enabled, singleLine = max < 200, textStyle = TextStyle(color = ink, fontSize = 16.sp),
            keyboardOptions = KeyboardOptions(keyboardType = type),
            cursorBrush = SolidColor(colorResource(R.color.lemo_primary)),
            decorationBox = { input -> Box { if (value.isBlank()) Label(hint, 14, muted); input() } })
    }
}
