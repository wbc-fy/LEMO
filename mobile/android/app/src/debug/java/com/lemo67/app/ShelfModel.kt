package com.lemo67.app

import android.app.Application
import android.app.NotificationManager
import android.app.job.JobScheduler
import android.content.Context
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.room.InvalidationTracker
import androidx.work.WorkManager
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject

internal class ShelfModel(private val app: Application) : AndroidViewModel(app) {
    private val api = createApi()
    private val vault = SessionVault(app)
    private val marker = app.getSharedPreferences("native-handoff", Context.MODE_PRIVATE)
    val repo = ShelfRepository(app, api)
    var account by mutableStateOf<Account?>(null)
        private set
    var pending by mutableStateOf<Account?>(null)
        private set
    var onboarding by mutableStateOf(false)
        private set
    var notice by mutableStateOf("")
        private set
    var busy by mutableStateOf(false)
        private set
    var revision by mutableIntStateOf(0)
        private set
    private var work: Job? = null
    private var restored = false
    private var lastCheck = 0L
    private var attempt = 0
    private val editing = Mutex()
    var form by mutableStateOf<ShelfForm?>(null)
        private set
    var writing by mutableStateOf(false)
        private set
    var editorMessage by mutableStateOf("")
        private set
    var jobs by mutableStateOf<List<ShelfDatabase.Change>>(emptyList())
        private set
    var drafts by mutableStateOf<List<ShelfDatabase.Change>>(emptyList())
        private set
    private var activeOwner: String? = null
    private var reload: Job? = null
    private val updates = object : InvalidationTracker.Observer("mutations") {
        override fun onInvalidated(tables: Set<String>) {
            viewModelScope.launch { activeOwner?.let { readChanges(it) } }
        }
    }

    init { ShelfDatabase.open(app).invalidationTracker.addObserver(updates) }

    override fun onCleared() {
        ShelfDatabase.open(app).invalidationTracker.removeObserver(updates)
        super.onCleared()
    }

    private fun readChanges(owner: String, resume: Boolean = false) {
        reload?.cancel()
        reload = viewModelScope.launch {
            val (saved, queued) = withContext(Dispatchers.IO) {
                repo.dao.changes(owner, "draft") to repo.dao.changes(owner, "job")
            }
            if (account?.owner != owner) return@launch
            drafts = saved
            jobs = queued
            revision++
            if (resume && queued.any { it.state in retryStates }) {
                val scheduled = withContext(Dispatchers.IO) {
                    runCatching { ShelfRecovery.reconcile(app) }.isSuccess
                }
                if (!scheduled && account?.owner == owner) notice = "已保存到本机，请重新打开应用以继续同步。"
            }
        }
    }

    fun selectOwner(owner: String?) {
        if (activeOwner == owner) return
        activeOwner?.let {
            WorkManager.getInstance(app).cancelUniqueWork("shelf-$it")
            ShelfRecovery.disarm(app)
        }
        activeOwner = owner
        form = null
        editorMessage = ""
        drafts = emptyList()
        jobs = emptyList()
        reload?.cancel()
        if (owner != null) readChanges(owner, true)
    }

    fun edit(piece: ShelfDatabase.Piece? = null, draft: ShelfDatabase.Change? = null) {
        val owner = account?.owner ?: return
        if (writing) return
        val saved = draft ?: drafts.find { it.itemId == piece?.itemId }
        val queued = jobs.find { it.itemId == piece?.itemId }
        editorMessage = if (saved != null) "已恢复本机草稿" else ""
        form = try {
            when {
                saved != null -> ShelfForm.resume(saved)
                queued != null -> ShelfForm.resume(queued)
                piece != null -> ShelfForm.edit(piece)
                else -> ShelfForm.new(owner)
            }.also { require(it.owner == owner) }
        } catch (_: Exception) {
            notice = "无法读取这条记录，请刷新后再试。"
            null
        }
    }

    // 同一表单的自动保存与提交按点击顺序串行执行，离开编辑页也不会取消最后一次保存。
    fun change(next: ShelfForm) {
        if (writing || next.owner != account?.owner || next.id != form?.id) return
        form = next
        editorMessage = "正在保存…"
        viewModelScope.launch {
            editing.withLock {
                if (form !== next) return@withLock
                try {
                    withContext(Dispatchers.IO) { repo.dao.write(next.change(true)) }
                    if (form === next) editorMessage = "草稿已存本机"
                } catch (_: Exception) {
                    if (form === next) editorMessage = "本机保存失败，请检查存储空间"
                }
            }
        }
    }

