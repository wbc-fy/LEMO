package com.lemo67.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.os.Bundle;
import java.io.InputStream;
import java.util.Scanner;
import org.json.JSONArray;
import org.json.JSONObject;

/** 只读随包协议，在用户确认前不初始化 Capacitor 或请求远端站点。 */
public final class ConsentActivity extends Activity {
    private AlertDialog prompt;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        try (InputStream input = getAssets().open("public/policies.json");
             Scanner scanner = new Scanner(input, "UTF-8").useDelimiter("\\A")) {
            JSONObject policies = new JSONObject(scanner.next());
            String revision = policies.getString("revision");
            StringBuilder text = new StringBuilder("更新于 ").append(revision);
            String operator = getString(R.string.lemo_public_operator);
            if (!operator.isEmpty()) {
                text.append("\n\n运营者及个人信息处理者为").append(operator)
                    .append("。请通过帮助中心的投诉举报入口联系。");
                revision += "|" + operator;
            }
            final String acceptedVersion = revision;
            for (String key : new String[]{"privacy", "terms"}) {
                JSONObject policy = policies.getJSONObject(key);
                text.append("\n\n【").append(policy.getString("title")).append("】");
                JSONArray sections = policy.getJSONArray("sections");
                for (int i = 0; i < sections.length(); i++) {
                    JSONArray section = sections.getJSONArray(i);
                    text.append("\n\n").append(section.getString(0)).append("\n").append(section.getString(1));
                }
            }
            if (revision.equals(getPreferences(MODE_PRIVATE).getString("accepted", null))) {
                enter();
                return;
            }
            prompt = new AlertDialog.Builder(this)
                    .setTitle("欢迎使用乐模")
                    .setMessage(text.toString())
                    .setNegativeButton("不同意并退出", (dialog, which) -> finish())
                    .setPositiveButton("同意并进入", (dialog, which) -> {
                        getPreferences(MODE_PRIVATE).edit().putString("accepted", acceptedVersion).apply();
                        enter();
                    })
                    .setOnCancelListener(dialog -> finish()).show();
        } catch (Exception error) {
            prompt = new AlertDialog.Builder(this).setMessage("无法读取服务协议，请重新安装乐模。")
                    .setPositiveButton("退出", (dialog, which) -> finish())
                    .setOnCancelListener(dialog -> finish()).show();
        }
    }

    private void enter() {
        Intent next = new Intent(this, MainActivity.class);
        if (LemoMessages.OPEN.equals(getIntent().getAction())) {
            next.setAction(LemoMessages.OPEN);
        } else if (BuildConfig.DEBUG) {
            // 原生试验入口只存在于 debug 源集，通知仍走原来的受控消息入口。
            next.setClassName(this, "com.lemo67.app.NativeActivity");
        }
        startActivity(next);
        finish();
    }

    @Override protected void onDestroy() {
        if (prompt != null) prompt.dismiss();
        super.onDestroy();
    }
}
