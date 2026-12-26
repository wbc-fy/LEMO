package com.lemo67.app;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Context;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** 只处理当前账号的入柜任务。每次重试先按 legacyId 对账，已传照片不重复写入。 */
public final class CabinetUpload extends JobService {
    private static final ScheduledExecutorService transfers = Executors.newSingleThreadScheduledExecutor();
    private volatile Transfer current;

    // 进程存活时直接串行发送，切到桌面不重启服务。系统调度在断网后提供额外唤醒机会。
    static void start(Context context) {
        transfers.execute(() -> attempt(context, 0));
    }
    private static void attempt(Context context, int tries) {
        if (new Transfer(context).run() && tries < 4) {
            transfers.schedule(() -> attempt(context, tries + 1), 5L << tries, TimeUnit.SECONDS);
        }
    }
    @Override public boolean onStartJob(JobParameters params) {
        Transfer transfer = new Transfer(getApplicationContext());
        current = transfer;
        transfers.execute(() -> {
            boolean retry = transfer.run();
            if (!transfer.stopped) jobFinished(params, retry);
        });
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) {
        Transfer transfer = current;
        if (transfer != null) {
            transfer.stopped = true;
            HttpURLConnection conn = transfer.connection;
            if (conn != null) conn.disconnect();
        }
        return true;
    }

    private static final class Transfer {
        private static final String PATH = "/api/collections/owned_models/records";
        final Context context;
        volatile boolean stopped;
        volatile HttpURLConnection connection;
        Transfer(Context ctx) { context = ctx; }
        boolean run() {
            boolean retry = false;
            CabinetQueue.Session auth = CabinetQueue.session;
            if (auth != null) {
                try (CabinetQueue.Store store = new CabinetQueue.Store(context)) {
                    SQLiteDatabase db = store.getWritableDatabase();
                    try (Cursor c = db.rawQuery("SELECT id,payload FROM jobs WHERE owner=? AND done=0 ORDER BY rowid",new String[]{auth.owner})) {
                        while (c.moveToNext() && !stopped && auth == CabinetQueue.session) {
                            String key = c.getString(0);
                            try {
                                upload(auth, key, new JSONObject(c.getString(1)));
                                db.execSQL("UPDATE jobs SET done=1 WHERE id=?", new Object[]{key});
                                CabinetQueue.clear(context, key);
                            } catch (Exception e) {
                                retry = true;
                                Log.w("CabinetUpload", "Upload pending: " + e.getClass().getSimpleName());
                            }
                        }
                    }
                } catch (Exception e) { retry = true; }
            }
            return retry;
        }

        private void upload(CabinetQueue.Session auth, String key, JSONObject job) throws Exception {
            JSONObject row = job.getJSONObject("row");
            String id = row.getString("legacyId");
            String filter = "ownerId='" + auth.owner + "' && legacyId='" + id + "'";
            JSONArray matches = request(auth, "GET", "?filter=" + URLEncoder.encode(filter, "UTF-8"), null, null, null).getJSONArray("items");
            if (matches.length() > 1) throw new IOException();
            JSONObject remote = matches.length() == 0 ? request(auth, "POST", "", row, null, null) : matches.getJSONObject(0);
            if (!auth.owner.equals(remote.getString("ownerId")) || !id.equals(remote.getString("legacyId"))) throw new IOException();
            String suffix = "/" + remote.getString("id");
            JSONArray types = job.getJSONArray("types");
            JSONArray photos = remote.optJSONArray("photo");
            if (photos == null || photos.length() == 0) {
                remote = request(auth, "PATCH", suffix, null, key, types);
                photos = remote.getJSONArray("photo");
            }
            if (photos.length() != types.length()) throw new IOException();
            JSONObject cover = row.getJSONObject("cover");
            String selected = photos.getString(job.optInt("coverIndex", 0));
            if (!selected.equals(remote.getJSONObject("cover").optString("photo"))) {
                remote = request(auth, "PATCH", suffix, new JSONObject().put("cover", cover.put("photo", selected)), null, null);
            }
            if (!selected.equals(remote.getJSONObject("cover").getString("photo"))) throw new IOException();
        }

        private JSONObject request(CabinetQueue.Session auth, String method, String suffix, JSONObject json, String key, JSONArray types) throws Exception {
            if (stopped || CabinetQueue.session != auth) throw new InterruptedIOException();
            HttpURLConnection conn = (HttpURLConnection) new URL(auth.api + PATH + suffix).openConnection();
            connection = conn;
            try {
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(60000);
                conn.setRequestMethod(method);
                conn.setRequestProperty("Authorization", auth.token);
                if (json != null) {
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type","application/json");
                    try (OutputStream out = conn.getOutputStream()) { out.write(json.toString().getBytes(StandardCharsets.UTF_8)); }
                } else if (types != null) {
                    conn.setDoOutput(true);
                    String boundary = UUID.randomUUID().toString();
                    conn.setChunkedStreamingMode(65536);
                    conn.setRequestProperty("Content-Type","multipart/form-data; boundary=" + boundary);
                    try (DataOutputStream out = new DataOutputStream(new BufferedOutputStream(conn.getOutputStream()))) {
                        byte[] buf = new byte[65536];
                        for (int i = 0; i < types.length(); i++) {
                            String mime = types.getString(i);
                            if (!mime.matches("image/(webp|jpeg|png|avif|gif)")) throw new IOException();
                            String ext = mime.equals("image/jpeg") ? "jpg" : mime.substring(6);
                            out.writeBytes("--" + boundary + "\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"image" + i + "." + ext + "\"\r\nContent-Type: " + mime + "\r\n\r\n");
                            try (InputStream in = new FileInputStream(CabinetQueue.photo(context, key, i))) {
                                int n;
                                while ((n = in.read(buf)) != -1) {
                                    if (stopped || CabinetQueue.session != auth) throw new InterruptedIOException();
                                    out.write(buf, 0, n);
                                }
                            }
                            out.writeBytes("\r\n");
                        }
                        out.writeBytes("--" + boundary + "--\r\n");
                    }
                }
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    Log.w("CabinetUpload", "Server response " + code);
                    throw new IOException();
                }
                try (BufferedReader in = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    StringBuilder result = new StringBuilder();
                    String line;
                    while ((line = in.readLine()) != null) result.append(line);
                    return new JSONObject(result.toString());
                }
            } finally { conn.disconnect(); }
        }
    }
}