    fun back(after: () -> Unit) {
        if (writing) return
        if (editorMessage.isBlank()) {
            form = null
            after()
        } else save(false, after)
    }

    fun save(submit: Boolean, after: () -> Unit) {
        val current = form ?: return
        if (writing || current.owner != account?.owner) return
        if (submit) current.validate()?.let { editorMessage = it; return }
        writing = true
        viewModelScope.launch {
            try {
                val accepted = editing.withLock {
                    withContext(Dispatchers.IO) { repo.saveLocal(app, current, submit) }
                }
                if (form !== current) return@launch
                if (accepted == LocalSave.BUSY) {
                    editorMessage = "草稿已保存。请先处理这件藏品的待同步版本。"
                    return@launch
                }
                form = null
                notice = when {
                    accepted == LocalSave.NEEDS_SCHEDULING -> "已保存到本机，请重新打开应用以继续同步。"
                    !submit -> "已存入本机草稿"
                    else -> ""
                }
                revision++
                after()
            } catch (_: Exception) {
                if (form === current) editorMessage = "保存未完成，请检查照片和本机空间。"
                else notice = "已保存到本机，请重新打开展柜以继续同步。"
            } finally { writing = false }
        }
    }

    fun retry(job: ShelfDatabase.Change) {
        if (job.owner != account?.owner) return
        viewModelScope.launch {
            withContext(Dispatchers.IO) {
                if (job.state == "blocked") repo.dao.progress(job.owner, job.itemId, job.version, "retry", job.receipt)
            }
            if (account?.owner == job.owner) {
                ShelfRecovery.arm(app)
                scheduleShelf(app, job.owner)
            }
        }
    }

    fun dismiss(change: ShelfDatabase.Change) {
        if (change.owner != account?.owner) return
        viewModelScope.launch(Dispatchers.IO) {
            repo.dao.remove(change.owner, change.itemId, change.kind, change.version)
            if (change.kind == "job") runCatching { ShelfRecovery.reconcile(app) }
        }
    }

    private fun stopOldTasks(keep: String? = null) {
        if (CabinetQueue.session?.owner != keep) {
            CabinetQueue.session = null
            app.getSystemService(JobScheduler::class.java)?.cancel(CabinetQueue.JOB)
        }
        val p = LemoPush.prefs(app)
        if (p.getString("owner", null) != keep) {
            p.edit().clear().apply()
            app.getSystemService(NotificationManager::class.java)?.cancel(LemoMessages.ID)
        }
    }

    private fun task(run: suspend () -> Unit) {
        if (busy) return
        val current = ++attempt
        busy = true
        notice = ""
        work = viewModelScope.launch {
            try { run() }
            catch (_: AccessDenied) {
                if (account == null && pending == null) notice = "登录被拒绝，请检查账号状态后重试。"
                else clear("账号状态已变更或登录已过期，请重新登录。")
            } catch (_: TimeoutCancellationException) {
                notice = "本机账号核对超时，请重试。"
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                notice = when {
                    e is ApiFailure && e.status == 429 -> "操作频繁，请稍后再试。"
                    e is ApiFailure && e.status == 400 -> "请检查账号、密码或验证码。"
                    account != null -> "未能更新，保留上次保存的收藏。请检查网络后重试。"
                    else -> "暂时无法完成验证，请检查网络后重试。"
                }
            } finally { if (current == attempt) busy = false }
        }
    }

    fun resume() {
        if (busy) return
        activeOwner?.let { readChanges(it, true) }
        val returning = BuildConfig.LEMO_HOST == "lemo67.com" && marker.getBoolean("active", false)
        if (restored && !returning && (account == null || !app.online() ||
                System.currentTimeMillis() - lastCheck < 60000)) return
        task {
            if (!restored) {
                val saved = withContext(Dispatchers.IO) { vault.restore() }
                if (!returning) account = saved
                restored = true
            }
            if (returning) {
                val previous = withContext(Dispatchers.IO) { vault.restore() }
                val web = LegacyProbe.webAccount(app)
                if (previous != null && previous.owner != web?.owner) {
                    clear("在线版已退出或切换账号，请重新登录。", clearWeb = false)
                    return@task
                }
                marker.edit().remove("active").apply()
                account = previous
                if (previous == null && web != null && app.online()) {
                    signIn { api.refresh(web) }
                    return@task
                }
            }
            if (account != null && app.online()) refreshNow()
        }
    }

