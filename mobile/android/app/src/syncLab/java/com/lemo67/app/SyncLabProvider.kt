package com.lemo67.app

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Binder
import android.os.Bundle
import android.graphics.Bitmap
import android.util.Base64
import android.os.Process
import androidx.work.WorkManager
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.security.MessageDigest

/** 只编入独立验收包。没有界面、生产凭据或人工触发 Worker 的入口。 */
class SyncLabProvider : ContentProvider() {
    override fun onCreate() = true
    override fun query(uri: Uri, projection: Array<out String>?, selection: String?,
                       selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0
    override fun getType(uri: Uri): String? = null

    override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
        check(Binder.getCallingUid() == 2000)
        val context = checkNotNull(context)
        check(context.packageName == "com.lemo67.app.synclab" && BuildConfig.NATIVE_BASE == "http://127.0.0.1:18725")
        val caller = Binder.clearCallingIdentity()
        try {
            val value = try {
                exercise(context.applicationContext, method).put("pid", Process.myPid())
            } catch (e: Exception) {
                val line = e.stackTrace.firstOrNull { it.className.startsWith("com.lemo67.app") }
                JSONObject().put("failure", e.javaClass.simpleName + "@" + line?.lineNumber)
            }
            return Bundle().apply { putString("sample", Base64.encodeToString(value.toString().toByteArray(), Base64.NO_WRAP)) }
        } finally { Binder.restoreCallingIdentity(caller) }
    }

    private fun exercise(context: Context, step: String): JSONObject {
        val api = NativeApi()
        val repo = ShelfRepository(context, api)
        val dao = repo.dao
        val vault = SessionVault(context)
        if (step == "seed") {
            check(vault.restore() == null)
            val seed = api.json("/lab/seed")
            val account = api.password("syncfixture", seed.getString("password"))
            check(!api.check(account).getBoolean("required"))
            vault.save(account)
            runBlocking { repo.pull(account) }
            check(dao.count(account.owner, "owned_models") == 1)
            return JSONObject().put("ready", true).put("online", context.online())
        }
        val owner = checkNotNull(vault.restore()).owner
        if (step == "enqueue") {
            // 地址必须实际断开。不能拿在线直写来代替断网提交。
            try { api.json("/lab/ping"); error("测试后端尚未断开") } catch (_: IOException) {}
            check(dao.changes(owner, "job").isEmpty())
            val original = ShelfForm.edit(checkNotNull(dao.remote(owner, "om_existing")))
            for ((i, item) in listOf(ShelfForm.new(owner), original).withIndex()) {
                val frames = List(9) { n ->
                    val bytes = image(9 * i + n)
                    repo.importPicture(owner) { bytes.inputStream() }
                }
                val form = item.copy(name = if (i == 0) "离线新增" else "离线修改",
                    note = "离线备注$i", frames = frames, cover = 6, boxes = "2", price = "65.5")
                check(repo.saveLocal(context, form, true) == LocalSave.SAVED)
            }
            check(dao.changes(owner, "job").size == 2)
            check(dao.changes(owner, "draft").isEmpty())
            check(repo.saveLocal(context, original.copy(name = "另存的草稿"), false) == LocalSave.SAVED)
        } else check(step == "inspect")
        val jobs = dao.changes(owner, "job")
        val rows = dao.page(owner, "owned_models", 10, 0)
        val files = JSONObject()
        for (piece in rows) {
            val pending = jobs.find { it.itemId == piece.itemId }
            val form = if (pending == null) ShelfForm.edit(piece) else ShelfForm.resume(pending)
            files.put(form.name, JSONArray(form.frames.map {
                MessageDigest.getInstance("SHA-256").digest(repo.photo(owner, it.key).readBytes())
                    .joinToString("") { b -> "%02x".format(b) }
            }))
        }
        val tasks = WorkManager.getInstance(context).getWorkInfosForUniqueWork("shelf-$owner").get()
        val network = context.getSystemService(ConnectivityManager::class.java)
        val active = network?.activeNetwork?.let { network.getNetworkCapabilities(it) }
        return JSONObject().put("online", context.online()).put("files", files).put("count", rows.size)
            .put("advertised", active?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true)
            .put("vpn", active?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true)
            .put("persisted", ShelfWakeJob.registered(context))
            .put("events", JSONObject(context.getSharedPreferences("wake-check", Context.MODE_PRIVATE).all))
            .put("drafts", JSONArray(dao.changes(owner, "draft").map { it.title }))
            .put("states", JSONArray(jobs.map { it.state })).put("tasks", JSONArray(tasks.map { it.state.name }))
    }

    private fun image(seed: Int): ByteArray {
        val pixels = IntArray(320 * 240) { p ->
            0xff000000.toInt() or ((seed * 13) shl 16) or ((p % 256) shl 8) or ((p / 320) % 256)
        }
        val bitmap = Bitmap.createBitmap(pixels, 320, 240, Bitmap.Config.ARGB_8888)
        return try {
            val bytes = ByteArrayOutputStream()
            check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes))
            bytes.toByteArray()
        } finally { bitmap.recycle() }
    }
}
