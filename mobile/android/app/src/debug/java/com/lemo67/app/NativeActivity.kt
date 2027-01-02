package com.lemo67.app

import android.content.Intent
import android.net.Uri
import android.content.ActivityNotFoundException
import android.widget.Toast
import androidx.activity.viewModels
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** 原生导航。尚未原生化的入口仅在用户点击后交给系统浏览器。 */
class NativeActivity : ComponentActivity() {
    private val model by viewModels<ShelfModel>()
    private var scan: Job? = null
    private var report by mutableStateOf<String?>(null)
    private var running by mutableStateOf(false)
    private var offline by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContent {
            LaunchedEffect(model.account?.owner) {
                scan?.cancel()
                report = null
                model.selectOwner(model.account?.owner)
            }
            NativeHome(model, report, running, offline, ::inspect) { section ->
                offline = !online()
                if (!offline && section in browserPages) {
                    val host = if (section == "login") "lemo67.com" else BuildConfig.LEMO_HOST
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://$host/$section")))
                    } catch (_: ActivityNotFoundException) {
                        Toast.makeText(this, "没有可用的浏览器", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        offline = false
        model.resume()
    }

    private fun inspect() {
        if (running) return
        running = true
        scan = lifecycleScope.launch {
            report = try {
                val current = model.account
                if (canMigrate && current != null) {
                    val result = migrateShelf(this@NativeActivity, model.repo, current) { model.account === current }
                    if (model.account !== current) null else
                        "已导入 ${result.added} 份草稿，已处理 ${result.repeated} 份，待复核 ${result.review} 份。未自动上传。"
                } else {
                    val owner = current?.owner
                    val inventory = LegacyProbe.inspect(this@NativeActivity, owner)
                    val diff = if (BuildConfig.LEMO_HOST != "lemo67.com" || owner == null || inventory == null) "" else withContext(Dispatchers.IO) {
                        model.repo.compareLegacy(this@NativeActivity, owner)
                    }
                    if (owner != model.account?.owner) null
                    else inventory?.summary()?.plus(if (diff.isBlank()) "" else "\n$diff")
                        ?: "没有找到当前账号的在线版资料，请先登录在线版。"
                }
            } catch (_: TimeoutCancellationException) {
                "检查超时，原始数据仍保留。请重新检查。"
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                "未能完成核对。请检查可用空间和 WebView 版本，原始资料仍保留。"
            } finally {
                running = false
            }
        }
    }

    override fun onStop() {
        scan?.cancel()
        report = null
        super.onStop()
    }
}

private fun Inventory.summary() = buildString {
    append("缓存藏品 $saved 件　待同步确认 $pending 件\n")
    append("待办照片 $photos 张　比对通过 $matched 件\n")
    append("草稿 $drafts 份　制作记录" + if (hasJournal) "已读取" else "未找到")
    if (needsReview > 0) append("\n其中 $needsReview 件需复核原生任务或云端回执。")
    append("\n仅检查本机副本，未接管上传。")
}

private val browserPages = setOf("search", "kits", "mod-parts", "publish", "cabinet", "me", "help", "login")

private data class Page(val label: String, val icon: ImageVector, val title: String, val links: List<Pair<String, String>>)
private val pages = listOf(
    Page("首页", Icons.Default.Home, "乐模国际版", listOf("搜索作品" to "search")),
    Page("探索", Icons.Default.Search, "探索模型", listOf("模型资料库" to "kits", "改件作品" to "mod-parts")),
    Page("发布", Icons.Default.Add, "发布作品", listOf("投稿与草稿" to "publish", "管理藏品" to "cabinet")),
    Page("展柜", Icons.AutoMirrored.Filled.List, "我的展柜", listOf("查看完整展柜" to "cabinet")),
    Page("我", Icons.Default.Person, "个人中心", listOf("账号与设置" to "me", "帮助与反馈" to "help"))
)

@Composable
private fun NativeHome(model: ShelfModel, report: String?, running: Boolean, offline: Boolean, inspect: () -> Unit,
                       open: (String) -> Unit) {
    var index by rememberSaveable { mutableIntStateOf(0) }
    val scroll = pages.map { rememberScrollState() }
    val page = pages[index]
    BackHandler(enabled = index != 0) { index = 0 }
    val account = model.account
    var guide by rememberSaveable { mutableStateOf(false) }
    var login by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(model.pending) { if (model.pending != null) login = true }
    LaunchedEffect(account?.owner) {
        if (account != null && login) { login = false; index = 3 }
    }
    val grid = key(account?.owner) { rememberShelfState() }
    var catalog by rememberSaveable { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().background(colorResource(R.color.lemo_bg_page)).safeDrawingPadding().imePadding(),
        horizontalAlignment = Alignment.CenterHorizontally) {
        if (login && account == null) {
            SignIn(model, offline, { login = false }, { open("login") })
            return@Column
        }
        val form = model.form
        if (form != null && form.owner == account?.owner) {
            key(form.owner, form.id) {
                ShelfEditor(model, form) {
                    index = 3
                    catalog = false
                    grid.selected = null
                    grid.tab = 0
                    grid.showDrafts = false
                    scope.launch { grid.grids[0].scrollToItem(0) }
                }
            }
            return@Column
        }
        if (catalog) {
            BackHandler { catalog = false }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Tool("‹ 返回") { catalog = false }
                Label("模型资料库", 18, bold = true)
                Spacer(Modifier.weight(1f))
                Tool("网页版", true) { open("kits") }
            }
            KitBrowser(Modifier.weight(1f).fillMaxWidth()) { kit ->
                if (account == null) login = true else {
                    model.edit()
                    model.form?.let { model.change(it.copy(name = kit.name.take(60), brand = kit.brand, releaseJan = kit.jan)) }
                }
            }
            return@Column
        }
        if (guide) {
            BackgroundGuide(model) { guide = false }
            return@Column
        }
        if (index == 3 && account != null) {
            ShelfScreen(Modifier.weight(1f), model, account, grid, offline, report, running, inspect,
                guide = { guide = true }) { open("cabinet") }
        } else {
            Column(Modifier.weight(1f).widthIn(max = 640.dp).fillMaxWidth().verticalScroll(scroll[index])
                .padding(horizontal = 16.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Image(painterResource(R.drawable.splash_logo), null, Modifier.size(40.dp))
                    Spacer(Modifier.width(12.dp))
                    Label(page.title, 23, bold = true)
                    Spacer(Modifier.weight(1f))
                    Label(if (BuildConfig.DEBUG) "原生预览" else "Android", 13, muted)
                }
                if (index == 2 && account != null) Primary("添加藏品", true) { model.edit() }
                if (index == 0 || index == 3 || index == 4) {
                    val home = index != 3
                    Column(Modifier.fillMaxWidth().background(soft, RoundedCornerShape(20.dp)).padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Label(account?.name ?: "随时查看你的收藏", 23, bold = true)
                        Label(if (account == null) "登录并同步展柜后，断网也能浏览已保存的藏品和照片。"
                            else "我的展柜保存在这台设备上，离线时也能查看。", 15)
                        Primary(if (account == null) "登录乐模" else "打开我的展柜", true) {
                            if (account == null) login = true else index = 3
                        }
                        if (index == 4 && account != null) Link("退出并切换账号") { model.logout() }
                        if (model.busy && account != null) Label("正在更新展柜，已保存的内容可继续浏览。", 14, muted)
                        if (model.notice.isNotEmpty()) Label(model.notice, 14)
                    }
                    if (index != 4 && account == null && BuildConfig.LEMO_HOST == "lemo67.com") Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(12.dp)).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Label("旧版展柜", 16, bold = true)
                        Label(when {
                            home -> "核对这台手机上的藏品、照片和制作记录。"
                            running -> "正在读取本机记录并逐张核对照片…"
                            else -> report ?: "只读检查当前账号的本机资料，不上传、不删除，原有展柜仍可使用。"
                        }, 15)
                        Action(Modifier.background(colorResource(R.color.lemo_primary), RoundedCornerShape(12.dp)),
                            solid = true, enabled = home || !running,
                            click = { if (home) index = 3 else inspect() }) { color ->
                            Box(Modifier.padding(horizontal = 16.dp).heightIn(min = 48.dp), contentAlignment = Alignment.Center) {
                                Label(when {
                                    home -> "查看迁移检查"
                                    running -> "检查中…"
                                    report != null -> "重新检查"
                                    else -> "开始检查"
                                }, 15, color, true)
                            }
                        }
                    }
                }
                if (index == 4) GuideEntry { guide = true }
                if (index == 0 || index == 4) key(account?.owner, index) {
                    InternationalCommunity(model, manage = index == 4, signIn = { login = true })
                }
                Label("在线服务由浏览器打开，需独立登录", 13, muted, true)
                if (offline) Label("当前离线，联网后请重新点选。仍可检查本机展柜。", 13, muted)
                Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(12.dp))) {
                    page.links.forEachIndexed { position, (label, path) ->
                        if (position > 0) Spacer(Modifier.padding(horizontal = 16.dp).fillMaxWidth().height(1.dp).background(divider))
                        Action(Modifier.fillMaxWidth(), click = { if (path == "kits") catalog = true else open(path) }, enabled = !model.busy) { color ->
                            Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                                Label(label, 15, color)
                                Spacer(Modifier.weight(1f))
                                Label("›", 17, color)
                            }
                        }
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().background(Color.White).padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically) {
            pages.forEachIndexed { i, tab ->
                val active = index == i
                val central = i == 2
                val base = Modifier.weight(1f).heightIn(min = 48.dp).semantics { selected = active }
                Action(base, click = { index = i }, normal = if (active) ink else muted) { color ->
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                        val frame = if (central) Modifier.background(colorResource(R.color.lemo_primary),
                            RoundedCornerShape(8.dp)).padding(horizontal = 12.dp) else Modifier
                        Image(tab.icon, null, frame.size(24.dp), colorFilter = ColorFilter.tint(
                            if (!central) color else if (color == colorResource(R.color.lemo_primary)) soft else Color.White))
                        Label(tab.label, 12, color, active)
                    }
                }
            }
        }
    }
}
