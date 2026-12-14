package com.between.reader

import kotlinx.coroutines.*
import org.json.JSONObject
import java.net.URI
import javax.net.ssl.HttpsURLConnection
import java.io.ByteArrayOutputStream
import java.util.concurrent.ConcurrentHashMap

/** Native-only secret lookup, endpoint-bound. Never returned to the WebView. */
class AiBridge(private val scope: CoroutineScope, private val send: (JSONObject) -> Unit, private val vault: SecretVault) {
    private data class Call(val job: Job, var connection: HttpsURLConnection? = null)
    private val calls = ConcurrentHashMap<String, Call>()
    fun cancel(id: String) { calls.remove(id)?.let { it.connection?.disconnect(); it.job.cancel() } }
    fun close() { calls.keys.toList().forEach(::cancel) }
    fun complete(p: JSONObject) {
        val id = p.optString("id")
        if (!id.matches(Regex("[A-Za-z0-9-]{1,100}"))) return
        fun fail(message: String) { send(JSONObject().put("type", "ai.result").put("id", id).put("ok", false).put("message", message)) }
        if (calls.size >= 2 || calls.containsKey(id)) { fail("AI 并发请求已达上限"); return }
        val url = p.optString("url")
        val key = vault.get(url) ?: run { fail("请先为该 HTTPS 地址填写个人 API Key"); return }
        val body = p.optJSONObject("body")?.toString() ?: ""
        if (!NativePolicy.validEndpoint(url) || !NativePolicy.validSecret(key) || body.length !in 1..50000) { fail("无效的 HTTPS 服务配置或请求"); return }
        val uri = URI(url)
        val job = scope.launch(Dispatchers.IO, start = CoroutineStart.LAZY) {
            var conn: HttpsURLConnection? = null
            try {
                conn = uri.toURL().openConnection() as HttpsURLConnection
                calls[id]?.connection = conn
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 15000; conn.readTimeout = 40000
                conn.requestMethod = "POST"; conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conn.setRequestProperty("Authorization", "Bearer $key")
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                val status = conn.responseCode
                if (status !in 200..299) {
                    val errDetail = runCatching { conn.errorStream?.bufferedReader()?.readText()?.take(240) }.getOrNull().orEmpty()
                    val msg = runCatching { JSONObject(errDetail).optJSONObject("error")?.optString("message") }.getOrNull().orEmpty()
                    fail(when(status){401,403 -> "鉴权失败，请检查 API Key";429 -> "请求额度或速率受限";else -> if (msg.isNotBlank()) "HTTP $status: $msg" else "HTTP $status"})
                    return@launch
                }
                val bytes = ByteArrayOutputStream()
                conn.inputStream.use { input -> val buf=ByteArray(8192); while(true){ensureActive(); val n=input.read(buf); if(n<0)break; require(bytes.size()+n<=1024*1024){"响应超过 1MB"}; bytes.write(buf,0,n)} }
                ensureActive()
                val data = JSONObject(bytes.toString("UTF-8"))
                send(JSONObject().put("type", "ai.result").put("id",id).put("ok",true).put("data",data))
            } catch (_: CancellationException) { /* cancelled by caller */ }
            catch (_: Exception) { if (isActive) fail("网络请求失败、超时或响应无效") }
            finally { conn?.disconnect(); calls.remove(id) }
        }
        calls[id] = Call(job); job.start()
    }
}
