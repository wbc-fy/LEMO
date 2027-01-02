package com.lemo67.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal val ownerPattern = Regex("[a-zA-Z0-9]{15}")

internal class Account(val auth: JSONObject) {
    val token = auth.getString("token").also { require(it.isNotBlank() && it.length <= 8192) }
    private val record = auth.getJSONObject("record")
    val owner = record.getString("id").also { require(ownerPattern.matches(it)) }
    val name = record.optString("name").ifBlank { record.optString("handle").ifBlank { "乐模用户" } }
}

/** 只保存服务端确认过的会话。密码、短信码与待分龄的会话不落盘。 */
internal class SessionVault(context: Context) {
    private val file = AtomicFile(File(context.noBackupFilesDir, "native-login"))
    private val alias = "lemo-native-session"
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        return generator.generateKey()
    }

    fun save(account: Account) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val bytes = cipher.iv + cipher.doFinal(account.auth.toString().toByteArray())
        val out = file.startWrite()
        try {
            out.write(bytes)
            file.finishWrite(out)
        } catch (e: Exception) {
            file.failWrite(out)
            throw e
        }
    }

    fun restore(): Account? = try {
        val data = file.readFully()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, data, 0, 12))
        Account(JSONObject(String(cipher.doFinal(data, 12, data.size - 12), Charsets.UTF_8)))
    } catch (_: Exception) { null }

    fun clear() {
        file.delete()
        check(!file.baseFile.exists())
    }
}

internal class AccessDenied : IOException()
internal class ApiFailure(val status: Int, val cabinetConflict: Boolean = false) : IOException()

// 与 Web isVersionConflict 同步。仅解析版本字段，不保存服务端错误正文。
internal fun cabinetConflict(status: Int, body: String): Boolean {
    if (status != 400) return false
    val error = runCatching { JSONObject(body) }.getOrNull() ?: return false
    return error.optJSONObject("data")?.optJSONObject("expectedUpdatedAt")?.optString("code") == "cabinet_conflict" ||
        error.optString("message").contains("别的设备")
}

/** 预览和专项验收分包固定地址，后台冷启动也不会切换到另一环境。 */
internal open class NativeApi {
    protected open val base = BuildConfig.NATIVE_BASE
    private fun request(path: String, token: String?, body: JSONObject?, limit: Int, origin: String = base,
                        method: String = if (body == null) "GET" else "POST",
                        album: List<UploadImage>? = null): ByteArray {
        val conn = URL(origin + path).openConnection() as HttpURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 8000
            conn.readTimeout = if (album == null) 15000 else 60000
            conn.useCaches = false
            if (token != null) conn.setRequestProperty("Authorization", token)
            conn.requestMethod = method
            if (album != null) {
                conn.doOutput = true
                val boundary = "lemo" + nonce()
                conn.setChunkedStreamingMode(65536)
                conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
                java.io.DataOutputStream(conn.outputStream.buffered()).use { out ->
                    for (file in album) {
                        out.writeBytes("--$boundary\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"${file.name}\"\r\n")
                        out.writeBytes("Content-Type: ${file.mime}\r\n\r\n")
                        file.source.inputStream().use { it.copyTo(out, 65536) }
                        out.writeBytes("\r\n")
                    }
                    out.writeBytes("--$boundary--\r\n")
                }
            } else if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val status = conn.responseCode
            if (status == 401 || status == 403) throw AccessDenied()
            if (status !in 200..299) {
                val conflict = status == 400 && method == "PATCH" &&
                    path.startsWith("/api/collections/owned_models/records/") && runCatching {
                        conn.errorStream?.bufferedReader(Charsets.UTF_8)?.use { reader ->
                            val buffer = CharArray(8193)
                            var count = 0
                            while (count < buffer.size) {
                                val n = reader.read(buffer, count, buffer.size - count)
                                if (n <= 0) break
                                count += n
                            }
                            count < buffer.size && cabinetConflict(status, String(buffer, 0, count))
                        } == true
                    }.getOrDefault(false)
                throw ApiFailure(status, conflict)
            }
            if (conn.contentLength > limit) throw IOException()
            return conn.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(32768)
                while (true) {
                    val n = input.read(buf)
                    if (n == -1) break
                    if (out.size() + n > limit) throw IOException()
                    out.write(buf, 0, n)
                }
                if (conn.contentLength >= 0 && out.size() != conn.contentLength) throw IOException("响应未完整接收")
                out.toByteArray()
            }
        } finally { conn.disconnect() }
    }
    fun json(path: String, token: String? = null, body: JSONObject? = null) =
        JSONObject(String(request(path, token, body, 12 * 1024 * 1024), Charsets.UTF_8))

    internal open fun patch(path: String, token: String, body: JSONObject?, album: List<UploadImage>? = null) =
        JSONObject(String(request(path, token, body, 4 * 1024 * 1024, method = "PATCH", album = album), Charsets.UTF_8))

    fun resolveProduct(key: String): JSONObject {
        val website = if (base == "https://api.lemo67.com") "https://lemo67.com" else base
        // 只发公开发行键，禁止向网页发送账号凭证。
        return JSONObject(String(request("/api/kit-releases/resolve?key=$key", null, null, 8192, website), Charsets.UTF_8))
    }

    fun deleteNote(id: String, token: String) {
        require(ownerPattern.matches(id))
        request("/api/collections/owned_model_parts/records/$id", token, null, 8192, method = "DELETE")
    }

    fun photo(path: String, token: String): ByteArray {
        val limit = 8 * 1024 * 1024
        if (!path.startsWith("/api/cabinet/photos?")) return request(path, token, null, limit)
        val website = if (base == "https://api.lemo67.com") "https://lemo67.com" else base
        val ticket = request(path, token, null, 8192, website)
        val address = URL(JSONObject(String(ticket, Charsets.UTF_8)).getString("url"))
        val id = android.net.Uri.parse(path).getQueryParameter("id")
        if (address.protocol != "https" || address.userInfo != null || address.path != "/$id/1440.jpg" ||
            address.host.isEmpty() || address.port !in listOf(-1, 443)) throw IOException()
        // CDN 只收到服务端签发的临时链接，不转发登录凭证，不将链接落盘。
        return request(address.toString(), null, null, limit, "")
    }

    fun password(identity: String, password: String) = Account(json("/api/collections/users/auth-with-password",
        body = JSONObject().put("identity", identity.trim()).put("password", password)))

    private fun phoneData(phone: String, revision: String) =
        JSONObject().put("smsPhone", phone).put("acceptedRevision", revision)

    fun phone(phone: String, code: String, revision: String) =
        Account(json("/api/lemo/sms/phone-auth", body = phoneData(phone, revision).put("smsCode", code)))

    fun refresh(previous: Account): Account {
        val auth = try {
            json("/api/collections/users/auth-refresh", previous.token, JSONObject())
        } catch (e: ApiFailure) {
            if (e.status == 400) throw AccessDenied() else throw e
        }
        return Account(auth).also { if (it.owner != previous.owner) throw AccessDenied() }
    }

    fun check(account: Account, band: String? = null): JSONObject {
        val flags = json("/api/lemo/self-flags", account.token)
        // verified 是邮箱验证位。手机号注册和现行用户名注册均允许没有邮箱的账号登录。
        if (!flags.getBoolean("ok") || flags.getBoolean("isBanned"))
            throw AccessDenied()
        val body = JSONObject().put("accountId", account.owner)
            .put("action", if (band == null) "status" else "declare").put("band", band)
        return json("/api/lemo/youth", account.token, body)
    }
}
