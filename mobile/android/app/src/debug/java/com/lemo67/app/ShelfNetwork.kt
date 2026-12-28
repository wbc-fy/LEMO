package com.lemo67.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build

/** 仅判断是否有可用链路，不切换路由。请求始终由系统默认网络（含 VPN）发送。 */
internal data class ShelfLink(val internet: Boolean, val vpn: Boolean, val suspended: Boolean, val portal: Boolean) {
    private val usable get() = internet && !suspended && !portal

    fun online(links: () -> Sequence<ShelfLink>): Boolean =
        usable && (!vpn || links().any { it.usable && !it.vpn })
}

private fun NetworkCapabilities.link() = ShelfLink(
    hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
    hasTransport(NetworkCapabilities.TRANSPORT_VPN) || !hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN),
    Build.VERSION.SDK_INT >= 28 && !hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_SUSPENDED),
    hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL)
)

@Suppress("DEPRECATION") // 只有 VPN 活跃时才取一次系统可见链路快照，不注册常驻监听。
internal fun Context.online(): Boolean = runCatching {
    val manager = getSystemService(ConnectivityManager::class.java) ?: return false
    val active = manager.activeNetwork ?: return false
    val current = manager.getNetworkCapabilities(active)?.link() ?: return false
    // 部分机型在飞行或无信号时仍给 VPN 标上 INTERNET 和 VALIDATED。
    current.online {
        manager.allNetworks.asSequence().filter { it != active }
            .mapNotNull { manager.getNetworkCapabilities(it)?.link() }
    }
}.getOrDefault(false)
