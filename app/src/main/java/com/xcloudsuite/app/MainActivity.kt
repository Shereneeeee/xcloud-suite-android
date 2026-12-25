package com.xcloudsuite.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.xcloudsuite.app.bridge.AndroidExtensionBridge
import com.xcloudsuite.app.bridge.CookieAuthManager
import com.xcloudsuite.app.bridge.DeviceCodeAuthClient
import com.xcloudsuite.app.bridge.DnrRuleInterceptor
import com.xcloudsuite.app.streaming.DirectStreamActivity
import com.xcloudsuite.app.streaming.XCloudAuthClient
import com.xcloudsuite.app.streaming.XCloudCatalogClient
import com.xcloudsuite.app.webview.GamingWebViewFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * MainActivity v2.0 (Direct xCloud Architecture):
 * - uiWebView menampilkan Auth Gateway (3 login), Jelajahi, Pustaka (artwork resmi Microsoft Store),
 *   Pengaturan (Native Codec, Xbox Controller, Credits @Shereneeeee locked, Akun).
 * - TIDAK ADA lagi tombol bulat/dot mengambang atau pemuatan game lewat WebView xbox.com/play.
 * - Setiap klik "Mainkan" langsung meluncurkan DirectStreamActivity (REST API + Native WebRTC).
 * - oauthWebView hanya dipakai sementara untuk Login Microsoft Interactive OAuth.
 */
class MainActivity : AppCompatActivity(), AndroidExtensionBridge.HostCallback {

    companion object {
        private const val UI_URL = "https://appassets.androidplatform.net/assets/ui/index.html"
    }

    private lateinit var uiWebView: WebView
    private lateinit var oauthWebView: WebView
    private lateinit var oauthHeaderBar: LinearLayout
    private lateinit var oauthCancelBtn: TextView
    private lateinit var oauthStatusText: TextView

    private lateinit var dnrInterceptor: DnrRuleInterceptor
    private lateinit var cookieAuthManager: CookieAuthManager
    private lateinit var deviceCodeClient: DeviceCodeAuthClient
    private lateinit var xcloudAuthClient: XCloudAuthClient
    private lateinit var catalogClient: XCloudCatalogClient
    private lateinit var uiBridge: AndroidExtensionBridge
    private lateinit var assetLoader: WebViewAssetLoader

    private var oauthActive = false

    private val audioPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        setContentView(R.layout.activity_main)
        applyImmersiveFullscreen()

