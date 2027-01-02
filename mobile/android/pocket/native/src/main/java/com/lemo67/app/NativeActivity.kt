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
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import org.json.JSONObject
import kotlinx.coroutines.launch

/** 仅保留原生展柜与资料库。网页链接使用原版独立浏览器登录。 */
class NativeActivity : ComponentActivity() {
    private val model by viewModels<ShelfModel>()
    private var ready by mutableStateOf(false)
    private var offline by mutableStateOf(false)
    private var touched by mutableLongStateOf(0L)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val policy = assets.open("public/policies.json").bufferedReader().use { JSONObject(it.readText()) }
        val revision = policy.getString("revision")
        val prefs = getPreferences(MODE_PRIVATE)
        ready = prefs.getString("accepted", null) == revision
        setContent {
            Box(Modifier.fillMaxSize().background(colorResource(R.color.lemo_bg_page))
                .safeDrawingPadding().imePadding(), contentAlignment = Alignment.TopCenter) {
                if (!ready) {
                    Agreement(policy, ::finish) {
                        prefs.edit().putString("accepted", revision).apply()
                        ready = true
                        model.resume()
                    }
                } else {
                    PocketHome(model, offline, touched, ::open)
                }
            }
        }
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        touched = android.os.SystemClock.elapsedRealtime()
    }

    private fun open(path: String) {
        val host = when (path) {
            "login" -> "lemo67.com"
            "kits", "cabinet" -> BuildConfig.LEMO_HOST
            else -> return
        }
        offline = !online()
        if (offline) {
            Toast.makeText(this, "当前离线，联网后请重试。", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://$host/$path")))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "没有可用的浏览器", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onResume() {
        super.onResume()
        offline = false
        if (ready) model.resume()
    }
}

@Composable
private fun Agreement(policy: JSONObject, exit: () -> Unit, accept: () -> Unit) {
    Column(Modifier.widthIn(max = 560.dp).fillMaxSize().padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Label("欢迎使用乐模随身", 23, bold = true)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Label("更新于 " + policy.getString("revision"), 13, muted)
            for (key in listOf("privacy", "terms")) {
                val doc = policy.getJSONObject(key)
                Label(doc.getString("title"), 20, bold = true)
                val sections = doc.getJSONArray("sections")
                for (i in 0 until sections.length()) {
                    val pair = sections.getJSONArray(i)
                    Label(pair.getString(0), 16, bold = true)
                    Label(pair.getString(1), 15)
                }
            }
        }
        Primary("同意并进入", true, accept)
        Link("不同意并退出", click = exit)
    }
}

@Composable
private fun PocketHome(model: ShelfModel, offline: Boolean, touched: Long, open: (String) -> Unit) {
    val account = model.account
    var catalog by rememberSaveable { mutableStateOf(false) }
    var guide by rememberSaveable { mutableStateOf(false) }
    var login by rememberSaveable { mutableStateOf(false) }
    var pendingKit by rememberSaveable { mutableStateOf<KitSelection?>(null) }
    val grid = key(account?.owner) { rememberShelfState() }
    val holder = rememberSaveableStateHolder()
    val scope = rememberCoroutineScope()
    fun add(kit: KitSelection) {
        model.edit()
        model.form?.let { model.change(kit.prefill(it)) }
    }
    LaunchedEffect(account?.owner, login) {
        model.selectOwner(account?.owner)
        if (account != null && login) {
            login = false
            pendingKit?.let { add(it) }
            pendingKit = null
        }
    }
    LaunchedEffect(model.pending) { if (model.pending != null) login = true }
    if (login && account == null) {
        SignIn(model, offline, { login = false; pendingKit = null }, { open("login") })
        return
    }
    val form = model.form
    if (form != null && form.owner == account?.owner) {
        key(form.owner, form.id) {
            ShelfEditor(model, form) {
                catalog = false
                grid.selected = null
                grid.tab = 0
                grid.showDrafts = false
                scope.launch { grid.grids[0].scrollToItem(0) }
            }
        }
        return
    }
    if (guide) {
        BackgroundGuide(model) { guide = false }
        return
    }
    BackHandler(enabled = catalog) { catalog = false }
    Column(Modifier.widthIn(max = 640.dp).fillMaxSize()) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            Column(Modifier.fillMaxSize()) {
                if (catalog) {
                    holder.SaveableStateProvider("kits") {
                        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Label("模型资料库", 18, bold = true)
                            Spacer(Modifier.weight(1f))
                            Tool("网页版", true) { open("kits") }
                        }
                        KitBrowser(Modifier.weight(1f).fillMaxWidth()) { kit ->
                            val choice = KitSelection(kit)
                            if (account == null) { pendingKit = choice; login = true }
                            else add(choice)
                        }
                    }
                } else if (account != null) {
                    ShelfScreen(Modifier.weight(1f), model, account, grid, offline, null, false, {},
                        guide = { guide = true }) { open("cabinet") }
                    if (grid.selected == null && !grid.showDrafts) {
                        Link("退出并切换账号", !model.busy) { model.logout() }
                    }
                } else {
                    Column(Modifier.weight(1f).widthIn(max = 640.dp).fillMaxWidth().verticalScroll(rememberScrollState())
                        .padding(horizontal = 16.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Image(painterResource(R.drawable.splash_logo), null, Modifier.size(40.dp))
                            Spacer(Modifier.width(12.dp))
                            Label("我的展柜", 23, bold = true)
                            Spacer(Modifier.weight(1f))
                        }
                        Column(Modifier.fillMaxWidth().background(soft, RoundedCornerShape(20.dp)).padding(24.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Label("随时查看你的收藏", 23, bold = true)
                            Label("登录并同步展柜后，断网也能浏览已保存的藏品和照片。", 15)
                            Primary("登录乐模", true) { login = true }
                            if (model.notice.isNotEmpty()) Label(model.notice, 14)
                        }
                    }
                }
            }
            if (catalog || (grid.selected == null && !grid.showDrafts)) Xiaole(touched)
        }
        Row(Modifier.fillMaxWidth().background(Color.White).padding(vertical = 8.dp)) {
            Tab("展柜", Icons.AutoMirrored.Filled.List, !catalog) { catalog = false }
            Tab("模型库", Icons.Default.Search, catalog) { catalog = true }
        }
    }
}

@Composable
private fun RowScope.Tab(title: String, icon: ImageVector, active: Boolean, select: () -> Unit) {
    Action(Modifier.weight(1f).heightIn(min = 48.dp).semantics { selected = active },
        click = select, normal = if (active) ink else muted) { color ->
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Image(icon, null, Modifier.size(24.dp), colorFilter = ColorFilter.tint(color))
            Label(title, 12, color, active)
        }
    }
}
