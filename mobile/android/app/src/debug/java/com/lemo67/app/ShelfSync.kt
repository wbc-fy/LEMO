package com.lemo67.app

import android.content.Context
import android.net.Uri
import android.os.Build
import androidx.startup.Initializer
import androidx.work.*
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

private const val MODELS = "/api/collections/owned_models/records"
private const val PARTS = "/api/collections/owned_model_parts/records"
private class Changed : Exception()
private class NeedsAttention : Exception()

/** 与旧版 CabinetQueue 的 67509 号任务分离。仅在原生包替换默认初始化器。 */
class ShelfInitializer : Initializer<WorkManager> {
    override fun create(context: Context): WorkManager {
        WorkManager.initialize(context, Configuration.Builder().setJobSchedulerJobIdRange(100000, 199999).build())
        return WorkManager.getInstance(context)
    }

    override fun dependencies() = emptyList<Class<out Initializer<*>>>()
}

internal fun scheduleShelf(context: Context, owner: String, policy: ExistingWorkPolicy = ExistingWorkPolicy.APPEND_OR_REPLACE): Operation {
    val request = OneTimeWorkRequestBuilder<ShelfWorker>()
        .setInputData(workDataOf("owner" to owner))
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
        .apply {
            // Android 12 起用户主动保存可使用系统加急配额，额度不足时仍保留普通任务。
            if (Build.VERSION.SDK_INT >= 31) setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
        }
        .build()
    return WorkManager.getInstance(context).enqueueUniqueWork("shelf-$owner", policy, request)
}

internal enum class LocalSave { SAVED, BUSY, NEEDS_SCHEDULING }

/** 在 IO 线程完成本地提交和系统任务登记，返回页面或取消界面协程不能跳过登记步骤。 */
internal fun ShelfRepository.saveLocal(context: Context, form: ShelfForm, submit: Boolean): LocalSave {
    val draft = form.change(true)
    dao.write(draft)
    if (!submit) return LocalSave.SAVED
    require(form.validate() == null)
    val next = form.forSubmit(dao)
    for (frame in next.frames.filter { it.remote.isEmpty() }) check(photo(form.owner, frame.key).length() > 0)
    if (!dao.submit(next.change(false), draft.version, next.parentVersion)) return LocalSave.BUSY
    return try {
        // 已落库后即使系统拒绝调度也不能再次新建。重新登录或回到前台会从 Room 补排。
        ShelfRecovery.arm(context)
        scheduleShelf(context, form.owner).result.get(8, TimeUnit.SECONDS)
        LocalSave.SAVED
    } catch (_: Exception) { LocalSave.NEEDS_SCHEDULING }
}

internal enum class ShelfOutcome { COMPLETE, RETRY, DENIED }

class ShelfWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val owner = inputData.getString("owner") ?: return@withContext Result.failure()
        ShelfRecovery.trace(applicationContext, "worker")
        val outcome = sync(owner)
        runCatching { ShelfRecovery.workerFinished(applicationContext, owner, outcome, runAttemptCount == 0) }
        if (outcome == ShelfOutcome.RETRY) Result.retry() else Result.success()
    }

    private suspend fun sync(owner: String): ShelfOutcome {
        val api = ShelfModel.createApi()
        val repo = ShelfRepository(applicationContext, api)
        val vault = SessionVault(applicationContext)
        // 已获得系统执行机会时，给瞬断和丢回执两次短重试。每次重新读回执和云端版本，
        // 不持有展柜写锁等待。持续失败交给系统退避，撤销授权或切号立即结束。
        for (pause in listOf(0L, 2000L, 5000L)) {
            delay(pause)
            if (isStopped) return ShelfOutcome.RETRY
            val saved = vault.restore()?.takeIf { it.owner == owner } ?: return ShelfOutcome.COMPLETE
            if (repo.dao.changes(owner, "job").none { it.state in retryStates }) return ShelfOutcome.COMPLETE
            try {
                val verified = api.refresh(saved)
                val access = api.check(verified)
                if (access.getBoolean("required") || access.getString("band") !in listOf("", "adult")) return ShelfOutcome.DENIED
                val writer = ShelfSync(applicationContext, repo, api, verified) {
                    !isStopped && vault.restore()?.owner == owner
                }
                if (!writer.drain()) return ShelfOutcome.COMPLETE
                if (writer.throttled) return ShelfOutcome.RETRY
            } catch (e: CancellationException) { throw e }
            catch (_: AccessDenied) { return ShelfOutcome.DENIED }
            catch (e: ApiFailure) {
                if (e.status < 500) return ShelfOutcome.RETRY
            } catch (_: Exception) { return ShelfOutcome.RETRY }
        }
        return ShelfOutcome.RETRY
    }
}

