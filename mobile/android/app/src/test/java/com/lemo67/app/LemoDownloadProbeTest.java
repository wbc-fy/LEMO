package com.lemo67.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 下载地址预检的网络行为用例（纯 JVM，跑在 CI 的 {@code ./gradlew testDebugUnitTest}）。
 *
 * 用 {@link ServerSocket} 手写一个最小 HTTP/1.1 服务端复现真实 OSS 预签名 GET：
 * 签名按 GET 计算，HEAD 会返回 403 SignatureDoesNotMatch；预检必须能退化为
 * {@code Range: bytes=0-0} 的 GET。另覆盖重定向逐跳校验、最大 5 跳。
 *
 * 为什么不用 {@code com.sun.net.httpserver}：Android 单元测试的编译类路径只含
 * android.jar + JUnit，不含 JDK 的 jdk.httpserver 模块，该包会编译失败
 * （CI 实测：package com.sun.net.httpserver does not exist）。
 */
public class LemoDownloadProbeTest {

    private TinyServer server;
    private String baseUrl;
    private final List<String> requests = Collections.synchronizedList(new ArrayList<String>());

    @Before
    public void setUp() throws IOException {
        server = new TinyServer();
        baseUrl = "http://127.0.0.1:" + server.port();
        requests.clear();
    }

    @After
    public void tearDown() {
        if (server != null) server.close();
    }

    @Test
    public void presignedOssGetFallsBackFromHead403ToRangeGet() throws Exception {
        registerPresignedGet("/mod-parts/signed.glb", 403);
        server.start();

        String url = baseUrl + "/mod-parts/signed.glb?Expires=1800001000";
        LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe(
                "LemoTest/1.0", url, localOnlyPolicy());

        assertNotNull(probe);
        assertEquals(url, probe.finalUrl);
        assertEquals(292760L, probe.contentLength);
        assertEquals("model/gltf-binary", probe.mimeType);
        assertEquals(0, probe.redirects);
        // 证据：先 HEAD（403），再带 Range 的 GET（206）。
        assertEquals(
                Arrays.asList("HEAD /mod-parts/signed.glb", "GET /mod-parts/signed.glb"),
                new ArrayList<>(requests)
        );
    }

    @Test
    public void head405And501AlsoFallBackToRangeGet() throws Exception {
        registerPresignedGet("/mod-parts/head405.glb", 405);
        registerPresignedGet("/mod-parts/head501.glb", 501);
        server.start();

        for (String name : Arrays.asList("head405.glb", "head501.glb")) {
            LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe(
                    "LemoTest/1.0", "lemo_session=abc",
                    baseUrl + "/mod-parts/" + name + "?Expires=1800001000",
                    localOnlyPolicy());
            assertNotNull("HEAD 不支持时应回退 Range GET：" + name, probe);
            assertEquals(292760L, probe.contentLength);
            assertEquals("model/gltf-binary", probe.mimeType);
        }
    }

    @Test
    public void followsAllowedRelativeAndAbsoluteRedirectChain() throws Exception {
        redirect("/chain/start.glb", "/chain/middle.glb");
        redirect("/chain/middle.glb", baseUrl + "/chain/final.glb");
        respond("/chain/final.glb", 200, "model/gltf-binary");
        server.start();

        LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe(
                "LemoTest/1.0", null, baseUrl + "/chain/start.glb", localOnlyPolicy());

        assertNotNull(probe);
        assertEquals(baseUrl + "/chain/final.glb", probe.finalUrl);
        assertEquals("model/gltf-binary", probe.mimeType);
        assertEquals(2, probe.redirects);
    }

    @Test
    public void rejectsRedirectToNonAllowlistedHost() throws Exception {
        redirect("/evil/start.glb", "https://evil.example/mod-parts/x.glb");
        respond("/evil/final.glb", 200, "model/gltf-binary");
        server.start();

        LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe(
                "LemoTest/1.0", null, baseUrl + "/evil/start.glb", localOnlyPolicy());

        assertNull(probe);
        assertEquals(
                Collections.singletonList("HEAD /evil/start.glb"),
                new ArrayList<>(requests)
        );
    }

    @Test
    public void rejectsCleartextRedirectEvenWhenHostIsLocal() throws Exception {
        String start = baseUrl + "/cleartext/start.glb";
        redirect("/cleartext/start.glb", baseUrl + "/cleartext/final.glb");
        respond("/cleartext/final.glb", 200, "model/gltf-binary");
        server.start();

        // 首跳放行（本地测试服务器是明文），跳转目标必须是 HTTPS。
        LemoDownloadProbe.RedirectPolicy policy =
                (url, now) -> url.equals(start) || url.startsWith("https://");
        LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe("LemoTest/1.0", null, start, policy);

        assertNull(probe);
        assertFalse(requests.contains("HEAD /cleartext/final.glb"));
    }