    fun login(identity: String, secret: String, phone: Boolean) = task {
        signIn {
            if (phone) {
                val policies = app.assets.open("public/policies.json").bufferedReader().use { it.readText() }
                api.phone(identity, secret, JSONObject(policies).getString("revision"))
            } else api.password(identity, secret)
        }
    }

    fun useWebAccount() = task {
        val web = LegacyProbe.webAccount(app)
        if (web == null) notice = "本机在线版尚未登录，请使用账号登录。"
        else signIn { api.refresh(web) }
    }

    private suspend fun signIn(fetch: () -> Account) {
        val verified = withContext(Dispatchers.IO) { fetch() }
        if (authorize(verified)) sync(verified)
    }

    fun declare(band: String) = task { pending?.let { if (authorize(it, band)) sync(it) } }

    private suspend fun authorize(verified: Account, band: String? = null): Boolean {
        val status = withContext(Dispatchers.IO) { api.check(verified, band) }
        if (status.getBoolean("required") || status.getString("band") !in listOf("", "adult")) {
            account = null
            stopOldTasks()
            withContext(Dispatchers.IO) { vault.clear() }
            if (status.getBoolean("required")) {
                pending = verified
                onboarding = status.optBoolean("onboarding")
                notice = "请先确认年龄段。"
            } else {
                pending = null
                notice = "此账号需使用在线版的未成年人模式。"
                if (BuildConfig.LEMO_HOST == "lemo67.com") LegacyProbe.transfer(app, verified)
            }
            return false
        }
        stopOldTasks(verified.owner)
        withContext(Dispatchers.IO) { vault.save(verified) }
        pending = null
        account = verified
        lastCheck = System.currentTimeMillis()
        return true
    }

    private suspend fun refreshNow() {
        val previous = account ?: return
        val fresh = withContext(Dispatchers.IO) { api.refresh(previous) }
        if (authorize(fresh)) sync(fresh)
    }

    private suspend fun sync(session: Account) {
        withContext(Dispatchers.IO) {
            repo.pull(session) { withContext(Dispatchers.Main) { revision++ } }
        }
        revision++
    }

    fun refresh() = task { refreshNow() }

    // 仅向账号服务查询是否开通。社区授权、换票和撤回由独立浏览器页面处理。
    suspend fun communityAvailable(current: Account, manage: Boolean): Boolean {
        if (account !== current || busy) return false
        val status = withContext(Dispatchers.IO) {
            if (vault.restore()?.owner != current.owner) return@withContext null
            api.json("/api/lemo/international/account", current.token, JSONObject().put("action", "status"))
        }
        return account === current && status != null && communityAllowed(status, manage)
    }

    fun openWeb(start: () -> Unit) = task {
        check(BuildConfig.LEMO_HOST == "lemo67.com")
        val current = account
        if (current != null) {
            val fresh = withContext(Dispatchers.IO) { api.refresh(current) }
            if (!authorize(fresh)) return@task
            LegacyProbe.transfer(app, fresh)
        } else pending?.let { LegacyProbe.transfer(app, it) }
        withContext(Dispatchers.IO) { check(marker.edit().putBoolean("active", true).commit()) }
        start()
    }

    fun logout() {
        selectOwner(null)
        val previous = work
        previous?.cancel()
        attempt++
        busy = false
        account = null
        pending = null
        stopOldTasks()
        task {
            previous?.join()
            clear("已退出登录，本机收藏仅本人重新登录后可见。")
        }
    }

    private suspend fun clear(message: String, clearWeb: Boolean = true) {
        selectOwner(null)
        account = null
        pending = null
        stopOldTasks()
        withContext(Dispatchers.IO) { vault.clear() }
        marker.edit().remove("active").apply()
        notice = message
        if (clearWeb && BuildConfig.LEMO_HOST == "lemo67.com") {
            try { LegacyProbe.transfer(app, null) } catch (_: Exception) {
                notice = "已退出原生账号，请在在线版确认退出。"
            }
        }
    }

    companion object {
        @androidx.annotation.VisibleForTesting
        internal var createApi: () -> NativeApi = { NativeApi() }
    }
}
