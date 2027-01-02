package com.lemo67.app

import android.content.Context

/** 独立包不含网页容器、历史队列、推送或社区，拒绝凭据交接。 */
@Suppress("UNUSED_PARAMETER")
internal object ShelfIntegrations {
    fun stopOldTasks(app: Context, keep: String? = null) = Unit
    fun webAccount(app: Context): Account? = null
    fun transfer(app: Context, account: Account?): Unit = error("随身版不支持网页会话交接")
    fun available(model: ShelfModel, vault: SessionVault, api: NativeApi, current: Account, manage: Boolean) = false
}