        bindViews()
        initServices()
        configureWebViews()
        setupBackHandler()

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            audioPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }

        uiWebView.loadUrl(UI_URL)
    }

    private fun applyImmersiveFullscreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.insetsController?.let { c ->
                c.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                c.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_FULLSCREEN
                )
        }
    }

    private fun bindViews() {
        uiWebView = findViewById(R.id.uiWebView)
        oauthWebView = findViewById(R.id.oauthWebView)
        oauthHeaderBar = findViewById(R.id.oauthHeaderBar)
        oauthCancelBtn = findViewById(R.id.oauthCancelBtn)
        oauthStatusText = findViewById(R.id.oauthStatusText)

        oauthCancelBtn.setOnClickListener {
            closeOAuthToDashboard()
            emitUiEvent("onOAuthCancelled", JSONObject().put("message", "Login Microsoft dibatalkan."))
        }
    }

    private fun initServices() {
        dnrInterceptor = DnrRuleInterceptor(this)
        cookieAuthManager = CookieAuthManager()
        xcloudAuthClient = XCloudAuthClient(this)
        catalogClient = XCloudCatalogClient(this)
        uiBridge = AndroidExtensionBridge(this, "ui", dnrInterceptor, this)

        dnrInterceptor.syncFromConfig(uiBridge.getRawXncConfigJson())

        deviceCodeClient = DeviceCodeAuthClient(lifecycleScope) { eventJson ->
            runOnUiThread {
                val eventName = eventJson.optString("event")
                if (eventName == "success") {
                    val access = eventJson.optString("accessToken")
                    val refresh = eventJson.optString("refreshToken")
                    val exp = eventJson.optLong("expiresAt", 0L)
                    val gt = eventJson.optString("gamertag")
                    val xuid = eventJson.optString("xuid")

                    // Simpan token Microsoft ke XCloudAuthClient untuk Direct Streaming
                    if (access.isNotEmpty()) {
                        xcloudAuthClient.saveMicrosoftTokens(access, refresh, exp, gt, xuid)
                        // Lakukan pertukaran XBL -> XSTS GSSV -> gsToken secara background
                        lifecycleScope.launch(Dispatchers.IO) {
                            xcloudAuthClient.ensureGsSession(isF2P = false)
                        }
                    }

                    uiBridge.saveSession(
                        method = "device_code",
                        label = "Code Link Microsoft (Device Code)",
                        verified = true,
                        gamertag = gt,
                        tokenExpiresAt = exp
                    )
                }
                emitUiEvent("onDeviceCodeEvent", eventJson)
            }
        }

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    private fun configureWebViews() {
        // 1. UI WebView
        GamingWebViewFactory.configureUiWebView(uiWebView)
        uiWebView.addJavascriptInterface(uiBridge, "AndroidBridge")
        uiWebView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val url = request?.url ?: return null
                if (url.host == "appassets.androidplatform.net") {
                    return assetLoader.shouldInterceptRequest(url)
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                if (uri.host == "appassets.androidplatform.net") return false
                if (uri.scheme == "https" || uri.scheme == "http" || uri.scheme == "mailto") {
                    uiBridge.openExternalUrl(uri.toString())
                    return true
                }
                return false
            }
        }

        // 2. OAuth-only WebView (NO Xbox game page rendering!)
        GamingWebViewFactory.configureGameWebView(
            oauthWebView,
            dnrInterceptor,
            object : GamingWebViewFactory.FullscreenCallback {
                override fun onShowCustomView(view: View?, callback: android.webkit.WebChromeClient.CustomViewCallback?) {}
                override fun onHideCustomView() {}
            }
        )
        oauthWebView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                val host = url?.let { try { Uri.parse(it).host } catch (_: Exception) { null } } ?: "microsoft.com"
                oauthStatusText.text = "OAuth: $host"
                if (url != null) captureOAuthAccessTokenFromUrl(url)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (url != null) {
                    captureOAuthAccessTokenFromUrl(url)
                    checkOAuthCompletion(url)
                }
            }

            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                if (url != null) {
                    captureOAuthAccessTokenFromUrl(url)
                    checkOAuthCompletion(url)
                }
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                if (request?.isForMainFrame == true) {
                    oauthStatusText.text = "Koneksi OAuth bermasalah: ${error?.description}"
                }
            }
        }
    }

    private fun captureOAuthAccessTokenFromUrl(url: String) {
        if (!oauthActive) return
        // Tangkap access_token dari fragment URL OAuth implicit / desktop redirect jika tersedia
        val frag = url.substringAfter("#", "")
        if (frag.contains("access_token=")) {
            val params = frag.split("&").mapNotNull {
                val kv = it.split("=", limit = 2)
                if (kv.size == 2) kv[0] to Uri.decode(kv[1]) else null
            }.toMap()
            val access = params["access_token"].orEmpty()
            val expiresIn = params["expires_in"]?.toLongOrNull() ?: 3600L
            if (access.isNotEmpty()) {
                val exp = System.currentTimeMillis() + expiresIn * 1000L
                xcloudAuthClient.saveMicrosoftTokens(access, "", exp)
                lifecycleScope.launch(Dispatchers.IO) { xcloudAuthClient.ensureGsSession(isF2P = false) }
                CookieManager.getInstance().flush()
                uiBridge.saveSession(
                    method = "microsoft_webview",
                    label = "Akun Microsoft (Direct OAuth)",
                    verified = true,
                    tokenExpiresAt = exp
                )
                closeOAuthToDashboard()
                emitUiEvent("onLoginSuccess", JSONObject().apply {
                    put("method", "microsoft_webview")
                    put("message", "Login Microsoft berhasil! Siap Direct WebRTC Streaming.")
                })
            }
        }
    }

    private fun checkOAuthCompletion(url: String) {
        if (!oauthActive) return
        val lower = url.lowercase()
        val isPlayDestination = (lower.contains("xbox.com/") && lower.contains("/play")) ||
            lower.startsWith("https://play.xbox.com")
        val isAuthPage = lower.contains("login.live.com") ||
            lower.contains("login.microsoftonline.com") ||
            lower.contains("account.live.com") ||
            lower.contains("/oauth20_")

        if (isPlayDestination && !isAuthPage && cookieAuthManager.hasAuthenticatedCookies()) {
            CookieManager.getInstance().flush()
            uiBridge.saveSession(
                method = "microsoft_webview",
                label = "Akun Microsoft (WebView OAuth)",
                verified = true
            )
            closeOAuthToDashboard()
            emitUiEvent("onLoginSuccess", JSONObject().apply {
                put("method", "microsoft_webview")
                put("message", "Login Microsoft berhasil! Selamat bermain.")
            })
        }
    }

    private fun closeOAuthToDashboard() {
        oauthActive = false
        runOnUiThread {
            oauthWebView.stopLoading()
            oauthWebView.loadUrl("about:blank")
            oauthWebView.visibility = View.GONE
            oauthHeaderBar.visibility = View.GONE
            uiWebView.setBackgroundColor(Color.parseColor("#060A0E"))
            uiWebView.visibility = View.VISIBLE
            uiWebView.requestFocus()
            applyImmersiveFullscreen()
        }
    }

    private fun emitUiEvent(handlerName: String, payload: JSONObject) {
        val quoted = JSONObject.quote(payload.toString())
        val js = "if (window.XCSApp && typeof window.XCSApp.$handlerName === 'function') { window.XCSApp.$handlerName(JSON.parse($quoted)); }"
        uiWebView.post { uiWebView.evaluateJavascript(js, null) }
    }

    // ==================== AndroidExtensionBridge.HostCallback ====================

    override fun onStorageChanged(changesJson: String) {
        val quoted = JSONObject.quote(changesJson)
        val js = "if (typeof window.__xcsOnStorageChanged === 'function') { window.__xcsOnStorageChanged($quoted); }"
        runOnUiThread { uiWebView.evaluateJavascript(js, null) }
    }

    override fun onDnrConfigUpdated(configJson: String) {
        dnrInterceptor.syncFromConfig(configJson)
        runOnUiThread { emitUiEvent("onDnrStatusUpdated", dnrInterceptor.getStatusJson()) }
    }

    override fun onRouteMessage(fromTag: String, targetTag: String, messageJson: String, requestId: String) {
        val isReply = messageJson.contains("\"__xcs_reply__\"")
        val quotedMsg = JSONObject.quote(messageJson)
        val js = if (isReply) {
            "if (typeof window.__xcsReceiveReply === 'function') { window.__xcsReceiveReply($quotedMsg); }"
        } else {
            "if (typeof window.__xcsReceiveMessage === 'function') { window.__xcsReceiveMessage(${JSONObject.quote(fromTag)}, $quotedMsg, ${JSONObject.quote(requestId)}); }"
        }
        runOnUiThread { uiWebView.evaluateJavascript(js, null) }
    }

    override fun onLaunchDirectGame(titleId: String, title: String, heroUrl: String, isF2P: Boolean) {
        runOnUiThread {
            val intent = Intent(this, DirectStreamActivity::class.java).apply {
                putExtra(DirectStreamActivity.EXTRA_TITLE_ID, titleId)
                putExtra(DirectStreamActivity.EXTRA_GAME_TITLE, title)
                putExtra(DirectStreamActivity.EXTRA_HERO_URL, heroUrl)
                putExtra(DirectStreamActivity.EXTRA_IS_F2P, isF2P)
            }
            startActivity(intent)
        }
    }

    override fun onRequestLiveCatalog(callbackId: String) {
        lifecycleScope.launch {
            val gsOpt = xcloudAuthClient.ensureGsSession(isF2P = false)
            val catalogJsonStr = catalogClient.fetchLiveCatalogJson(
                baseUrl = gsOpt.data?.baseUrl.orEmpty(),
                gsToken = gsOpt.data?.gsToken.orEmpty()
            )
            withContext(Dispatchers.Main) {
                val quoted = JSONObject.quote(catalogJsonStr)
                val js = "if (window.XCSApp && typeof window.XCSApp.onLiveCatalogLoaded === 'function') { window.XCSApp.onLiveCatalogLoaded(JSON.parse($quoted)); }"
                uiWebView.evaluateJavascript(js, null)
            }
        }
    }

    override fun onStartMicrosoftWebViewLogin() {
        runOnUiThread {
            oauthActive = true
            oauthStatusText.text = "Membuka login resmi Microsoft..."
            dnrInterceptor.applyUserAgentToWebView(oauthWebView, forceDesktopForOAuth = true)
            uiWebView.visibility = View.GONE
            oauthWebView.visibility = View.VISIBLE
            oauthHeaderBar.visibility = View.VISIBLE
            // OAuth redirect yang mengembalikan access_token untuk Direct Streaming!
            val oauthUrl = "https://login.live.com/oauth20_authorize.srf" +
                "?client_id=00000000402b5328" +
                "&response_type=token" +
                "&scope=XboxLive.signin%20offline_access" +
                "&redirect_uri=https%3A%2F%2Flogin.live.com%2Foauth20_desktop.srf"
            oauthWebView.loadUrl(oauthUrl)
        }
    }

    override fun onStartDeviceCodeLogin() = deviceCodeClient.startDeviceCodeFlow()

    override fun onCancelDeviceCodeLogin() = deviceCodeClient.cancel()

    override fun onInjectCookieJs(rawInput: String, callbackId: String) {
        lifecycleScope.launch {
            val result = cookieAuthManager.injectAndVerify(rawInput)
            if (result.ok) {
                uiBridge.saveSession(
                    method = "cookie_js",
                    label = "Cookie JS Xbox (${result.injectedCount} cookie)",
                    verified = true
                )
                // Coba tukar token xCloud secara otomatis di background
                launch(Dispatchers.IO) { xcloudAuthClient.ensureGsSession(isF2P = false) }
            }
            withContext(Dispatchers.Main) {
                emitUiEvent("onCookieInjectResult", JSONObject().apply {
                    put("callbackId", callbackId)
                    put("ok", result.ok)
                    put("injectedCount", result.injectedCount)
                    put("formatDetected", result.formatDetected)
                    put("verifiedAccess", result.verifiedAccess)
                    put("message", result.message)
                })
            }
        }
    }

    override fun onLogoutSession() {
        runOnUiThread {
            deviceCodeClient.cancel()
            cookieAuthManager.clearAllCookies()
            xcloudAuthClient.clearAllTokens()
            uiBridge.clearSession()
            closeOAuthToDashboard()
            emitUiEvent("onLoggedOut", JSONObject().put("message", "Sesi dihapus. Pengaturan codec & controller tetap aman."))
        }
    }

    override fun onShowToast(message: String) {
        runOnUiThread { Toast.makeText(this, message, Toast.LENGTH_SHORT).show() }
    }

    private fun setupBackHandler() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (oauthActive) {
                    if (oauthWebView.canGoBack()) oauthWebView.goBack()
                    else {
                        closeOAuthToDashboard()
                        emitUiEvent("onOAuthCancelled", JSONObject().put("message", "Login Microsoft dibatalkan."))
                    }
                } else if (uiWebView.canGoBack()) {
                    uiWebView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersiveFullscreen()
    }

    override fun onResume() {
        super.onResume()
        uiWebView.onResume()
        applyImmersiveFullscreen()
    }

    override fun onPause() {
        CookieManager.getInstance().flush()
        uiWebView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        deviceCodeClient.cancel()
        uiWebView.destroy()
        oauthWebView.destroy()
        super.onDestroy()
    }
}
