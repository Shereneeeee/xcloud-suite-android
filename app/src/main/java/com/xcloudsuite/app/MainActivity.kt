package com.xcloudsuite.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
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
 * MainActivity v2.1 (Direct xCloud Architecture):
 * - uiWebView menampilkan Auth Gateway (3 login), Jelajahi, Pustaka, Pengaturan (Native Codec, Xbox Controller, Credits @Shereneeeee, Akun).
 * - Hardening error WebView (onReceivedError / onReceivedHttpError / ConsoleMessage log).
 * - Setiap klik "Mainkan" meluncurkan DirectStreamActivity (REST API + Native WebRTC + Bypass X-Forwarded-For terpadu).
 */
class MainActivity : AppCompatActivity(), AndroidExtensionBridge.HostCallback {

    companion object {
        private const val TAG = "xCS-Main"
        private const val UI_URL = "https://appassets.androidplatform.net/assets/ui/index.html"
        const val EXTRA_OPEN_SETTINGS_TAB = "extra_open_settings_tab"
        const val EXTRA_OPEN_XNC_SUBTAB = "extra_open_xnc_subtab"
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
    private var uiLoaded = false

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
        handleIncomingSettingsIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingSettingsIntent(intent)
    }

    private fun handleIncomingSettingsIntent(intent: Intent?) {
        val tab = intent?.getStringExtra(EXTRA_OPEN_SETTINGS_TAB) ?: return
        val xtab = intent.getStringExtra(EXTRA_OPEN_XNC_SUBTAB).orEmpty()
        intent.removeExtra(EXTRA_OPEN_SETTINGS_TAB)
        intent.removeExtra(EXTRA_OPEN_XNC_SUBTAB)
        val payload = JSONObject().apply {
            put("tab", tab)
            if (xtab.isNotEmpty()) put("xtab", xtab)
        }
        val delayMs = if (uiLoaded) 50L else 700L
        uiWebView.postDelayed({ emitUiEvent("onOpenSettingsTab", payload) }, delayMs)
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
                    val clientId = eventJson.optString("clientId", DeviceCodeAuthClient.CLIENT_ID)
                    val authSource = eventJson.optString("authSource", "device_code")

                    if (access.isNotEmpty()) {
                        xcloudAuthClient.saveMicrosoftTokens(
                            accessToken = access,
                            refreshToken = refresh,
                            expiresAtMs = exp,
                            gamertag = gt,
                            xuid = xuid,
                            clientId = clientId,
                            authSource = authSource
                        )
                    }

                    // Simpan sesi Microsoft terlebih dahulu, lalu coba tukar gsToken dengan region bypass
                    uiBridge.saveSession(
                        method = "device_code",
                        label = "Code Link Microsoft (Device Code)",
                        verified = true,
                        gamertag = gt,
                        tokenExpiresAt = exp
                    )

                    lifecycleScope.launch(Dispatchers.IO) {
                        val gsRes = xcloudAuthClient.ensureGsSession(isF2P = false)
                        val enriched = JSONObject(eventJson.toString()).apply {
                            put("accessToken", "") // jangan kirim token mentah kembali ke DOM
                            put("refreshToken", "")
                            put("gssvOk", gsRes.ok)
                            put("gssvOffering", gsRes.offeringId)
                            put("gssvHttp", gsRes.httpCode)
                            put("gssvBypassIp", gsRes.bypassIp.ifEmpty { "OFF" })
                            if (!gsRes.ok) {
                                put("gssvWarning", gsRes.errorMessage)
                            }
                        }
                        withContext(Dispatchers.Main) {
                            emitUiEvent("onDeviceCodeEvent", enriched)
                        }
                    }
                    return@runOnUiThread
                }
                // Sanitasi: pastikan token tidak pernah dikirim ke JS UI
                val safeEvent = JSONObject(eventJson.toString()).apply {
                    remove("accessToken")
                    remove("refreshToken")
                }
                emitUiEvent("onDeviceCodeEvent", safeEvent)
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

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                uiLoaded = true
                Log.i(TAG, "UI WebView loaded: $url")
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                val url = request?.url?.toString().orEmpty()
                val desc = error?.description?.toString().orEmpty()
                val code = error?.errorCode ?: 0
                Log.e(TAG, "UI WebView error ($code) main=${request?.isForMainFrame} url=$url desc=$desc")
                if (request?.isForMainFrame == true) {
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, "Gagal memuat UI ($code): $desc", Toast.LENGTH_LONG).show()
                    }
                }
            }

            override fun onReceivedHttpError(
                view: WebView?,
                request: WebResourceRequest?,
                errorResponse: WebResourceResponse?
            ) {
                val url = request?.url?.toString().orEmpty()
                val code = errorResponse?.statusCode ?: 0
                // Abaikan error gambar eksternal opsional di console log sebagai warning saja
                if (url.contains("appassets.androidplatform.net")) {
                    Log.e(TAG, "UI local asset HTTP $code: $url")
                } else {
                    Log.w(TAG, "UI external HTTP $code: $url")
                }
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
                    Log.e(TAG, "OAuth WebView error: ${error?.description}")
                    oauthStatusText.text = "Koneksi OAuth bermasalah: ${error?.description}"
                }
            }
        }
    }

    private fun captureOAuthAccessTokenFromUrl(url: String) {
        if (!oauthActive) return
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
                xcloudAuthClient.saveMicrosoftTokens(
                    accessToken = access,
                    refreshToken = "",
                    expiresAtMs = exp,
                    clientId = XCloudAuthClient.LIVE_OAUTH_CLIENT_ID,
                    authSource = "microsoft_webview"
                )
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
            uiWebView.setBackgroundColor(Color.parseColor("#070B10"))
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

    override fun onTestGssvBypass(callbackId: String) {
        lifecycleScope.launch {
            val report = xcloudAuthClient.testGssvBypass().apply {
                put("callbackId", callbackId)
            }
            withContext(Dispatchers.Main) {
                emitUiEvent("onGssvBypassTestResult", report)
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
            val oauthUrl = "https://login.live.com/oauth20_authorize.srf" +
                "?client_id=${XCloudAuthClient.LIVE_OAUTH_CLIENT_ID}" +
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
            var gssvOk = false
            var gssvNote = ""

            if (result.ok) {
                // Coba tukar token xCloud bila cookie mengandung token langsung
                val gsRes = withContext(Dispatchers.IO) {
                    xcloudAuthClient.ensureGsSession(isF2P = false)
                }
                gssvOk = gsRes.ok
                if (!gsRes.ok) {
                    gssvNote = gsRes.errorMessage
                }

                // Hanya tandai verified=true jika benar-benar terverifikasi atau GSSV OK
                val trulyVerified = result.verifiedAccess || gssvOk || result.hasDirectTokenCookie
                uiBridge.saveSession(
                    method = "cookie_js",
                    label = "Cookie JS Xbox (${result.injectedCount} cookie)",
                    verified = trulyVerified
                )
            }

            withContext(Dispatchers.Main) {
                emitUiEvent("onCookieInjectResult", JSONObject().apply {
                    put("callbackId", callbackId)
                    put("ok", result.ok)
                    put("stage", result.stage)
                    put("parsedCount", result.parsedCount)
                    put("injectedCount", result.injectedCount)
                    put("expiredSkipped", result.expiredSkipped)
                    put("formatDetected", result.formatDetected)
                    put("domainsApplied", org.json.JSONArray(result.domainsApplied))
                    put("matchedAuthNames", org.json.JSONArray(result.matchedAuthNames))
                    put("verifiedAccess", result.verifiedAccess)
                    put("httpStatus", result.httpStatus)
                    put("hasDirectTokenCookie", result.hasDirectTokenCookie)
                    put("gssvOk", gssvOk)
                    put("gssvNote", gssvNote)
                    put("message", result.message)
                    put("diagnosticLog", result.diagnosticLog)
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

    override fun onSetKeepScreenOn(keepOn: Boolean) {
        runOnUiThread {
            if (keepOn) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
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
