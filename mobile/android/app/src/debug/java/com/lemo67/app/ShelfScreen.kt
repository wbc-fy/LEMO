package com.lemo67.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.*

internal class ShelfState {
    var tab by mutableIntStateOf(0)
    val grids = List(3) { LazyGridState() }
    val pages = List(3) { mutableStateOf<LocalPage?>(null) }
    var selected by mutableStateOf<ShelfDatabase.Piece?>(null)
    var review by mutableStateOf(false)
    var showDrafts by mutableStateOf(false)
}

@Composable
internal fun rememberShelfState() = remember { ShelfState() }

@Composable
internal fun ShelfScreen(modifier: Modifier, model: ShelfModel, account: Account, state: ShelfState, offline: Boolean,
                         report: String?, running: Boolean, inspect: () -> Unit, guide: () -> Unit, web: () -> Unit) {
    val tab = state.tab
    val section = sections.keys.elementAt(tab)
    val grid = state.grids[tab]
    var data by state.pages[tab]
    val revision = model.revision
    val visible = data
    val context = LocalContext.current
    var loading by remember(tab) { mutableStateOf(false) }
    var error by remember(tab) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    suspend fun read(more: Boolean) {
        if (more && loading) return
        loading = true
        error = false
        try {
            val old = data?.rows.orEmpty()
            val result = withContext(Dispatchers.IO) {
                if (more) model.repo.page(account.owner, section, old.size)
                else model.repo.page(account.owner, section, 0, maxOf(24, old.size))
            }
            if (revision == model.revision) {
                if (more && result.stamp?.savedAt != data?.stamp?.savedAt) return
                data = if (more) result.copy(rows = old + result.rows) else result
                if (!more) state.selected = state.selected?.let { piece ->
                    result.rows.find { it.itemId == piece.itemId && it.section == piece.section }
                }
            }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { error = true }
        finally { loading = false }
    }
    LaunchedEffect(tab, revision) { read(false) }
    Column(modifier.widthIn(max = 860.dp).fillMaxWidth().padding(horizontal = 16.dp)) {
        val chosen = state.selected
        if (state.showDrafts) {
            Drafts(model) { state.showDrafts = false }
            return@Column
        }
        if (chosen != null) {
            Detail(chosen, model) { state.selected = null }
            return@Column
        }
        Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically) {
            Label("我的展柜", 21, bold = true)
            Link("草稿" + if (model.drafts.isEmpty()) "" else " ${model.drafts.size}") { state.showDrafts = true }
            Link(if (model.busy) "同步中" else "刷新", !model.busy, model::refresh)
            Link("＋ 入柜") { model.edit() }
        }
        val stamp = visible?.stamp
        val status = when {
            error -> "本地读取失败，请重试。"
            visible == null -> "正在读取本机收藏…"
            stamp == null && model.jobs.isNotEmpty() -> "已存入本机，联网后同步。"
            stamp == null && model.busy -> "首次同步，请保持联网。"
            stamp == null -> "尚无本机副本，请联网后刷新。"
            else -> {
                val saved = SimpleDateFormat("MM-dd HH:mm", Locale.CHINA).format(Date(stamp.savedAt))
                (if (context.online()) "" else "离线 · ") + "已保存到本机 · $saved" +
                    if (stamp.missing > 0) " · ${stamp.missing} 张照片待下载" else ""
            }
        }
        Label(status, 13, muted)
        if (model.notice.isNotBlank()) Label(model.notice, 14)
        if (model.jobs.any { it.owner == account.owner && it.state in retryStates }) {
            Link("已存本机 · 后台同步设置 ›", click = guide)
        } else if (offline) Label("离线可入柜和编辑，联网后自动同步。", 14)
        Tabs(sections.values.toList(), tab) { state.tab = it }
        LazyVerticalGrid(GridCells.Adaptive(148.dp), state = grid, modifier = Modifier.fillMaxSize(),
            horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
            contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp)) {
            if (visible != null && visible.total == 0 && stamp != null)
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Box(Modifier.fillMaxWidth().padding(vertical = 52.dp), contentAlignment = Alignment.Center) {
                        Label("还没有" + sections.getValue(section), 16, muted)
                    }
                }
            items(visible?.rows.orEmpty(), key = { it.itemId }) { row ->
                Action(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color.White),
                    { state.selected = row }) { color ->
                    Column {
                        Photo(row, 0, model.repo, false)
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Label(row.title, 15, color, true)
                            Label(subtitle(row), 13, muted)
                            if (section == "owned_models") model.jobs.find { it.itemId == row.itemId }?.let {
                                Label(syncState(it), 13, colorResource(R.color.lemo_primary), true)
                            }
                        }
                    }
                }
            }
            if (visible != null && visible.rows.size < visible.total)
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Link("加载更多", !loading) { scope.launch { read(true) } }
                }
            item(span = { GridItemSpan(maxLineSpan) }) {
                Column {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Link("查看完整展柜", !model.busy, web)
                        if (BuildConfig.LEMO_HOST == "lemo67.com" || canMigrate) Link(if (canMigrate) "核验账号并导入草稿" else "核对旧版数据", !running && !model.busy) {
                            state.review = true
                            inspect()
                        }
                    }
                    if (BuildConfig.LEMO_HOST != "lemo67.com" && !canMigrate) {
                        Label("旧版待传内容和草稿尚未迁移。请保留应用数据。", 14, muted)
                    } else if (state.review) Label(if (running) "正在核对…" else report.orEmpty(), 14, muted)
                }
            }
        }
    }
}

