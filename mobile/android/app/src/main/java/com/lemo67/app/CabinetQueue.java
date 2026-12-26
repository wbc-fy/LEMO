package com.lemo67.app;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.util.AtomicFile;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.net.URI;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** WebView 已将原始任务写入 IndexedDB。只有九张以内的文件全部落盘后才发布原生任务。 */
@CapacitorPlugin(name = "CabinetQueue")
public final class CabinetQueue extends Plugin {
    static final ExecutorService disk = Executors.newSingleThreadExecutor();
    static final int JOB = 67509;
    static volatile Session session;
    static final class Session {
        final String owner, api, token;
        Session(String owner, String api, String token) {
            this.owner = owner;
            this.api = api;
            this.token = token;
        }
    }
    static final class Store extends SQLiteOpenHelper {
        Store(Context ctx) { super(ctx, "cabinet-outbox.db", null, 1); }
        public void onCreate(SQLiteDatabase db) {
            db.execSQL("CREATE TABLE jobs (id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL, done INTEGER DEFAULT 0)");
        }
        public void onUpgrade(SQLiteDatabase db, int from, int to) {}
    }
    static File photo(Context ctx, String key, int n) {
        return new File(ctx.getFilesDir(), "cabinet-" + key + "-" + n);
    }
    static void clear(Context ctx, String key) {
        for (int n = 0; n < 9; n++) new AtomicFile(photo(ctx, key, n)).delete();
    }
    static void schedule(Context ctx) {
        JobScheduler scheduler = ctx.getSystemService(JobScheduler.class);
        JobInfo job = new JobInfo.Builder(JOB, new ComponentName(ctx, CabinetUpload.class))
            .setMinimumLatency(30000)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(10000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build();
        if (scheduler.schedule(job) != JobScheduler.RESULT_SUCCESS) throw new IllegalStateException();
    }
    private boolean allowed() {
        String current = bridge.getWebView().getUrl();
        if (LemoSecurityPolicy.isBridgeOrigin(current)) return true;
        if (!BuildConfig.DEBUG || !LemoSecurityPolicy.isAllowedDevelopmentFrame(current)) return false;
        URI url = URI.create(current), origin = URI.create(bridge.getServerUrl());
        return url.getScheme().equals(origin.getScheme()) && url.getAuthority().equals(origin.getAuthority());
    }
    @PluginMethod public void submit(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!allowed()) { call.reject("仅可从乐模展柜提交"); return; }
            disk.execute(() -> {
                try { execute(call); }
                catch (Exception e) { call.reject("本机上传任务暂不可用"); }
            });
        });
    }
    private void execute(PluginCall call) throws Exception {
        String op = call.getString("op", "");
        Context ctx = getContext().getApplicationContext();
        if ("signout".equals(op)) {
            Session current = session;
            if (current != null && current.owner.equals(call.getString("keep", ""))) { call.resolve(); return; }
            session = null;
            ctx.getSystemService(JobScheduler.class).cancel(JOB);
            call.resolve();
            return;
        }
        String owner = call.getString("owner", ""), id = call.getString("id", "");
        if (!owner.matches("[a-zA-Z0-9]{15}") || !id.matches("om_[a-zA-Z0-9_-]{4,80}")) throw new IllegalArgumentException();
        String key = owner + "_" + id;
        if ("file".equals(op)) {
            int n = call.getInt("index", -1);
            if (n < 0 || n >= 9) throw new IllegalArgumentException();
            byte[] data = Base64.decode(call.getString("base64", ""), Base64.DEFAULT);
            if (data.length == 0 || data.length > 5242880) throw new IllegalArgumentException();
            AtomicFile target = new AtomicFile(photo(ctx, key, n));
            FileOutputStream out = target.startWrite();
            try { out.write(data); target.finishWrite(out); }
            catch (Exception e) { target.failWrite(out); throw e; }
            call.resolve();
            return;
        }
        String api = call.getString("api", "");
        if (!"https://api.lemo67.com".equals(api) &&
            !(BuildConfig.DEBUG && api.matches("http://127[.]0[.]0[.]1:[0-9]{1,5}"))) throw new IllegalArgumentException();
        String token = call.getString("token", "");
        if (token.isEmpty()) throw new IllegalArgumentException();
        // 凭据仅驻留进程内存。进程重启后由原账号重新授权，登出时废止。
        Session old = session;
        if (old == null || !old.owner.equals(owner) || !old.token.equals(token) || !old.api.equals(api)) {
            session = new Session(owner, api, token);
        }
        String state = "missing";
        try (Store store = new Store(ctx)) {
            SQLiteDatabase db = store.getWritableDatabase();
            if ("ack".equals(op)) {
                db.delete("jobs", "id=? AND done=1", new String[]{key});
                clear(ctx, key);
                call.resolve();
                return;
            }
            if ("commit".equals(op)) {
                JSONObject job = call.getObject("job");
                int count = job.getJSONArray("types").length();
                JSONObject row = job.getJSONObject("row");
                if (!owner.equals(row.getString("ownerId")) || !id.equals(row.getString("legacyId")) || count < 1 || count > 9) throw new IllegalArgumentException();
                for (int n = 0; n < count; n++) if (!photo(ctx, key, n).isFile()) throw new IllegalStateException();
                db.execSQL("INSERT OR IGNORE INTO jobs(id,owner,payload) VALUES(?,?,?)", new Object[]{key,owner,job.toString()});
            }
            try (Cursor c = db.rawQuery("SELECT done FROM jobs WHERE id=?",new String[]{key})) {
                if (c.moveToFirst()) state = c.getInt(0) == 1 ? "done" : "queued";
            }
        }
        if ("queued".equals(state) && (old != session || "commit".equals(op) || "retry".equals(op))) {
            CabinetUpload.start(ctx);
            schedule(ctx);
        }
        JSObject result = new JSObject();
        result.put("state", state);
        call.resolve(result);
    }
}
