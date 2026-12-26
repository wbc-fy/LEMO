package com.lemo67.app

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import androidx.work.ExistingWorkPolicy
import androidx.work.WorkManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.util.concurrent.TimeUnit

/** 只接收系统重启和应用自己的联网通知。接收器不持有账号、照片或上传权限。 */
class ShelfRecovery : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action !in setOf(AVAILABLE, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)) return
        val result = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                // 凭据加密区只在首次解锁之后读取。系统可能同时恢复 WorkManager。
                runCatching { reconcile(context.applicationContext) }
            } finally { result.finish() }
        }
    }

    companion object {
        private const val AVAILABLE = "com.lemo67.app.SHELF_NETWORK_AVAILABLE"

        /** 只在 IO 线程运行。不替换在途任务，也不重置系统退避。 */
        internal fun reconcile(context: Context) {
            val owner = SessionVault(context).restore()?.owner
            val pending = owner != null && ShelfDatabase.open(context).shelf().changes(owner, "job")
                .any { it.state in retryStates }
            watch(context, pending && !context.online())
            if (!pending || owner == null) return
            val manager = WorkManager.getInstance(context)
            val chain = manager.getWorkInfosForUniqueWork("shelf-$owner").get(3, TimeUnit.SECONDS)
            if (chain.none { !it.state.isFinished }) {
                scheduleShelf(context, owner, ExistingWorkPolicy.KEEP).result.get(3, TimeUnit.SECONDS)
            }
        }

        /** 全应用只有一个显式、不可变的 PendingIntent。被动等网络，不主动开启移动数据。 */
        @Synchronized
        internal fun watch(context: Context, offline: Boolean) {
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
                            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), target)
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
