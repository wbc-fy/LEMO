package com.lemo67.app

import android.app.Application
import android.app.NotificationManager
import android.app.job.JobScheduler
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.*
import org.json.JSONObject

internal fun Context.online(): Boolean {
    val network = getSystemService(ConnectivityManager::class.java)
    return network?.activeNetwork?.let { network.getNetworkCapabilities(it) }
        ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
}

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
        val returning = marker.getBoolean("active", false)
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
                LegacyProbe.transfer(app, verified)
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

    fun openWeb(start: () -> Unit) = task {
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
        account = null
        pending = null
        stopOldTasks()
        withContext(Dispatchers.IO) { vault.clear() }
        marker.edit().remove("active").apply()
        notice = message
        if (clearWeb) {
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
