package com.lemo67.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.rule.GrantPermissionRule;
import org.junit.Rule;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class LemoNoticeTest {
    @Rule public GrantPermissionRule permission = Build.VERSION.SDK_INT >= 33
        ? GrantPermissionRule.grant(android.Manifest.permission.POST_NOTIFICATIONS)
        : GrantPermissionRule.grant(android.Manifest.permission.INTERNET);

    private Notification current(NotificationManager manager) {
        for (StatusBarNotification n : manager.getActiveNotifications())
            if (n.getId() == LemoMessages.ID) return n.getNotification();
        return null;
    }

    @Test public void notificationRequiresBindingAndUsesGenericText() throws Exception {
        Context context = ApplicationProvider.getApplicationContext();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        try {
            manager.cancel(LemoMessages.ID);
            LemoPush.prefs(context).edit().clear().apply();
            LemoMessages.show(context, "inbox");
            Thread.sleep(300);
            assertNull(current(manager));
            LemoPush.prefs(context).edit().putString("owner", "test")
                .putLong("until", System.currentTimeMillis() + 60000).apply();
            LemoMessages.show(context, "inbox");
            for (int i = 0; i < 30 && current(manager) == null; i++) Thread.sleep(100);
            Notification notification = current(manager);
            assertNotNull(notification);
            assertEquals("你有新的消息或互动，点击查看", notification.extras.getString(Notification.EXTRA_TEXT));
            assertNotNull(notification.contentIntent);
            assertEquals(Notification.VISIBILITY_PRIVATE, notification.visibility);
            LemoPush.prefs(context).edit().clear().apply();
            manager.cancel(LemoMessages.ID);
            Thread.sleep(400);
            LemoMessages.show(context, "inbox");
            Thread.sleep(300);
            assertNull(current(manager));
        } finally {
            manager.cancel(LemoMessages.ID);
            LemoPush.prefs(context).edit().clear().commit();
        }
    }
}
