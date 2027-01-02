package com.lemo67.app

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

internal data class HandoffResult(val added: Int, val repeated: Int, val review: Int)

// 与社区浏览及后台同步完全隔离。固定接收方只收到单次票，不携带工具站登录令牌。
private class SiteLookup : NativeApi() {
    override val base = "https://api.lemo67.net"
    fun redeem(code: String): String {
        require(code.matches(Regex("[a-zA-Z0-9]{48}")))
        return json("/api/lemo/international/legacy-owner", null, JSONObject().put("code", code)).getString("site")
    }
}

private fun legacySite(context: Context, account: Account): String {
    check(canMigrate && BuildConfig.NATIVE_BASE == "https://api.lemo67.com")
    val api = NativeApi()
    fun action(name: String, revision: String? = null) = api.json("/api/lemo/international/account", account.token,
        JSONObject().put("action", name).put("revision", revision))
    check(SessionVault(context).restore()?.owner == account.owner)
    val status = action("status")
    check(status.getBoolean("accepted") && status.optString("reason").isEmpty() &&
        status.getJSONObject("notice").getString("origin") == "https://lemo67.net")
    val code = action("issue", status.getString("revision")).getString("code")
    return SiteLookup().redeem(code).also {
        check(it != account.owner && it.matches(Regex("[a-z0-9]{15}")))
    }
}

internal suspend fun migrateShelf(context: Context, repo: ShelfRepository, account: Account,
                                  active: () -> Boolean): HandoffResult = withContext(Dispatchers.IO) {
    check(canMigrate && active())
    val site = legacySite(context, account)
    check(active())
    repo.pull(account)
    ShelfRepository.writes.withLock {
        withTimeout(180_000) {
            val directory = File(context.noBackupFilesDir, "shelf-handoff/${account.owner}/$site")
            check(active())
            val manifest = LegacyProbe.archive(context, site, account.owner, directory)
            repo.acceptLegacy(account.owner, site, manifest, directory) {
                // 长时间复制后重新核对授权。切号、撤权、映射变化均不提交。
                check(active() && legacySite(context, account) == site && active())
            }
        }
    }
}

private fun JSONArray.rows() = (0 until length()).map { getJSONObject(it) }

