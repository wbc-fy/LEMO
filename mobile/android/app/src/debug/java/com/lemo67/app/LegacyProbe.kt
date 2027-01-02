package com.lemo67.app

import android.annotation.SuppressLint
import android.content.Context
import android.util.Base64
import android.webkit.WebView
import android.webkit.WebViewClient
import com.getcapacitor.CapConfig
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.coroutines.resume

/** 只读演练。仅由用户点击触发，不读取网页密码或向网页提供原生接口。 */
internal object LegacyProbe {
    private val lock = Mutex()

    /** 只在固定来源、禁联网的本地文档中交接会话。绝不向远程页面注入脚本或凭据。 */
    private suspend fun session(context: Context, script: String): String = lock.withLock {
        check(BuildConfig.LEMO_HOST == "lemo67.com")
        withTimeout(12000) {
            withContext(Dispatchers.Main) {
                val view = WebView(context)
                try {
                    prepare(view, "void 0")
                    view.eval(script)
                } finally { view.destroy() }
            }
        }
    }

    suspend fun webAccount(context: Context): Account? {
        val raw = session(context, "JSON.parse(localStorage.getItem('lemo.pb.auth') || 'null')")
        if (raw == "null") return null
        return Account(JSONObject(raw))
    }

    suspend fun transfer(context: Context, account: Account?) {
        val script = if (account == null) {
            "localStorage.removeItem('lemo.pb.auth');localStorage.setItem('lemo.auth.choice','out');" +
                "localStorage.getItem('lemo.pb.auth') === null"
        } else {
            val auth = JSONObject.quote(account.auth.toString())
            "localStorage.setItem('lemo.pb.auth',$auth);localStorage.setItem('lemo.auth.choice','user');" +
                "JSON.parse(localStorage.getItem('lemo.pb.auth')).record.id === '${account.owner}'"
        }
        check(session(context, script) == "true")
    }

    suspend fun inspect(context: Context, expectedOwner: String? = null): Inventory? = lock.withLock {
        withTimeout(120_000) {
            // 只读试算。国际端不得回落到单站身份，也不把站点内容写入工具账号目录。
            val paired = BuildConfig.LEMO_HOST != "lemo67.com"
            if (paired) require(expectedOwner != null && ownerPattern.matches(expectedOwner))
            val reader = withContext(Dispatchers.IO) {
                context.assets.open("legacy-cabinet.js").bufferedReader().use { it.readText() }
            }
            withContext(Dispatchers.Main) {
                val view = WebView(context)
                try {
                    val setup = if (paired) "window.expectedToolOwner = " + JSONObject.quote(expectedOwner) + ";" else ""
                    prepare(view, setup + reader)
                    val manifest = JSONObject(String(readPart(view, 16 * 1024 * 1024), Charsets.UTF_8))
                    if (paired) {
                        check(manifest.getBoolean("previewOnly") && next(view).optBoolean("end"))
                        val pending = manifest.getInt("pending")
                        return@withContext Inventory(manifest.getInt("saved"), pending, manifest.getInt("photos"),
                            0, pending, false, manifest.getInt("drafts"))
                    }
                    if (manifest.optBoolean("signedOut")) return@withContext null
                    if (expectedOwner != null) check(manifest.getString("owner") == expectedOwner)
                    val archive = CabinetArchive(context, manifest)
                    withContext(Dispatchers.IO) {
                        archive.importWeb { size ->
                            withContext(Dispatchers.Main) { readPart(view, size) }
                        }
                        archive.importNative()
                    }
                    check(next(view).optBoolean("end"))
                    withContext(Dispatchers.IO) {
                        currentCoroutineContext().ensureActive()
                        archive.commit()
                    }
                } finally {
                    view.destroy()
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private suspend fun prepare(view: WebView, reader: String) {
        val origin = CapConfig.loadDefault(view.context).serverUrl
        check(origin == "https://${BuildConfig.LEMO_HOST}/")
        val ready = CompletableDeferred<Unit>()
        view.settings.apply {
            blockNetworkLoads = true
            allowContentAccess = false
            allowFileAccess = false
            domStorageEnabled = true
            javaScriptEnabled = true
        }
        view.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) {
                ready.complete(Unit)
            }
        }
        // 用旧站点的 origin 访问同一份存储，HTML 与脚本均来自安装包。
        view.loadDataWithBaseURL(origin, "<!doctype html><title>LEMO</title>", "text/html", "UTF-8", origin)
        ready.await()
        // historyUrl 是展示地址。真正决定存储隔离的是文档的有效来源。
        check(view.eval("window.origin === 'https://${BuildConfig.LEMO_HOST}' && window === top") == "true")
        view.eval(reader)
    }

    private suspend fun WebView.eval(script: String): String =
        suspendCancellableCoroutine { continuation ->
            evaluateJavascript(script) { continuation.resume(it) }
        }

    private suspend fun next(view: WebView): JSONObject {
        while (true) {
            val value = view.eval("window.transfer || null")
            if (value != "null") return JSONObject(value).also { check(!it.optBoolean("error")) }
            delay(10)
        }
    }

    private suspend fun readPart(view: WebView, max: Int): ByteArray {
        val bytes = ByteArrayOutputStream()
        do {
            val part = next(view)
            val data = Base64.decode(part.getString("data"), Base64.NO_WRAP)
            check(data.isNotEmpty() && bytes.size() + data.size <= max)
            bytes.write(data)
            view.eval("window.advance(); void 0")
        } while (!part.getBoolean("last"))
        return bytes.toByteArray()
    }
}