    @Test
    public void rejectsRedirectToNon443Port() throws Exception {
        String start = baseUrl + "/port/start.glb";
        redirect("/port/start.glb", "https://mods.lemo67.com:8443/mod-parts/x.glb");
        server.start();

        // 跳转目标交给真实策略判定：非默认/443 端口必须拒绝。
        LemoDownloadProbe.RedirectPolicy policy =
                (url, now) -> url.equals(start) || LemoDownloadPolicy.isAllowedRedirect(url, now);
        LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe("LemoTest/1.0", null, start, policy);

        assertNull(probe);
        assertFalse(LemoDownloadPolicy.isAllowedRedirect(
                "https://mods.lemo67.com:8443/mod-parts/x.glb", System.currentTimeMillis() / 1000L));
    }

    @Test
    public void followsAtMostFiveRedirectsAndRejectsSixth() throws Exception {
        for (int i = 0; i < 5; i++) {
            redirect("/hop5/" + i, "/hop5/" + (i + 1));
        }
        respond("/hop5/5", 200, "model/gltf-binary");
        for (int i = 0; i < 6; i++) {
            redirect("/hop6/" + i, "/hop6/" + (i + 1));
        }
        respond("/hop6/6", 200, "model/gltf-binary");
        server.start();

        LemoDownloadProbe.Probe fiveHops = LemoDownloadProbe.probe(
                "LemoTest/1.0", null, baseUrl + "/hop5/0", localOnlyPolicy());
        assertNotNull("5 跳链路应被允许", fiveHops);
        assertEquals(baseUrl + "/hop5/5", fiveHops.finalUrl);
        assertEquals(5, fiveHops.redirects);

        LemoDownloadProbe.Probe sixHops = LemoDownloadProbe.probe(
                "LemoTest/1.0", null, baseUrl + "/hop6/0", localOnlyPolicy());
        assertNull("超过 5 跳必须拒绝", sixHops);
    }

    @Test
    public void head206WithoutContentRangeIsRejected() throws Exception {
        server.handle("/mod-parts/head206.glb", (method, headers, res) -> {
            requests.add(method + " /mod-parts/head206.glb");
            res.header("Content-Type", "model/gltf-binary");
            res.contentLength(1);
            res.status(206);
        });
        server.start();

        LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe(
                "LemoTest/1.0", baseUrl + "/mod-parts/head206.glb", localOnlyPolicy());

        assertNull("206 没有 Content-Range 总长必须拒绝", probe);
    }

    @Test
    public void rangeGet206WithoutValidTotalIsRejected() throws Exception {
        // HEAD 不支持 → 退化 Range GET；206 但 Content-Range 缺失/星号 → 无法证明 64MB 上限
        server.handle("/mod-parts/no-total.glb", (method, headers, res) -> {
            requests.add(method + " /mod-parts/no-total.glb");
            res.header("Content-Type", "model/gltf-binary");
            res.contentLength(1);
            if ("GET".equals(method)) {
                res.header("Content-Range", "bytes 0-0/*");
                res.status(206);
            } else {
                res.status(403);
            }
        });
        server.start();

        LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe(
                "LemoTest/1.0", baseUrl + "/mod-parts/no-total.glb", localOnlyPolicy());

        assertNull("Range 206 缺有效总长必须拒绝，不得退回 Content-Length", probe);
    }

    @Test
    public void rangeGet200FullBodyUsesContentLength() throws Exception {
        // 服务端忽略 Range 直接回 200：Content-Length 是完整大小，允许入队。
        server.handle("/mod-parts/full-ok.glb", (method, headers, res) -> {
            requests.add(method + " /mod-parts/full-ok.glb");
            res.header("Content-Type", "model/gltf-binary");
            res.contentLength(292760);
            res.status(200);
        });
        server.start();

        LemoDownloadProbe.Probe probe = LemoDownloadProbe.probe(
                "LemoTest/1.0", baseUrl + "/mod-parts/full-ok.glb", localOnlyPolicy());

        assertNotNull("200 + Content-Length 是完整大小，应允许", probe);
        assertEquals(292760L, probe.contentLength);
    }

    private LemoDownloadProbe.RedirectPolicy localOnlyPolicy() {
        return (url, now) -> url.startsWith(baseUrl + "/");
    }

    /** 复现 OSS 预签名 GET：HEAD 按 GET 签名校验失败，Range GET 返回 206。 */
    private void registerPresignedGet(String path, int headStatus) {
        server.handle(path, (method, headers, res) -> {
            requests.add(method + " " + path);
            if ("HEAD".equals(method)) {
                // 真实 OSS 返回 403 SignatureDoesNotMatch；HEAD 无正文，用响应头提示。
                res.header("Content-Type", "application/xml");
                res.header("x-oss-err-code", "SignatureDoesNotMatch");
                res.status(headStatus);
                return;
            }
            String range = headers.get("range");
            if (!"bytes=0-0".equals(range)) {
                res.status(400);
                return;
            }
            res.header("Content-Type", "model/gltf-binary");
            res.header("Content-Range", "bytes 0-0/292760");
            res.status(206);
            res.body(new byte[]{'x'});
        });
    }

