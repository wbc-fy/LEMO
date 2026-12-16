package com.lemo67.app;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;

/** 仅主站可操作通知。初次查询不初始化 Firebase，也不弹权限框。 */
@CapacitorPlugin(name = "LemoPush", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public final class LemoPush extends Plugin {
    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("lemo.notifications", Context.MODE_PRIVATE);
    }
    private void trusted(PluginCall call, Runnable action) {
        getActivity().runOnUiThread(() -> {
            if (!LemoSecurityPolicy.isBridgeOrigin(bridge.getWebView().getUrl())) {
                call.reject("仅支持乐模主站");
                return;
            }
            try { action.run(); } catch (RuntimeException error) { call.reject("设备通知不可用"); }
        });
    }

    @PluginMethod public void status(PluginCall call) {
        trusted(call, () -> {
            SharedPreferences p = prefs(getContext());
            JSObject data = new JSObject();
            data.put("available", FirebaseOptions.fromResource(getContext()) != null);
            data.put("allowed", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
            if (p.getString("owner", "").equals(call.getString("owner", "-"))) {
                data.put("endpoint", p.getString("endpoint", ""));
                data.put("changed", p.getBoolean("changed", false));
            }
            call.resolve(data);
        });
    }

    @PluginMethod public void subscribe(PluginCall call) {
        trusted(call, () -> {
            if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED)
                requestPermissionForAlias("notifications", call, "permissionResult");
            else permissionResult(call);
        });
    }

    @PermissionCallback private void permissionResult(PluginCall call) {
        trusted(call, () -> {
            if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled()
                    || FirebaseApp.initializeApp(getContext()) == null) {
                call.reject("请检查系统通知权限与推送配置");
                return;
            }
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (!task.isSuccessful()) { call.reject("暂时无法订阅"); return; }
                trusted(call, () -> {
                    JSObject data = new JSObject();
                    data.put("endpoint", "fcm:" + task.getResult());
                    call.resolve(data);
                });
            });
        });
    }

    @PluginMethod public void bind(PluginCall call) {
        trusted(call, () -> {
            String endpoint = call.getString("endpoint", "");
            String owner = call.getString("owner", "");
            if (!endpoint.matches("fcm:[A-Za-z0-9_:-]{40,1800}") || !owner.matches("[a-zA-Z0-9]{15}")) {
                call.reject("无效订阅");
                return;
            }
            prefs(getContext()).edit().putString("owner", owner).putString("endpoint", endpoint)
                .putBoolean("changed", false).putLong("until", System.currentTimeMillis() + 90L * 86400000).apply();
            FirebaseMessaging.getInstance().setAutoInitEnabled(true);
            call.resolve();
        });
    }

    @PluginMethod public void disable(PluginCall call) {
        trusted(call, () -> {
            SharedPreferences p = prefs(getContext());
            if (p.getString("owner", "").equals(call.getString("keep", "-"))) { call.resolve(); return; }
            p.edit().clear().apply();
            getContext().getSystemService(NotificationManager.class).cancel(LemoMessages.ID);
            if (!FirebaseApp.getApps(getContext()).isEmpty()) {
                FirebaseMessaging messaging = FirebaseMessaging.getInstance();
                messaging.setAutoInitEnabled(false);
                messaging.deleteToken();
            }
            call.resolve();
        });
    }
}
