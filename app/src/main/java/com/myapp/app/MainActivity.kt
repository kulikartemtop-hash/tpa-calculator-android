package com.myapp.app

import android.app.DownloadManager
import android.content.Intent
import android.content.ActivityNotFoundException
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.speech.RecognizerIntent
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private var pendingApkUrl: String? = null
    private var pendingVoiceId: String? = null
    private val updatePrefs by lazy { getSharedPreferences("tpa_apk_download", MODE_PRIVATE) }
    private val apkDownloads by lazy { getSystemService(DOWNLOAD_SERVICE) as DownloadManager }
    private val mainHandler = Handler(Looper.getMainLooper())
    private val watchDownload = object : Runnable {
        override fun run() {
            if (checkApkDownload()) mainHandler.postDelayed(this, 1000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = android.graphics.Color.rgb(58, 6, 20)
        window.navigationBarColor = android.graphics.Color.rgb(6, 2, 4)

        pendingApkUrl = savedInstanceState?.getString("pendingApkUrl")
        pendingVoiceId = savedInstanceState?.getString("pendingVoiceId")
        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = true
            settings.setSupportMultipleWindows(true)
            addJavascriptInterface(AndroidBridge(), "TpaAndroid")
            webChromeClient = object : WebChromeClient() {
                override fun onCreateWindow(
                    view: WebView,
                    isDialog: Boolean,
                    isUserGesture: Boolean,
                    resultMsg: android.os.Message
                ): Boolean {
                    val popup = WebView(this@MainActivity)
                    popup.webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                            openExternal(request.url)
                            view.destroy()
                            return true
                        }

                        override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                            openExternal(Uri.parse(url))
                            view.stopLoading()
                            view.destroy()
                        }
                    }
                    val transport = resultMsg.obj as WebView.WebViewTransport
                    transport.webView = popup
                    resultMsg.sendToTarget()
                    return true
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                    assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    return if (uri.host == "appassets.androidplatform.net") false else {
                        openExternal(uri)
                        true
                    }
                }
            }
        }
        setContentView(webView)
        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html")
    }

    override fun onResume() {
        super.onResume()
        refreshDownloadWatch()
    }

    override fun onPause() {
        mainHandler.removeCallbacks(watchDownload)
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putString("pendingApkUrl", pendingApkUrl)
        outState.putString("pendingVoiceId", pendingVoiceId)
        super.onSaveInstanceState(outState)
    }

    private fun refreshDownloadWatch() {
        mainHandler.removeCallbacks(watchDownload)
        mainHandler.post(watchDownload)
    }

    private fun openExternal(uri: Uri) {
        if (uri.scheme != "https") return
        val allowedHosts = setOf("github.com", "api.github.com", "objects.githubusercontent.com", "t.me", "telegram.me", "wa.me", "whatsapp.com")
        if (uri.host !in allowedHosts) return
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
    }

    private fun startApkDownload(url: String) {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return
        if (uri.scheme != "https" || uri.host != "github.com" ||
            uri.pathSegments.size != 6 || uri.pathSegments[2] != "releases" ||
            uri.pathSegments[3] != "download" || !uri.lastPathSegment.orEmpty().endsWith(".apk", ignoreCase = true)
        ) {
            runOnUiThread { Toast.makeText(this, "Ссылка на APK недействительна", Toast.LENGTH_SHORT).show() }
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingApkUrl = url
            startActivityForResult(
                Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")),
                INSTALL_PERMISSION_REQUEST
            )
            return
        }
        if (updatePrefs.getLong("id", -1L) >= 0L) {
            Toast.makeText(this, "Загрузка обновления уже начата", Toast.LENGTH_SHORT).show()
            refreshDownloadWatch()
            return
        }
        runCatching {
            val root = requireNotNull(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS))
            val folder = File(root, "tpa-updates")
            if (!folder.exists()) check(folder.mkdirs())
            // Previous installer files are kept until the next requested download.
            folder.listFiles()?.filter { it.isFile && it.name.endsWith(".apk") }?.forEach { it.delete() }
            val name = "tpa-" + java.util.UUID.randomUUID() + ".apk"
            val request = DownloadManager.Request(uri)
                .setTitle("TPA Premium")
                .setDescription("Загрузка обновления")
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, "tpa-updates/$name")
            val id = apkDownloads.enqueue(request)
            if (!updatePrefs.edit().putLong("id", id).putString("name", name).commit()) {
                apkDownloads.remove(id)
                error("Could not save download state")
            }
            Toast.makeText(this, "Загружаю обновление…", Toast.LENGTH_SHORT).show()
            refreshDownloadWatch()
        }.onFailure {
            Toast.makeText(this, "Не удалось начать загрузку APK", Toast.LENGTH_LONG).show()
        }
    }

    // Poll only while visible. The owned DownloadManager row survives rotation,
    // app backgrounding, and process recreation without relying on a broadcast.
    private fun checkApkDownload(): Boolean {
        val id = updatePrefs.getLong("id", -1L)
        if (id < 0L) return false
        val status = runCatching {
            apkDownloads.query(DownloadManager.Query().setFilterById(id))?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                else DownloadManager.STATUS_FAILED
            } ?: DownloadManager.STATUS_FAILED
        }.getOrDefault(DownloadManager.STATUS_FAILED)
        if (status != DownloadManager.STATUS_FAILED && status != DownloadManager.STATUS_SUCCESSFUL) return true
        val name = updatePrefs.getString("name", "").orEmpty()
        if (status == DownloadManager.STATUS_FAILED || !Regex("tpa-[a-f0-9-]+[.]apk").matches(name)) {
            updatePrefs.edit().clear().apply()
            runCatching { apkDownloads.remove(id) }
            Toast.makeText(this, "Не удалось скачать APK. Попробуйте ещё раз.", Toast.LENGTH_LONG).show()
            return false
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            Toast.makeText(this, "Чтобы установить обновление, разрешите установку для TPA Premium", Toast.LENGTH_LONG).show()
            return false
        }
        updatePrefs.edit().clear().apply()
        runCatching {
            val root = requireNotNull(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS))
            val apk = File(root, "tpa-updates/$name")
            val incoming = requireNotNull(packageManager.getPackageArchiveInfo(apk.absolutePath, 0))
            val current = packageManager.getPackageInfo(packageName, 0)
            require(incoming.packageName == packageName &&
                androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(incoming) >
                androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(current))
            val apkUri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apk)
            startActivity(Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            })
        }.onFailure {
            runCatching { apkDownloads.remove(id) }
            Toast.makeText(this, "APK повреждён или не подходит для обновления TPA Premium", Toast.LENGTH_LONG).show()
        }
        return false
    }

    @Suppress("DEPRECATION")
    private fun startVoiceRecognition(requestId: String) {
        if (!VOICE_ID.matches(requestId) || isFinishing || isDestroyed) return
        if (pendingVoiceId != null) {
            sendVoiceResult(requestId, "busy")
            return
        }
        pendingVoiceId = requestId
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ru-RU")
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            putExtra(RecognizerIntent.EXTRA_PROMPT, "Продиктуйте данные детали")
        }
        try {
            startActivityForResult(intent, VOICE_REQUEST)
        } catch (_: ActivityNotFoundException) {
            pendingVoiceId = null
            sendVoiceResult(requestId, "unavailable")
        } catch (_: SecurityException) {
            pendingVoiceId = null
            sendVoiceResult(requestId, "unavailable")
        }
    }

    private fun sendVoiceResult(requestId: String, status: String, texts: List<String> = emptyList()) {
        if (!::webView.isInitialized || isDestroyed || isFinishing) return
        val result = JSONObject().put("id", requestId).put("status", status).put("alternatives", JSONArray(texts))
        val encoded = JSONObject.quote(result.toString())
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
        webView.evaluateJavascript("window.tpaVoiceResult && window.tpaVoiceResult($encoded)", null)
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == VOICE_REQUEST) {
            val requestId = pendingVoiceId ?: return
            pendingVoiceId = null
            val texts = if (resultCode == RESULT_OK) {
                runCatching {
                    data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS).orEmpty().take(5)
                        .mapNotNull { it?.trim() }.filter { it.isNotBlank() && it.length <= 1000 }
                }.getOrDefault(emptyList())
            } else emptyList()
            sendVoiceResult(requestId, when {
                resultCode == RESULT_CANCELED -> "cancelled"
                texts.isEmpty() -> "no_match"
                else -> "ok"
            }, texts)
            return
        }
        if (requestCode == INSTALL_PERMISSION_REQUEST && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val url = pendingApkUrl
            pendingApkUrl = null
            if (packageManager.canRequestPackageInstalls() && url != null) startApkDownload(url)
            else Toast.makeText(this, "Разреши установку приложений для TPA Premium", Toast.LENGTH_LONG).show()
        }
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("TpaAndroid")
            webView.destroy()
        }
        mainHandler.removeCallbacks(watchDownload)
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    private inner class AndroidBridge {
        @JavascriptInterface
        fun getLegacyState(): String {
            val prefs = getSharedPreferences("tpa_premium_android", MODE_PRIVATE)
            return JSONObject()
                .put("data", prefs.getString("calculator_data", "[]"))
                .put("collapsed", prefs.getString("collapsed_data", "{}"))
                .put("history", prefs.getString("history", "[]"))
                .put("templates", prefs.getString("part_templates", "[]"))
                .put("materialPrices", prefs.getString("material_prices", "{}"))
                .put("darkTheme", prefs.getBoolean("dark_theme", false))
                .put("wallpaper", prefs.getInt("wallpaper", 1))
                .put("compactMode", prefs.getBoolean("compact_mode", false))
                .toString()
        }

        @JavascriptInterface
        fun startVoice(requestId: String) {
            runOnUiThread { startVoiceRecognition(requestId) }
        }

        @JavascriptInterface
        fun downloadApk(url: String) {
            runOnUiThread { startApkDownload(url) }
        }
    }

    companion object {
        private const val INSTALL_PERMISSION_REQUEST = 4120
        private const val VOICE_REQUEST = 4121
        private val VOICE_ID = Regex("^voice-[0-9]+-[0-9]+$")
    }
}
