package com.lemo67.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.job.JobScheduler
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.SystemClock
import androidx.work.ExistingWorkPolicy
import androidx.work.WorkManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.util.concurrent.TimeUnit

/** 只接收系统重启和应用自己的联网通知。接收器不持有账号、照片或上传权限。 */
class ShelfRecovery : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        if (action !in setOf(AVAILABLE, CHECK, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)) return
        val result = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                // 凭据加密区只在首次解锁之后读取。系统可能同时恢复 WorkManager。
                val app = context.applicationContext
                trace(app, when (action) {
                    AVAILABLE -> "link"
                    CHECK -> "delayed"
                    else -> "bootOrUpdate"
                })
                runCatching {
                    reconcile(app, afterBoot = action == Intent.ACTION_BOOT_COMPLETED)
                }.onFailure { trace(app, "reconcileFailed") }
            } finally { result.finish() }
        }
    }

    companion object {
        private const val AVAILABLE = "com.lemo67.app.SHELF_NETWORK_AVAILABLE"
        private const val CHECK = "com.lemo67.app.SHELF_RECHECK"

        // 系统仍报联网、首轮请求却不可达时，仅合并登记一次非精确检查。不循环、不要求精确闹钟权限。
        private fun delayed(context: Context, needed: Boolean) {
            runCatching {
                val alarm = context.getSystemService(AlarmManager::class.java) ?: return
                val intent = Intent(context, ShelfRecovery::class.java).setAction(CHECK)
                val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT
                val current = PendingIntent.getBroadcast(context, 1, intent, flags or PendingIntent.FLAG_NO_CREATE)
                if (needed && current == null) {
                    val token = PendingIntent.getBroadcast(context, 1, intent, flags)
                    try {
                        alarm.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 60_000, token)
                        trace(context, "delayedSet")
                    } catch (error: Exception) {
                        token.cancel()
                        throw error
                    }
                } else if (!needed && current != null) {
                    try { alarm.cancel(current) } finally { current.cancel() }
                }
            }.onFailure { trace(context, "delayedFailed") }
        }

        /** 只在 IO 线程运行。不替换在途任务，也不重置系统退避。 */
        // 仅验收包记录固定事件的时间，不记录账号、网络名称或任何请求内容。
        internal fun trace(context: Context, event: String) {
            if (BuildConfig.APPLICATION_ID != "com.lemo67.app.synclab") return
            runCatching {
                context.getSharedPreferences("wake-check", Context.MODE_PRIVATE).edit()
                    .putLong(event, System.currentTimeMillis()).apply()
            }
        }

        @Synchronized
        internal fun arm(context: Context) {
            // 两条系统通知相互独立。登记失败不能中断原有 WorkManager 提交。
            runCatching { ShelfWakeJob.schedule(context) }.onFailure { trace(context, "scheduleFailed") }
            watch(context, !context.online())
        }

        @Synchronized
        internal fun disarm(context: Context) {
            watch(context, false)
            delayed(context, false)
            runCatching { context.getSystemService(JobScheduler::class.java)?.cancel(ShelfWakeJob.ID) }
        }

        @Synchronized
        internal fun workerFinished(context: Context, owner: String, outcome: ShelfOutcome, first: Boolean) {
            if (SessionVault(context).restore()?.owner != owner) return
            // 需要本人重新验证时停止系统补排，保留待办供再次登录后恢复。
            if (outcome == ShelfOutcome.DENIED) return disarm(context)
            val pending = ShelfDatabase.open(context).shelf().changes(owner, "job").any { it.state in retryStates }
            if (!pending) disarm(context)
            else if (outcome == ShelfOutcome.RETRY) {
                arm(context)
                if (first && context.online()) delayed(context, true)
            }
        }

        internal fun reconcile(context: Context, fromWakeJob: Boolean = false, afterBoot: Boolean = false): Boolean {
            val owner = pendingOwner(context, fromWakeJob, afterBoot) ?: return false
            val manager = WorkManager.getInstance(context)
            val chain = manager.getWorkInfosForUniqueWork("shelf-$owner").get(3, TimeUnit.SECONDS)
            if (chain.none { !it.state.isFinished }) {
                scheduleShelf(context, owner, ExistingWorkPolicy.KEEP).result.get(3, TimeUnit.SECONDS)
            }
            trace(context, "checked")
            return true
        }

        @Synchronized
        private fun pendingOwner(context: Context, fromWakeJob: Boolean, afterBoot: Boolean): String? {
            val owner = SessionVault(context).restore()?.owner
            val pending = owner != null && ShelfDatabase.open(context).shelf().changes(owner, "job")
                .any { it.state in retryStates }
            // 当前系统任务由 jobFinished 结束或退避，不能在执行中替换自己。
            if (fromWakeJob) watch(context, pending && !context.online())
            else if (pending) arm(context) else disarm(context)
            if (!pending) {
                trace(context, "nothingPending")
                return null
            }
            if (afterBoot && context.online()) delayed(context, true)
            return owner
        }

        /** 全应用只有一个显式、不可变的 PendingIntent。被动等网络，不主动开启移动数据。 */
        @Synchronized
        private fun watch(context: Context, offline: Boolean) {
            runCatching {
                val manager = context.getSystemService(ConnectivityManager::class.java) ?: return
                val intent = Intent(context, ShelfRecovery::class.java).setAction(AVAILABLE)
                val current = PendingIntent.getBroadcast(context, 0, intent,
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_NO_CREATE)
                if (offline) {
                    if (current != null) return
                    val target = PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE)
                    try {
                        manager.registerNetworkCallback(NetworkRequest.Builder()
                            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                            .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build(), target)
                        trace(context, "watch")
                    } catch (error: Exception) {
                        target.cancel()
                        throw error
                    }
                } else if (current != null) {
                    try { manager.unregisterNetworkCallback(current) } finally { current.cancel() }
                }
            } // 厂商限制或系统配额不足时仍保留 Room 和 WorkManager。
        }
    }
}