    private void redirect(String path, String location) {
        server.handle(path, (method, headers, res) -> {
            requests.add(method + " " + path);
            res.header("Location", location);
            res.status(302);
        });
    }

    /** 只回响应头的 200（HEAD 不需要正文）。 */
    private void respond(String path, int status, String contentType) {
        server.handle(path, (method, headers, res) -> {
            requests.add(method + " " + path);
            res.header("Content-Type", contentType);
            res.status(status);
        });
    }

    /* ------------------------------------------------------------------ */

    private interface Handler {
        void handle(String method, Map<String, String> headers, Response res) throws IOException;
    }

    private static final class Response {
        int status = 200;
        int contentLength = -1;
        final Map<String, String> headers = new LinkedHashMap<>();
        byte[] body = new byte[0];

        void status(int value) {
            this.status = value;
        }

        void header(String name, String value) {
            headers.put(name, value);
        }

        void body(byte[] value) {
            this.body = value == null ? new byte[0] : value;
        }

        /** 显式声明 Content-Length（用 200 模拟"服务端忽略 Range"时不用真发 292KB）。 */
        void contentLength(int value) {
            this.contentLength = value;
        }
    }

    /**
     * 最小 HTTP/1.1 服务端：一次一个连接，读请求行 + 头，按路径（忽略 query）
     * 派发，写响应后立刻关闭连接（Connection: close，避免 keep-alive 干扰断言）。
     */
    private static final class TinyServer {
        private final ServerSocket socket;
        private final Map<String, Handler> handlers = new HashMap<>();
        private Thread thread;
        private volatile boolean running;

        TinyServer() throws IOException {
            socket = new ServerSocket();
            socket.bind(new InetSocketAddress("127.0.0.1", 0));
        }

        int port() {
            return socket.getLocalPort();
        }

        void handle(String path, Handler handler) {
            handlers.put(path, handler);
        }

        void start() {
            running = true;
            thread = new Thread(() -> {
                while (running) {
                    try (Socket client = socket.accept()) {
                        serveOne(client);
                    } catch (IOException error) {
                        if (!running) return;
                    }
                }
            }, "lemo-tiny-http");
            thread.setDaemon(true);
            thread.start();
        }

        private void serveOne(Socket client) throws IOException {
            InputStream in = client.getInputStream();
            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) return;
            String[] parts = requestLine.split(" ");
            String method = parts.length > 0 ? parts[0] : "";
            String target = parts.length > 1 ? parts[1] : "/";
            String path = target;
            int question = path.indexOf('?');
            if (question >= 0) path = path.substring(0, question);

            Map<String, String> headers = new HashMap<>();
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon <= 0) continue;
                headers.put(
                        line.substring(0, colon).trim().toLowerCase(java.util.Locale.ROOT),
                        line.substring(colon + 1).trim());
            }
            // 请求体（本用例不发 body，但读到声明的长度可避免连接错位）。
            String length = headers.get("content-length");
            if (length != null) {
                try {
                    int remaining = Integer.parseInt(length.trim());
                    while (remaining > 0) remaining -= Math.max(1, in.skip(remaining));
                } catch (NumberFormatException ignored) {
                    // 忽略：用例不发 body。
                }
            }

            Response res = new Response();
            Handler handler = handlers.get(path);
            if (handler == null) {
                res.status(404);
            } else {
                handler.handle(method, headers, res);
            }
            writeResponse(client.getOutputStream(), res);
        }

        private static String readLine(InputStream in) throws IOException {
            StringBuilder sb = new StringBuilder();
            int c;
            while ((c = in.read()) != -1) {
                if (c == '\n') break;
                if (c != '\r') sb.append((char) c);
            }
            if (c == -1 && sb.length() == 0) return null;
            return sb.toString();
        }

        private static void writeResponse(OutputStream out, Response res) throws IOException {
            StringBuilder head = new StringBuilder();
            head.append("HTTP/1.1 ").append(res.status).append(' ');
            head.append(res.status == 200 ? "OK"
                    : res.status == 206 ? "Partial Content"
                    : res.status == 302 ? "Found"
                    : res.status == 403 ? "Forbidden"
                    : res.status == 404 ? "Not Found"
                    : res.status == 405 ? "Method Not Allowed"
                    : res.status == 501 ? "Not Implemented"
                    : "Error");
            head.append("\r\n");
            for (Map.Entry<String, String> entry : res.headers.entrySet()) {
                head.append(entry.getKey()).append(": ").append(entry.getValue()).append("\r\n");
            }
            boolean headRequest = res.body.length == 0;
            int declaredLength = res.contentLength >= 0 ? res.contentLength : res.body.length;
            head.append("Content-Length: ").append(declaredLength).append("\r\n");
            head.append("Connection: close\r\n\r\n");
            out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
            if (!headRequest) out.write(res.body);
            out.flush();
        }

        void close() {
            running = false;
            try {
                socket.close();
            } catch (IOException ignored) {
                // 关闭失败无可恢复动作。
            }
            if (thread != null) {
                try {
                    thread.join(1000L);
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
            }
        }
    }
}