private fun subtitle(piece: ShelfDatabase.Piece): String {
    val row = JSONObject(piece.detail)
    val tags = mapOf("display" to "收藏展示", "reserved" to "预定中", "stash" to "堆积中", "done" to "已完成")
    return when (piece.section) {
        "owned_models" -> listOf(row.optString("brand"), tags[row.optString("status")] ?: "实体收藏")
            .filter(String::isNotBlank).joinToString(" · ")
        "virtual_collectibles" -> row.optString("completedAt").take(10).ifBlank { "虚拟收藏" }
        else -> row.optString("subtitle").ifBlank { "收藏集" }
    }
}

@Composable
private fun Photo(row: ShelfDatabase.Piece, index: Int, repo: ShelfRepository, large: Boolean) {
    val key = remember(row, index) { JSONArray(row.photos).optString(index) }
    val image by produceState<ImageBitmap?>(null, row, key, large) {
        value = null
        if (key.isNotEmpty()) value = withContext(Dispatchers.IO) {
            runCatching { decodePhoto(repo.photo(row.owner, key), if (large) 1024 else 320)?.asImageBitmap() }.getOrNull()
        }
    }
    val palette = remember(row) {
        val gradient = JSONObject(row.detail).optJSONObject("cover")?.optJSONArray("gradient")
        fun color(i: Int, fallback: Color): Color {
            val hex = gradient?.optString(i).orEmpty()
            return if (hex.matches(Regex("#[a-fA-F0-9]{6}"))) Color(android.graphics.Color.parseColor(hex)) else fallback
        }
        listOf(color(0, soft), color(1, Color(0xffe6eaf0)))
    }
    Box(Modifier.fillMaxWidth().aspectRatio(1f).background(Brush.linearGradient(palette)),
        contentAlignment = Alignment.Center) {
        val bitmap = image
        if (bitmap != null) Image(bitmap, row.title + "照片", Modifier.fillMaxSize(),
            contentScale = if (large) ContentScale.Fit else ContentScale.Crop)
        else Label(if (large && key.isNotEmpty()) "照片尚未保存，联网后请刷新" else
            JSONObject(row.detail).optJSONObject("cover")?.optString("emoji").orEmpty()
                .ifBlank { row.title.take(2) }, if (large && key.isNotEmpty()) 14 else 26, ink, true)
    }
}

@Composable
private fun Drafts(model: ShelfModel, back: () -> Unit) {
    var selected by remember(model.account?.owner) { mutableStateOf<ShelfDatabase.Change?>(null) }
    selected?.let { draft ->
        SetDraftEditor(model, draft) { selected = null }
        return
    }
    BackHandler { back() }
    Link("‹  返回展柜", click = back)
    Label("本机草稿", 22, bold = true)
    Label(if (model.drafts.isEmpty()) "还没有草稿" else "仅保存在本机，提交后才会同步。", 14, muted)
    LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp), contentPadding = PaddingValues(vertical = 16.dp)) {
        items(model.drafts, key = { it.itemId }) { draft ->
            Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(12.dp)).padding(14.dp)) {
                Label(draft.title, 17, bold = true)
                val saved = SimpleDateFormat("MM-dd HH:mm", Locale.CHINA).format(Date(draft.saved))
                Label("$saved · ${JSONArray(draft.photos).length()} 张照片", 13, muted)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Link("继续编辑") {
                        if (draft.state == "collection") selected = draft else model.edit(draft = draft)
                    }
                    Discard("删除草稿") { model.dismiss(draft) }
                }
            }
        }
    }
}