internal val retryStates = setOf("queued", "working", "retry")

/** 每个请求前复核账号。写入回执属于特定提交版本，不能删除后来保存的草稿。 */
internal class ShelfSync(
    private val context: Context, private val repo: ShelfRepository, private val api: NativeApi,
    private val account: Account, private val active: () -> Boolean
) {
    private val dao = repo.dao
    private val owner = account.owner
    private val token = account.token
    var throttled = false
        private set

    private suspend fun checkOwner() {
        currentCoroutineContext().ensureActive()
        if (!active()) throw AccessDenied()
    }

    suspend fun drain(): Boolean = ShelfRepository.writes.withLock {
        var retry = false
        for (job in dao.changes(owner, "job").asReversed()) {
            if (job.state !in retryStates) continue
            checkOwner()
            if (!progress(job, "working")) continue
            try { send(job) }
            catch (e: CancellationException) { throw e }
            catch (_: Changed) { progress(job, "conflict") }
            catch (_: AccessDenied) { progress(job, "retry"); throw AccessDenied() }
            catch (e: Exception) {
                if (e is ApiFailure && e.cabinetConflict) {
                    progress(job, "conflict")
                    continue
                }
                if (e is ApiFailure && e.status == 429) throttled = true
                val temporary = when (e) {
                    is ApiFailure -> e.status < 0 || e.status == 408 || e.status == 429 || e.status >= 500
                    is IOException -> true
                    else -> false
                }
                progress(job, if (temporary) "retry" else "blocked")
                if (temporary) retry = true
            }
        }
        retry
    }

    private fun progress(job: ShelfDatabase.Change, state: String) =
        dao.progress(owner, job.itemId, job.version, state, job.receipt) == 1

    private fun remember(job: ShelfDatabase.Change, remote: JSONObject, stage: String) {
        job.receipt = JSONObject().put("stage", stage).put("row", remote).toString()
        check(progress(job, "working"))
    }

    private suspend fun lookup(form: ShelfForm): JSONObject? {
        checkOwner()
        if (!form.isNew) {
            val id = form.original.getString("id")
            require(ownerPattern.matches(id))
            return try { api.json("$MODELS/$id", token) }
            catch (e: ApiFailure) { if (e.status == 404) throw Changed() else throw e }
        }
        require(form.id.matches(Regex("om_[0-9a-f]{32}")) ||
            (form.original.has("_legacyRow") && legacyItem.matches(form.id) &&
                form.recordId == legacyRecord(owner, form.id)))
        val filter = Uri.encode("ownerId='$owner' && legacyId='${form.id}'")
        val list = api.json("$MODELS?filter=$filter&perPage=2", token).getJSONArray("items")
        if (list.length() > 1) throw Changed()
        return list.optJSONObject(0)
    }

    private fun sameFields(row: JSONObject, body: JSONObject): Boolean =
        body.keys().asSequence().all { key ->
            when (key) {
                "price", "boxes" -> row.optDouble(key, 0.0) == body.optDouble(key, 0.0)
                "addedAt" -> row.optString(key).take(10) == body.getString(key).take(10)
                "isPublic" -> row.opt(key) == body.getBoolean(key)
                "cover" -> !body.has("cover") || body.has("legacyId") ||
                    row.optJSONObject("cover")?.let { cover ->
                        val wanted = body.getJSONObject("cover")
                        cover.optJSONArray("gradient")?.toString() == wanted.optJSONArray("gradient")?.toString() &&
                            cover.optString("emoji") == wanted.optString("emoji")
                    } == true
                else -> row.optString(key) == body.getString(key)
            }
        }

    private fun verify(row: JSONObject, form: ShelfForm) {
        if (!form.acceptsReceipt(row, owner)) throw Changed()
    }

    private fun endpoint(row: JSONObject): String {
        val updated = row.getString("updated").also { require(it.isNotBlank()) }
        return "$MODELS/${row.getString("id")}?expectedUpdatedAt=" + Uri.encode(updated)
    }

    private suspend fun send(job: ShelfDatabase.Change) {
        val form = ShelfForm.resume(job)
        require(form.owner == owner && form.validate() == null)
        if (!form.isNew && !form.acceptsReceipt(form.original, owner)) throw Changed()
        val body = form.fields()
        val receipt = job.receipt.takeIf { it.isNotEmpty() }?.let { JSONObject(it) }
        val previous = receipt?.optJSONObject("row")
        val stage = receipt?.optString("stage")?.ifEmpty { null }
        form.releaseKey()?.let { key ->
            // 创建回包丢失时沿用本次提交解析出的关联，避免重试按新版目录重新选择。
            val reply = receipt?.optJSONObject("resolution") ?: if (previous != null) {
                JSONObject().put("key", key).put("product",
                    if (previous.optString("kitId").isEmpty()) JSONObject.NULL else previous)
            } else {
                checkOwner()
                api.resolveProduct(key).also {
                    form.applyProduct(body, it)
                    job.receipt = JSONObject().put("resolution", it).toString()
                    check(progress(job, "working"))
                }
            }
            form.applyProduct(body, reply)
        }
        var remote = lookup(form)
        if (remote != null) verify(remote, form)
        val oldNotes = form.original.noteRows()
        val desiredNote = form.mod.trim()
        val initialNote = oldNotes.noteText()
        val editNote = initialNote.length <= 200 && desiredNote != initialNote
        if (editNote && remote != null && !noteCompatible(oldNotes, readNotes(remote.getString("id")), desiredNote))
            throw Changed()
        if (form.changeKit()) {
            val links = form.original.optJSONArray(KIT_ROWS) ?: throw Changed()
            if (!form.detachKit && form.releaseJan.isEmpty() && links.length() > 1) throw Changed()
        }
        if (previous == null) {
            if (remote == null) {
                if (!form.isNew) throw Changed()
                checkOwner()
                // 固定主键和业务编号双保险，服务端完成创建但客户端没收到回包时先查再继续。
                remote = api.json(MODELS, token, body.put("id", form.recordId))
            } else if (form.isNew) {
                if (!sameFields(remote, body) ||
                    photoNames(remote).isNotEmpty()) throw Changed()
            } else if (remote.getString("updated") != form.original.getString("updated")) {
                // 只有本次文字请求可能已被接受、且云端相册和封面仍与基线一致时才可续传。
                if (sameFields(form.original, body) || !sameFields(remote, body) ||
                    photoNames(remote) != photoNames(form.original) ||
                    remote.optJSONObject("cover")?.toString() != form.original.optJSONObject("cover")?.toString())
                    throw Changed()
            } else if (!sameFields(remote, body) || form.changeKit()) {
                checkOwner()
                remote = api.patch(endpoint(remote), token, form.kitPatch(body))
            }
            verify(remote, form)
            if (!sameFields(remote, body)) throw Changed()
            remember(job, remote, "row")
        } else if (remote == null || previous.getString("id") != remote.getString("id") ||
            !sameFields(remote, body)) throw Changed()

        val base = previous ?: remote
        val replace = form.frames.map { it.remote } != photoNames(form.original)
        val before = photoNames(base)
        val names = photoNames(remote)
        val target = form.frames.indices.map { "lm" + job.version.take(16) + "p" + it }
        if (stage == null || stage == "row") {
            // 文件名包含本次提交和序号。相册请求回包丢失时，逐一匹配再决定是否补传。
            val already = names.size == target.size && names.indices.all { names[it].startsWith(target[it] + "_") }
            // 本次相册 PATCH 只修改 photo。即使文件名完全吻合，也不能据此认领网页后来选择的封面。
            if (replace && already && base.optJSONObject("cover")?.toString() != remote.optJSONObject("cover")?.toString())
                throw Changed()
            if (replace && !already) {
                if (form.mixed || remote.getString("updated") != base.getString("updated") || names != before)
                    throw Changed()
                remote = album(form, remote, target)
                verify(remote, form)
            } else if (!replace && (names != before || remote.getString("updated") != base.getString("updated")))
                throw Changed()
            if (photoNames(remote).size != form.frames.size) throw Changed()
            remember(job, remote, "photos")
        } else if (names != before) throw Changed()

        val selected = photoNames(remote).getOrNull(form.cover).orEmpty()
        val cover = remote.optJSONObject("cover") ?: JSONObject()
        if (cover.optString("photo") != selected) {
            if (previous != null && stage != "row" && remote.getString("updated") != previous.getString("updated"))
                throw Changed()
            checkOwner()
            if (selected.isEmpty()) cover.remove("photo") else cover.put("photo", selected)
            val expected = photoNames(remote)
            remote = api.patch(endpoint(remote), token, JSONObject().put("cover", cover))
            verify(remote, form)
            if (expected != photoNames(remote) || remote.optJSONObject("cover")?.optString("photo").orEmpty() != selected)
                throw Changed()
        }
        remember(job, remote, "cover")
        if (form.original.has("_desiredKit") || form.isNew || form.detachKit || form.releaseJan.isNotEmpty()) remote.put(KIT_ROWS, JSONArray())
        else form.original.optJSONArray(KIT_ROWS)?.let { remote.put(KIT_ROWS, it) }
        if (editNote) remote.storeNotes(syncNote(remote.getString("id"), oldNotes, desiredNote))
        else if (form.isNew || form.original.has(NOTES)) remote.storeNotes(oldNotes)
        checkOwner()
        val saved = ShelfDatabase.Piece().apply {
            owner = form.owner
            section = "owned_models"
            itemId = form.id
            title = remote.getString("modelName")
            detail = remote.toString()
            photos = JSONArray(form.displayKeys).toString()
            position = -1
        }
        val ack = ShelfDatabase.Change().apply {
            owner = form.owner
            itemId = form.id
            kind = "ack"
            version = job.version
            detail = remote.getString("updated")
            payload = remote.getString("id")
            this.receipt = form.releaseKey().orEmpty()
            photos = JSONArray(form.frames.map { it.key }).toString()
        }
        dao.finish(job, saved, ack)
    }

    private suspend fun album(form: ShelfForm, remote: JSONObject, names: List<String>): JSONObject {
        if (form.frames.isEmpty()) {
            checkOwner()
            return api.patch(endpoint(remote), token, JSONObject().put("photo", JSONArray()))
        }
        val files = mutableListOf<File>()
        try {
            val upload = form.frames.mapIndexed { index, frame ->
                checkOwner()
                val ext = if (frame.remote.isBlank()) "jpg" else frame.remote.substringAfterLast('.').lowercase()
                if (ext !in setOf("jpg", "jpeg", "png", "webp", "gif", "avif")) throw NeedsAttention()
                val source = if (frame.remote.isBlank()) repo.photo(owner, frame.key) else {
                    // 绝不将离线缩略图覆盖原图。保留照片必须先从原文件接口完整取回。
                    if (frame.remote !in photoNames(remote)) throw Changed()
                    val temp = File.createTempFile("shelf-", ".part", context.cacheDir)
                    files.add(temp)
                    val path = "/api/files/owned_models/${remote.getString("id")}/" + Uri.encode(frame.remote)
                    temp.writeBytes(api.photo(path, token))
                    temp
                }
                if (!source.isFile || source.length() !in 1L..5242880L) throw NeedsAttention()
                UploadImage(names[index] + "." + ext, "image/" + if (ext == "jpg") "jpeg" else ext, source)
            }
            checkOwner()
            return api.patch(endpoint(remote), token, null, upload)
        } finally { files.forEach { it.delete() } }
    }

    private suspend fun readNotes(id: String): List<PartNote> {
        checkOwner()
        val filter = Uri.encode("ownedModelId='$id' && modPartId='' && note!=''")
        val page = api.json("$PARTS?filter=$filter&perPage=200", token)
        val rows = page.getJSONArray("items")
        if (page.getInt("totalItems") != rows.length()) throw Changed()
        return (0 until rows.length()).map {
            val row = rows.getJSONObject(it)
            if (row.getString("ownedModelId") != id) throw Changed()
            row.partNote()
        }
    }

    private suspend fun syncNote(id: String, old: List<PartNote>, target: String): List<PartNote> {
        var current = readNotes(id)
        if (!noteCompatible(old, current, target)) throw Changed()
        if (target.isNotEmpty() && current.none { it.note == target }) {
            checkOwner()
            api.json(PARTS, token, JSONObject().put("ownedModelId", id).put("note", target))
            current = readNotes(id)
            if (!noteCompatible(old, current, target) || current.none { it.note == target }) throw Changed()
        }
        // 历史重复行只保留一条。优先保留其他设备新写的同值行。
        val keep = if (target.isEmpty()) null else current.filter { it.note == target }
            .sortedWith(compareBy<PartNote> { it in old }.thenBy { it.id }).firstOrNull()
        for (row in current) {
            if (row == keep) continue
            if (row !in old) throw Changed()
            checkOwner()
            api.deleteNote(row.id, token)
        }
        val result = readNotes(id)
        if (result.map { it.note } != listOf(target).filter { it.isNotEmpty() }) throw Changed()
        return result
    }
}
