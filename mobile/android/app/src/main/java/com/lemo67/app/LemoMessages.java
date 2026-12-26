package com.lemo67.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** 使用数据消息，应用退出后仍按本机授权判断。绝不展示上游传入的文案和链接。 */
public final class LemoMessages extends FirebaseMessagingService {
    static final int ID = 617;
    static final String OPEN = "com.lemo67.app.OPEN_MESSAGES";
    private static final String CHANNEL = "lemo_inbox";

    @Override public void onNewToken(String token) {
        SharedPreferences p = LemoPush.prefs(this);
        if (p.contains("owner") && !("fcm:" + token).equals(p.getString("endpoint", "")))
            p.edit().putBoolean("changed", true).apply();
    }

    @Override public void onMessageReceived(RemoteMessage message) {
        show(this, message.getData().get("event"));
    }

    static void show(Context context, String event) {
        SharedPreferences p = LemoPush.prefs(context);
        if (!p.contains("owner") || !PushPolicy.allowed(event,
                p.getLong("until", 0), System.currentTimeMillis())) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26)
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "私信与互动", NotificationManager.IMPORTANCE_DEFAULT));
        Intent intent = new Intent(context, ConsentActivity.class).setAction(OPEN);
        PendingIntent open = PendingIntent.getActivity(context, ID, intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            manager.notify(ID, new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_lemo_notice).setContentTitle("乐模")
                .setContentText("你有新的消息或互动，点击查看")
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setOnlyAlertOnce(true)
                .setContentIntent(open).setAutoCancel(true).build());
        } catch (SecurityException denied) { /* 系统设置撤权后保留站内消息 */ }
    }
}