@Composable
private fun Discard(label: String, action: () -> Unit) {
    var confirm by remember { mutableStateOf(false) }
    if (confirm) Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Link("取消") { confirm = false }
        Link("确认$label") { confirm = false; action() }
    } else Link(label) { confirm = true }
}

private fun syncState(job: ShelfDatabase.Change) = when (job.state) {
    "blocked" -> "同步未完成"
    "conflict" -> "云端有变更，已暂停"
    "working" -> "正在同步"
    "retry" -> "等待重试"
    else -> "待联网同步"
}

@Composable
private fun Detail(row: ShelfDatabase.Piece, model: ShelfModel, back: () -> Unit) {
    val repo = model.repo
    val owned = row.section == "owned_models"
    val job = if (owned) model.jobs.find { it.itemId == row.itemId } else null
    BackHandler { back() }
    // Room 刷新可能重建同一行对象。只有切换账号、藏品或相册内容时才回到首张。
    var current by remember(row.owner, row.section, row.itemId, row.photos) { mutableIntStateOf(0) }
    val count = JSONArray(row.photos).length()
    val detail = JSONObject(row.detail)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Link("‹  返回展柜", click = back)
        if (owned) Link("编辑藏品") { model.edit(row) }
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (job != null) {
            Label(syncState(job), 15, bold = true)
            if (job.state == "retry" || job.state == "blocked") Link("重新同步") { model.retry(job) }
            if (job.state == "conflict" || job.state == "blocked") {
                Label("已保留本机版本。放弃后请刷新核对，已上传的内容不会撤回。", 14, muted)
                Discard("放弃本机修改") { model.dismiss(job); back() }
            }
        }
        Box(Modifier.widthIn(max = 520.dp).align(Alignment.CenterHorizontally).clip(RoundedCornerShape(12.dp))) {
            Photo(row, current, repo, true)
        }
        if (count > 1) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceAround,
            verticalAlignment = Alignment.CenterVertically) {
            Link("上一张", current > 0) { current-- }
            Label("${current + 1} / $count", 14)
            Link("下一张", current + 1 < count) { current++ }
        }
        Label(row.title, 23, bold = true)
        Label(subtitle(row), 15, muted)
        for ((field, title) in listOf("addedAt" to "入柜日期", "boxes" to "数量", "price" to "购入价",
            "note" to "备注", "craftNote" to "制作说明")) {
            if (detail.isNull(field)) continue
            val value = detail.optString(field).trim()
            if (value.isNotEmpty()) Label(title + "　" + if (field == "addedAt") value.take(10) else value, 15)
        }
        detail.optJSONArray("blocks")?.let { CollectionContent(row, repo, it) }
    }
}

@Composable
private fun CollectionContent(row: ShelfDatabase.Piece, repo: ShelfRepository, blocks: JSONArray) {
    val content = remember(row) { (0 until blocks.length()).mapNotNull { blocks.optJSONObject(it) } }
    fun ids(block: JSONObject): List<String> {
        val list = block.optJSONArray("modelIds") ?: return emptyList()
        return (0 until list.length()).map { list.optString(it) }
    }
    val pieces by produceState<Map<String, ShelfDatabase.Piece>?>(null, row) {
        value = withContext(Dispatchers.IO) { repo.members(row.owner, content.flatMap { ids(it) }) }
    }
    for (block in content) {
        val title = block.optString("kind") == "title"
        block.optString("text").takeIf(String::isNotBlank)?.let { Label(it, if (title) 18 else 15, bold = title) }
        for (id in ids(block)) {
            val piece = pieces?.get(id)
            if (piece != null) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.width(72.dp).clip(RoundedCornerShape(8.dp))) { Photo(piece, 0, repo, false) }
                Column { Label(piece.title, 16, bold = true); Label(subtitle(piece), 14, muted) }
            } else if (pieces != null) Label("该藏品尚未同步到本机", 14, muted)
        }
        val wishes = block.optJSONArray("wishes") ?: continue
        for (i in 0 until wishes.length()) {
            val wish = wishes.optJSONObject(i) ?: continue
            Label("心愿　" + wish.optString("modelName"), 15, bold = true)
            wish.optString("note").takeIf(String::isNotBlank)?.let { Label(it, 14, muted) }
        }
    }
}
