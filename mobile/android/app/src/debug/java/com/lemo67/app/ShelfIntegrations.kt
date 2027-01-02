package com.lemo67.app

import android.app.NotificationManager
import android.app.job.JobScheduler
import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** 仅在完整版接入历史队列、网页凭据和社区。 */
internal object ShelfIntegrations {
    suspend fun webAccount(app: Context) = LegacyProbe.webAccount(app)
    suspend fun transfer(app: Context, account: Account?) = LegacyProbe.transfer(app, account)

    fun stopOldTasks(app: Context, keep: String? = null) {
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

    // 仅向账号服务查询是否开通。社区授权、换票和撤回由独立浏览器页面处理。
    suspend fun available(model: ShelfModel, vault: SessionVault, api: NativeApi, current: Account, manage: Boolean): Boolean {
        if (model.account !== current || model.busy) return false
        val status = withContext(Dispatchers.IO) {
            if (vault.restore()?.owner != current.owner) return@withContext null
            api.json("/api/lemo/international/account", current.token, JSONObject().put("action", "status"))
        }
        return model.account === current && status != null && communityAllowed(status, manage)
    }
}
