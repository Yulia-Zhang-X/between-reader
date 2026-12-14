package com.between.reader

import android.os.Bundle
import android.app.AlertDialog
import android.widget.EditText
import android.text.InputType
import android.view.WindowManager
import java.net.URI
import android.media.AudioManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import org.json.JSONArray
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.*
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.OnBackPressedCallback
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.util.UUID
import java.util.Locale
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/** M0/M1 native host. Shared reader UI runs under an isolated app-owned origin. Native HTTPS transport; WebView requests are isolated. */
class MainActivity : ComponentActivity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val origin = "https://appassets.androidplatform.net"
    private val limit = 32L * 1024 * 1024
    private lateinit var web: WebView
    private lateinit var incoming: File
    private lateinit var originals: File
    private val pending = ConcurrentHashMap<String, File>()
    private var activeToken: String? = null
    private val queue = ArrayDeque<Uri>()
    private lateinit var aiBridge: AiBridge
    private lateinit var vault: SecretVault
    private lateinit var backupBridge: BackupBridge
    private var webPickerCallback: ValueCallback<Array<Uri>>? = null
    private var backupReadToken: String? = null
    private var backupPicking = false
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var speechId: String? = null
    private lateinit var audioManager: AudioManager
    private lateinit var focusRequest: AudioFocusRequest
    private var hasFocus = false
    fun controlAudio(command: String) {
        send(JSONObject().put("type","tts.control").put("command",command))
    }
    private fun mediaIntent() = android.content.Intent(this, ListeningService::class.java)
    @Synchronized private fun stopSpeech(interrupted: Boolean = false) {
        val id = speechId; speechId = null
        tts?.stop()
        if (hasFocus) { audioManager.abandonAudioFocusRequest(focusRequest); hasFocus = false }
        if (interrupted && id != null) send(JSONObject().put("type","tts.interrupt").put("id",id).put("message","音频焦点变化，已暂停"))
    }
    private fun finishSpeech(id: String?, event: String) { runOnUiThread {
        if (id == null || id != speechId) return@runOnUiThread
        speechId = null
        if (hasFocus) { audioManager.abandonAudioFocusRequest(focusRequest); hasFocus = false }
        send(JSONObject().put("type",event).put("id",id))
    } }
    private var currentSpeechTitle: String? = null
    private var ttsEnginePkg: String? = null
    private var autoSwitchedGoogleTts = false
    private fun emitTtsVoices() {
        val engine = tts ?: return
        val list = JSONArray()
        engine.voices.orEmpty().filter { it.locale.language == "en" }
            .sortedWith(compareByDescending<android.speech.tts.Voice> { it.locale == Locale.US }
                .thenByDescending { it.locale == Locale.UK }
                .thenByDescending { !it.name.endsWith("-language") }
                .thenByDescending { it.quality }
                .thenBy { it.name })
            .take(200)
            .forEach { v -> list.put(JSONObject().put("id", v.name).put("name", v.name).put("online", v.isNetworkConnectionRequired).put("quality", v.quality)) }
        val enginesJson = JSONArray()
        engine.engines.orEmpty().forEach { info ->
            enginesJson.put(JSONObject().put("id", info.name).put("label", info.label))
        }
        val activeEngine = ttsEnginePkg ?: runCatching { engine.defaultEngine }.getOrNull().orEmpty()
        send(JSONObject().put("type", "tts.voices").put("voices", list).put("engine", activeEngine).put("engines", enginesJson))
    }
    private fun initTts(enginePkg: String? = null) {
        ttsReady = false
        tts?.stop()
        tts?.shutdown()
        ttsEnginePkg = enginePkg
        val listener = TextToSpeech.OnInitListener { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) {
                tts?.language = Locale.US
                tts?.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                tts?.setOnUtteranceProgressListener(object: UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) { send(JSONObject().put("type","tts.start").put("id",utteranceId)) }
                    override fun onDone(utteranceId: String?) { finishSpeech(utteranceId,"tts.done") }
                    override fun onError(utteranceId: String?) { finishSpeech(utteranceId,"tts.error") }
                    override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) {
                        send(JSONObject().put("type","tts.range").put("id",utteranceId).put("start",start).put("end",end))
                    }
                })
                val engine = tts
                if (engine != null && enginePkg == null && !autoSwitchedGoogleTts) {
                    val enCount = engine.voices.orEmpty().count { it.locale.language == "en" }
                    val hasGoogle = engine.engines.orEmpty().any { it.name == "com.google.android.tts" }
                    if (enCount <= 1 && hasGoogle && runCatching { engine.defaultEngine }.getOrNull() != "com.google.android.tts") {
                        autoSwitchedGoogleTts = true
                        runOnUiThread { initTts("com.google.android.tts") }
                        return@OnInitListener
                    }
                }
                runOnUiThread { emitTtsVoices() }
            }
        }
        tts = if (enginePkg.isNullOrBlank()) TextToSpeech(this, listener) else TextToSpeech(this, listener, enginePkg)
    }
    private fun startSpeech(p: JSONObject, id: String) {
        stopSpeech()
        val text = p.optString("text"); val rate = p.optDouble("rate",1.0)
        fun fail(msg: String) { send(JSONObject().put("type","tts.error").put("id",id).put("message",msg)) }
        val engine = tts
        if (!ttsReady || engine == null || text.length !in 1..900 || id.length !in 1..100 || !rate.isFinite() || rate !in 0.5..1.75) { fail("TTS 未就绪或参数无效"); return }
        val online = p.optBoolean("online",false)
        val locale = if (p.optString("lang") == "zh") Locale.SIMPLIFIED_CHINESE else Locale.US
        val voices = engine.voices.orEmpty().filter { it.locale.language == locale.language && (online || !it.isNetworkConnectionRequired) }
        val preferred = p.optString("voice")
        val selected = if (preferred.isNotEmpty()) voices.firstOrNull { it.name == preferred } else {
            val naturalHint = setOf("tpf", "iom", "iol", "iog", "rjs")
            voices.maxWithOrNull(compareBy<android.speech.tts.Voice>(
                { it.locale == locale },
                { online && it.isNetworkConnectionRequired },
                { !it.name.endsWith("-language") },
                { it.quality },
                { naturalHint.any { tag -> it.name.contains("-$tag-") } },
                { it == engine.defaultVoice }
            ))
        }
        if (selected == null) { fail(if (locale.language == "zh") "未找到中文语音，请安装中文语音包" else "未找到选定的英语语音，请安装离线语音或调整设置"); return }
        if (engine.setVoice(selected) != TextToSpeech.SUCCESS || engine.setSpeechRate(rate.toFloat()) != TextToSpeech.SUCCESS) { fail("语音配置失败"); return }
        if (audioManager.requestAudioFocus(focusRequest) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { fail("暂时无法获取音频焦点"); return }
        hasFocus = true; speechId = id
        if (p.has("id")) {
            currentSpeechTitle = p.optString("title").take(120).ifBlank { null }
            ListeningService.reader = java.lang.ref.WeakReference(this)
            try {
                startForegroundService(mediaIntent().setAction("playing").putExtra("title", currentSpeechTitle))
            } catch (_: IllegalStateException) {
                stopSpeech()
                fail("请返回阅读器继续播放")
                return
            }
        }
        if (engine.speak(text,TextToSpeech.QUEUE_FLUSH,null,id) != TextToSpeech.SUCCESS) { stopSpeech(); fail("朗读请求失败") }
    }

    private val picker = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        queue.addAll(uris); nextImport()
    }
    private val exportPicker = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        scope.launch(Dispatchers.IO) { backupBridge.complete(uri) }
    }
    private val webPicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        webPickerCallback?.onReceiveValue(uri?.let { arrayOf(it) });webPickerCallback=null
    }
    private val restorePicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        backupPicking=false
        if(uri!=null && backupReadToken==null) {
            val token=UUID.randomUUID().toString();backupReadToken=token
            scope.launch {
                val f=File(incoming,token)
                try {
                    withContext(Dispatchers.IO) {
                        contentResolver.openInputStream(uri)?.use { input -> f.outputStream().use { out ->
                            val buf=ByteArray(65536);var nTotal=0L
                            while(true){ val n=input.read(buf);if(n<0)break;nTotal+=n;require(nTotal<=96L*1024*1024){"备份超过 96MB"};out.write(buf,0,n) }
                        } } ?: error("无法读取备份")
                    }
                    pending[token]=f;send(JSONObject().put("type","system.backupFile").put("token",token))
                } catch(_:Exception) { f.delete();backupReadToken=null;send(JSONObject().put("type","system.backupError").put("message","读取失败或备份超过 96MB")) }
            }
        } else send(JSONObject().put("type","system.backupError").put("message","已取消选择备份"))
    }
    private fun systemReply(id:String, ok:Boolean, message:String="", configured:Boolean=false) {
        send(JSONObject().put("type","system.result").put("id",id).put("ok",ok).put("message",message).put("configured",configured))
    }
    private fun validEndpoint(url:String):Boolean = NativePolicy.validEndpoint(url)
    private fun configureSecret(id:String,url:String) {
        if(!validEndpoint(url)){systemReply(id,false,"服务地址无效");return}
        val edit=EditText(this).apply { inputType=InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD; isSingleLine=true; hint="API Key"; importantForAutofill=android.view.View.IMPORTANT_FOR_AUTOFILL_NO }
        val dialog=AlertDialog.Builder(this).setTitle("填写个人 API Key（仅存本机）").setMessage("仅加密保存在当前设备，且仅向此地址发送：\n$url").setView(edit).setPositiveButton("保存",null).setNegativeButton("取消"){_,_->systemReply(id,false,"已取消")}.create()
        dialog.setOnCancelListener { systemReply(id,false,"已取消") }
        dialog.setOnShowListener { dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE);dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val secret=edit.text.toString().trim();if(!NativePolicy.validSecret(secret)){edit.error="密钥无效";return@setOnClickListener}
            runCatching { vault.save(url,secret) }.onSuccess{edit.text.clear();dialog.dismiss();systemReply(id,true,configured=true)}.onFailure{edit.error="安全存储失败，请重试"}
        } };dialog.show()
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        vault = SecretVault(this)
        aiBridge = AiBridge(scope, ::send, vault)
        backupBridge = BackupBridge(this, { name -> runOnUiThread { exportPicker.launch(name) } }, { id,ok,msg -> systemReply(id,ok,msg) })
        incoming = File(filesDir,"incoming").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
        originals = File(filesDir,"books").apply { mkdirs() }
        audioManager = getSystemService(AUDIO_SERVICE) as AudioManager
        val attrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
        focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(attrs).setWillPauseWhenDucked(true).setOnAudioFocusChangeListener { change -> if (change < 0) stopSpeech(true) }.build()
        initTts()
        web = WebView(this)
        val assets = WebViewAssetLoader.Builder().addPathHandler("/assets/",WebViewAssetLoader.AssetsPathHandler(this)).build()
        web.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true
            allowFileAccess = false; allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false; setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        web.webViewClient = object: WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?) = request?.url?.toString() != "$origin/assets/www/index.html"
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val uri = request?.url ?: return blocked()
                if (uri.scheme != "https" || uri.host != "appassets.androidplatform.net" || (uri.port != -1 && uri.port != 443)) return blocked()
                val path = uri.path ?: return blocked()
                if (path.startsWith("/private/")) {
                    val token = path.removePrefix("/private/")
                    val file = pending[token] ?: return blocked()
                    return try {
                        WebResourceResponse(
                            "application/octet-stream",
                            null,
                            200,
                            "OK",
                            mapOf("Cache-Control" to "no-store", "Access-Control-Allow-Origin" to origin, "Content-Length" to file.length().toString()),
                            FileInputStream(file)
                        )
                    } catch (_:Exception) { blocked() }
                }
                if (!path.startsWith("/assets/www/")) return blocked()
                return assets.shouldInterceptRequest(uri) ?: blocked()
            }
            override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                if (view == web && !isDestroyed) {
                    runOnUiThread { recreate() }
                    return true
                }
                return false
            }
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web,"BetweenNative",setOf(origin)) { _, message, sourceOrigin, isMainFrame, _ ->
                if (!isMainFrame || sourceOrigin.toString().trimEnd('/') != origin) return@addWebMessageListener
                val data = message.data ?: return@addWebMessageListener
                if (data.length > 65536) return@addWebMessageListener
                runCatching { handle(JSONObject(data)) }
            }
        }
        web.webChromeClient = object: WebChromeClient() {
            override fun onShowFileChooser(webView: WebView?, callback: ValueCallback<Array<Uri>>?, params: FileChooserParams?): Boolean {
                // Only the trusted app uses these inputs for vocabulary files. Backup ZIP uses a bounded private staging token.
                val types=params?.acceptTypes.orEmpty().joinToString(",").lowercase()
                if(!types.contains("csv")&&!types.contains("json")){callback?.onReceiveValue(null);return true}
                if(webPickerCallback!=null){callback?.onReceiveValue(null);return true}
                webPickerCallback=callback;webPicker.launch(arrayOf("*/*"));return true
            }
        }
        setContent { AndroidView(factory = { web }, modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)) }
        onBackPressedDispatcher.addCallback(this,object: OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { web.evaluateJavascript("(()=>{const d=document.querySelector('dialog[open]');if(d){if(!d.querySelector('.close:disabled'))d.close();return true}const f=document.querySelector('.immersive #focusReader');if(f){f.click();return true}const b=document.querySelector('#back');if(b){b.click();return true}return false})()") { used -> if(used != "true") finish() } }
        })
        web.loadUrl("$origin/assets/www/index.html")
    }
    private fun blocked() = WebResourceResponse("text/plain","UTF-8",403,"Forbidden",mapOf("Cache-Control" to "no-store"),"Blocked".byteInputStream())
    private fun send(data: JSONObject) { runOnUiThread { if (!isDestroyed && ::web.isInitialized) web.evaluateJavascript("window.BetweenReceive?.(${data.toString()})",null) } }
    private fun resolveImportName(rawName: String?, mime: String?, file: File): String {
        val knownExts = setOf("epub", "txt", "html", "htm", "md", "markdown", "fb2", "mobi", "azw3", "azw")
        val cleaned = rawName?.substringAfterLast('/')?.substringAfterLast('\\')?.trim().orEmpty()
        val ext = cleaned.substringAfterLast('.', "").lowercase()
        if (cleaned.isNotEmpty() && ext in knownExts) return cleaned
        val inferred = when (mime?.lowercase()?.substringBefore(';')?.trim()) {
            "application/epub+zip" -> "epub"
            "application/x-mobipocket-ebook", "application/vnd.amazon.mobi8-ebook" -> "azw3"
            "application/x-fictionbook+xml" -> "fb2"
            "text/html", "application/xhtml+xml" -> "html"
            "text/markdown" -> "md"
            else -> runCatching {
                val head = ByteArray(128)
                val n = FileInputStream(file).use { it.read(head) }
                when {
                    n >= 4 && head[0] == 0x50.toByte() && head[1] == 0x4B.toByte() -> "epub"
                    n >= 68 && String(head, 60, 8, Charsets.US_ASCII).let { it == "BOOKMOBI" || it == "TEXtREAd" } -> "mobi"
                    n > 0 && String(head, 0, n, Charsets.UTF_8).let { it.contains("<FictionBook", ignoreCase = true) } -> "fb2"
                    n > 0 && String(head, 0, n, Charsets.UTF_8).let { it.contains("<html", ignoreCase = true) || it.contains("<!doctype html", ignoreCase = true) } -> "html"
                    else -> "txt"
                }
            }.getOrDefault("txt")
        }
        val base = cleaned.substringBeforeLast('.').ifBlank { "book" }
        return "$base.$inferred"
    }
    private fun nextImport() {
        if (activeToken != null || queue.isEmpty()) return
        val uri = queue.removeFirst(); val token = UUID.randomUUID().toString(); activeToken = token
        scope.launch {
            try {
                val (f,name) = withContext(Dispatchers.IO) {
                    val rawName = runCatching {
                        contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use { if(it.moveToFirst()) it.getString(0) else null }
                    }.getOrNull() ?: uri.lastPathSegment
                    val mime = runCatching { contentResolver.getType(uri) }.getOrNull()
                    val f = File(incoming,token)
                    try {
                        contentResolver.openInputStream(uri)?.use { input -> f.outputStream().use { out ->
                            val buffer = ByteArray(65536); var total=0L
                            while(true){ val n=input.read(buffer); if(n<0)break; total+=n; require(total<=limit){"文件超过 32MB 阶段限制"}; out.write(buffer,0,n) }
                        } } ?: error("无法读取所选文件，请从本地文件管理器选择")
                        require(f.length() > 0L) { "所选文件为空" }
                        f to resolveImportName(rawName, mime, f)
                    } catch(e:Exception){f.delete();throw e}
                }
                pending[token]=f; send(JSONObject().put("type","library.file").put("token",token).put("name",name))
            } catch(e:Exception){ activeToken=null; send(JSONObject().put("type","library.error").put("message",e.message?:"导入失败")); nextImport() }
        }
    }
    private fun handle(m: JSONObject) {
        if(m.optInt("v") != 1 || m.optString("requestId").length !in 1..100) return
        val p = m.optJSONObject("payload") ?: JSONObject()
        when(m.optString("type")) {
            "secret.status" -> systemReply(p.optString("id"),true,configured=validEndpoint(p.optString("url"))&&vault.get(p.optString("url"))!=null)
            "secret.configure" -> configureSecret(p.optString("id"),p.optString("url"))
            "secret.clear" -> { aiBridge.close();runCatching { vault.clear() }.onSuccess{systemReply(p.optString("id"),true)}.onFailure{systemReply(p.optString("id"),false,"清除密钥失败")} }
            "backup.pick" -> if(!backupPicking&&backupReadToken==null&&activeToken==null){backupPicking=true;restorePicker.launch(arrayOf("*/*"))}
            "backup.release" -> { val token=p.optString("token");if(token==backupReadToken){pending.remove(token)?.delete();backupReadToken=null} }
            "backup.begin", "backup.chunk", "backup.finish", "backup.abort" -> backupBridge.handle(m.optString("type"),p)
            "ai.complete" -> aiBridge.complete(p)
            "ai.cancel" -> aiBridge.cancel(p.optString("id"))
            "library.pick" -> {
                if(activeToken==null&&!backupPicking&&backupReadToken==null) picker.launch(arrayOf("*/*"))
                else send(JSONObject().put("type","library.error").put("message","正在处理上一项文件操作，请稍候"))
            }
            "library.finish" -> {
                val token=p.optString("token"); if(token!=activeToken)return
                val f=pending.remove(token) ?: run { activeToken = null; nextImport(); return }
                val accepted=p.optBoolean("accepted"); val id=p.optString("id")
                scope.launch {
                    try { withContext(Dispatchers.IO) {
                        if(accepted && id.matches(Regex("[0-9a-f]{64}"))) {
                            val digest=MessageDigest.getInstance("SHA-256"); f.inputStream().use { input -> val b=ByteArray(65536); while(true){val n=input.read(b); if(n<0)break; digest.update(b,0,n)} }
                            val actual=digest.digest().joinToString(""){ "%02x".format(it.toInt() and 255) }
                            require(actual==id){"文件哈希不一致"}; val dest=File(originals,id); if(!dest.exists()&&!f.renameTo(dest)) f.copyTo(dest, overwrite = true)
                        }
                    } } catch(e:Exception){send(JSONObject().put("type","library.error").put("message",e.message?:"归档失败"))} finally{f.delete();activeToken=null;nextImport()}
                }
            }
            "library.delete" -> { val id=p.optString("id"); if(id.matches(Regex("[0-9a-f]{64}"))) scope.launch(Dispatchers.IO){File(originals,id).delete()} }
            "library.sync" -> {
                val arr = p.optJSONArray("ids")
                if (arr != null) {
                    val keep = (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { id -> id.matches(Regex("[0-9a-f]{64}")) } }.toSet()
                    scope.launch(Dispatchers.IO) { originals.listFiles()?.forEach { f -> if (f.name !in keep) f.delete() } }
                }
            }
            "tts.probe" -> startSpeech(JSONObject().put("text",p.optString("text").take(900)).put("rate",p.optDouble("rate",0.9)).put("voice",p.optString("voice")).put("online",p.optBoolean("online",false)),m.optString("requestId"))
            "tts.speak" -> startSpeech(p,p.optString("id"))
            "tts.voices" -> emitTtsVoices()
            "tts.setEngine" -> {
                val pkg = p.optString("engine").trim()
                if (pkg.isNotEmpty() && tts?.engines.orEmpty().any { it.name == pkg }) {
                    initTts(pkg)
                }
            }
            "tts.openSettings" -> runCatching {
                startActivity(android.content.Intent("com.android.settings.TTS_SETTINGS").addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
            }.onFailure { send(JSONObject().put("type","library.error").put("message","无法打开系统语音设置，请在系统设置中搜索「文字转语音」")) }
            "tts.pause" -> {
                stopSpeech()
                if (ListeningService.reader.get() === this) startService(mediaIntent().setAction("paused").putExtra("title", currentSpeechTitle))
            }
            "tts.stop" -> { stopSpeech(); currentSpeechTitle = null; stopService(mediaIntent()) }
            "app.ready" -> {
                activeToken = null; queue.clear(); pending.clear()
                if (ttsReady) emitTtsVoices()
                if (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) {
                    send(JSONObject().put("type","library.samples"))
                }
            }
            "reader.ready", "location.changed", "selection.changed", "word.tapped" -> Unit
        }
    }

    override fun onDestroy() {
        if (ListeningService.reader.get() === this) {
            ListeningService.reader.clear()
            stopService(mediaIntent())
        }
        if(::aiBridge.isInitialized)aiBridge.close(); if(::backupBridge.isInitialized)backupBridge.clear();webPickerCallback?.onReceiveValue(null);webPickerCallback=null;scope.cancel(); stopSpeech();tts?.shutdown(); if(::web.isInitialized)web.destroy(); super.onDestroy() }
}
