package com.lemo67.pocket.web;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceResponse;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.*;
import java.security.MessageDigest;

final class Images {
    private final Activity activity;
    private final File photos;
    private File pending;

    Images(Activity activity) {
        this.activity = activity;
        photos = new File(activity.getFilesDir(), "photos");
    }

    WebResourceResponse open(String name) {
        if (name.matches("[0-9a-f]{64}\\.(jpeg|png|webp|gif|avif)")) {
            try {
                return new WebResourceResponse("image/" + name.substring(65), null,
                    new FileInputStream(new File(photos,name)));
            } catch (IOException ignored) { }
        }
        return new WebResourceResponse("text/plain","utf-8",404,"Missing",null,null);
    }

    // 不接收路径或任意 MIME。按内容去重，写完才向展柜返回稳定地址。
    private File write(String data, File dir) throws Exception {
        if (data == null || data.length() > 48*1024*1024) throw new IOException();
        int comma = data.indexOf(',');
        if (comma < 0 || !data.substring(0,comma).matches("data:image/(png|jpeg|webp|gif|avif);base64"))
            throw new IOException();
        String type = data.substring(11,data.indexOf(';'));
        byte[] bytes = Base64.decode(data.substring(comma+1),Base64.DEFAULT);
        StringBuilder name = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes))
            name.append(Integer.toHexString((b & 255) + 256).substring(1));
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
        File file = new File(dir,name + "." + type);
        if (!file.exists()) {
            File temp = File.createTempFile("img", ".tmp", dir);
            try {
                try (FileOutputStream out = new FileOutputStream(temp)) { out.write(bytes); }
                if (!temp.renameTo(file)) throw new IOException();
            } finally { if (temp.exists()) temp.delete(); }
        }
        return file;
    }

    @JavascriptInterface public String store(String data) {
        try { return "https://appassets.androidplatform.net/photos/" + write(data,photos).getName(); }
        catch (Exception e) { return ""; }
    }

    @JavascriptInterface public boolean send(String data, boolean share) {
        try {
            File file = write(data,new File(activity.getCacheDir(),"exports"));
            String type = "image/" + file.getName().substring(65);
            activity.runOnUiThread(() -> {
                try {
                    if (share) {
                        Uri uri = FileProvider.getUriForFile(activity,activity.getPackageName()+".images",file);
                        Intent intent = new Intent(Intent.ACTION_SEND).setType(type)
                            .putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        activity.startActivity(Intent.createChooser(intent,"分享图片"));
                    } else {
                        pending = file;
                        activity.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE).setType(type)
                            .putExtra(Intent.EXTRA_TITLE,"乐模"+file.getName().substring(64)),2);
                    }
                } catch (RuntimeException e) { failed(); }
            });
            return true;
        } catch (Exception e) { return false; }
    }

    void finishSave(Uri uri) {
        File file = pending;
        pending = null;
        if (file == null || uri == null || !"content".equals(uri.getScheme())) return;
        new Thread(() -> {
            try (FileInputStream in = new FileInputStream(file);
                 OutputStream out = activity.getContentResolver().openOutputStream(uri)) {
                if (out == null) throw new IOException();
                byte[] buffer = new byte[16384];
                for (int n; (n = in.read(buffer)) != -1;) out.write(buffer,0,n);
            } catch (IOException | RuntimeException e) { activity.runOnUiThread(this::failed); }
        }).start();
    }

    private void failed() { Toast.makeText(activity,"图片导出失败",Toast.LENGTH_SHORT).show(); }
}
