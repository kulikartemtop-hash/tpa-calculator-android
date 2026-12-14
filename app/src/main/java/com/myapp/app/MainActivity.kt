package com.myapp.app

import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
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
import java.io.FileOutputStream
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private var pendingApkUrl: String? = null
    private var downloadId: Long = -1L

    private val downloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != DownloadManager.ACTION_DOWNLOAD_COMPLETE) return
            if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L) != downloadId) return
            installDownloadedApk()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = android.graphics.Color.rgb(58, 6, 20)
        window.navigationBarColor = android.graphics.Color.rgb(6, 2, 4)

        registerReceiverCompat()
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

    private fun registerReceiverCompat() {
        val filter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(downloadReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(downloadReceiver, filter)
        }
    }

    private fun openExternal(uri: Uri) {
        if (uri.scheme != "https") return
        val allowedHosts = setOf("github.com", "api.github.com", "objects.githubusercontent.com", "t.me", "telegram.me", "wa.me", "whatsapp.com")
        if (uri.host !in allowedHosts) return
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
    }

    private fun startApkDownload(url: String) {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return
        if (uri.scheme != "https" || uri.host !in setOf("github.com", "objects.githubusercontent.com")) {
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
        runCatching {
            val request = DownloadManager.Request(uri)
                .setTitle("TPA Premium")
                .setDescription("Загрузка обновления")
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, "tpa-premium-update.apk")
            downloadId = (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            runOnUiThread { Toast.makeText(this, "Загружаю обновление…", Toast.LENGTH_SHORT).show() }
        }.onFailure {
            runOnUiThread { Toast.makeText(this, "Не удалось начать загрузку APK", Toast.LENGTH_LONG).show() }
        }
    }

    private fun installDownloadedApk() {
        val manager = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
        val query = DownloadManager.Query().setFilterById(downloadId)
        manager.query(query).use { cursor ->
            if (!cursor.moveToFirst() || cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) != DownloadManager.STATUS_SUCCESSFUL) {
                Toast.makeText(this, "Не удалось скачать APK", Toast.LENGTH_LONG).show()
                return
            }
        }
        val source = manager.getUriForDownloadedFile(downloadId) ?: run {
            Toast.makeText(this, "Файл обновления не найден", Toast.LENGTH_LONG).show()
            return
        }
        runCatching {
            val apk = File(cacheDir, "tpa-premium-update.apk")
            contentResolver.openInputStream(source).use { input ->
                requireNotNull(input)
                FileOutputStream(apk).use { output -> input.copyTo(output) }
            }
            val apkUri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apk)
            startActivity(Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            })
        }.onFailure {
            Toast.makeText(this, "Не удалось открыть установщик APK", Toast.LENGTH_LONG).show()
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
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
        runCatching { unregisterReceiver(downloadReceiver) }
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
        fun downloadApk(url: String) {
            runOnUiThread { startApkDownload(url) }
        }
    }

    companion object {
        private const val INSTALL_PERMISSION_REQUEST = 4120
    }
}