// 图片和归档先写入，最后在同一个 Room 事务保存标记及草稿。旧版始终拥有原件。
internal suspend fun ShelfRepository.acceptLegacy(owner: String, site: String, manifest: JSONObject,
                                                  directory: File, authorize: () -> Unit): HandoffResult {
    require(ownerPattern.matches(owner) && ownerPattern.matches(site) && owner != site &&
        manifest.getString("owner") == owner && manifest.getString("site") == site && manifest.getInt("version") == 2)
    val drafts = mutableListOf<ShelfDatabase.Change>()
    val marks = mutableListOf<ShelfDatabase.Change>()
    var repeated = 0
    var review = 0
    val planned = mutableSetOf<String>()
    val tasks = manifest.getJSONArray("tasks").rows().associateBy { it.getJSONObject("item").getString("id") }
    val native = manifest.getJSONObject("native")
    val issues = manifest.getJSONArray("review").strings().toSet()
    fun occupied(id: String) = dao.change(owner,id,"draft") != null || dao.change(owner,id,"job") != null || id in planned

    val coroutine = currentCoroutineContext()
    fun frames(images: JSONArray): List<Frame> = images.rows().map { image ->
        coroutine.ensureActive()
        val digest = image.getString("blob")
        require(digest.matches(Regex("[a-zA-Z0-9_-]{43}")))
        val file = File(directory, "$digest.bin")
        check(file.length() == image.getLong("size") && file.length() in 1..5242880L)
        importPicture(owner) { file.inputStream() }
    }

    fun receive(key: String, source: JSONObject, make: () -> ShelfDatabase.Change?) {
        coroutine.ensureActive()
        val version = legacyHash(source.toString())
        val item = "$site:$key"
        val old = dao.change(owner, item, "legacy")
        if (old != null) {
            if (old.version != version) review++ else repeated++
            return
        }
        val draft = make()
        // 冲突只保留在归档。用户核对后仍可重新演练，不能提前消费掉来源。
        if (draft == null) {
            review++
            return
        }
        check(draft.owner == owner && planned.add(draft.itemId))
        drafts.add(draft)
        marks.add(ShelfDatabase.Change().apply {
            this.owner = owner
            itemId = item
            kind = "legacy"
            this.version = version
            state = "draft"
            detail = draft.itemId
        })
    }
    fun stage(key: String, source: JSONObject, make: () -> ShelfForm?) = receive(key,source) {
        make()?.change(true)?.apply { title = "旧版待核对 · $title" }
    }
    fun blocked(values: JSONObject) = values.optString("kitId").let { it.isNotEmpty() && !it.matches(Regex("[a-z0-9]{15}")) }

    for ((id, task) in tasks) {
        val item = task.getJSONObject("item")
        require(legacyItem.matches(id) && item.getString("ownerId") == owner)
        stage("queue:$id", task) {
            if (id in issues || blocked(item) ||
                occupied(id) || dao.remote(owner,id) != null) return@stage null
            val values = JSONObject(item.toString()).put("modNote", task.optString("modNote"))
            task.optJSONArray("parts")?.takeIf { it.length() > 0 }?.let { values.put("modPartIds",it) }
            legacyForm(owner,id,values,frames(task.getJSONArray("images")),task.optInt("coverIndex",0))
        }
    }
    // 单独留在 SQLite 的未发任务只恢复为私有草稿，缺件或回执不明确时留在归档。
    for (id in native.keys()) if (id !in tasks) {
        val task = native.getJSONObject(id)
        val row = task.getJSONObject("row")
        require(row.getString("ownerId") == owner && row.getString("legacyId") == id && legacyItem.matches(id))
        stage("queue:$id", task) {
            val blobs = task.getJSONArray("blobs")
            if (task.getInt("done") != 0 || blocked(row) || occupied(id) || dao.remote(owner,id) != null ||
                blobs.length() !in 1..9 || blobs.length() != task.getJSONArray("types").length() ||
                (0 until blobs.length()).any { blobs.isNull(it) }) return@stage null
            val images = JSONArray()
            for (digest in blobs.strings()) {
                require(digest.matches(Regex("[a-zA-Z0-9_-]{43}")))
                images.put(JSONObject().put("blob", digest).put("size", File(directory, "$digest.bin").length()))
            }
            legacyForm(owner,id,row,frames(images),task.getInt("coverIndex"))
        }
    }
    // 缓存可能属于云端已删除的记录。禁止按快照重新创建。
    for (id in manifest.getJSONArray("saved").strings()) {
        if (id !in tasks && !native.has(id) && dao.remote(owner,id) == null) review++
    }
    manifest.optJSONObject("draft")?.let { data ->
        stage("new", data) {
            val id = "om_" + legacyHash("$site:new:" + data.toString()).take(32)
            if (occupied(id) || blocked(data) || dao.remote(owner,id) != null) null
            else legacyForm(owner,id,data,emptyList(),0)
        }
    }
    manifest.optJSONObject("setDraft")?.let { data ->
        receive("set",data) {
            val key = "set_" + legacyHash("$owner:$site:set").take(32)
            if (occupied(key)) null else collectionDraft(owner,key,data)
        }
    }
    for (edit in manifest.getJSONArray("edits").rows()) {
        val id = edit.getString("id")
        stage("edit:$id", edit) {
            if (occupied(id)) return@stage null
            val row = dao.remote(owner,id) ?: return@stage null
            restoreEdit(ShelfForm.edit(row), edit, frames(edit.getJSONArray("images")))
        }
    }
    currentCoroutineContext().ensureActive()
    authorize()
    currentCoroutineContext().ensureActive()
    dao.takeLegacy(marks,drafts)
    return HandoffResult(drafts.size, repeated, review)
}
