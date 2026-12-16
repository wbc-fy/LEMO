package com.lemo67.app;

import android.app.Application;
import android.content.SharedPreferences;
import com.google.firebase.FirebaseApp;

/** 冷启动只恢复已授权且未过期的设备，不在安装后首次打开时采集令牌。 */
public final class LemoApplication extends Application {
    @Override public void onCreate() {
        super.onCreate();
        SharedPreferences p = LemoPush.prefs(this);
        if (p.contains("owner") && p.getLong("until", 0) > System.currentTimeMillis())
            FirebaseApp.initializeApp(this);
    }
}
