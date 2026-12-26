package com.xcloudsuite.app.webview

import android.annotation.SuppressLint
import android.graphics.Color
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import com.xcloudsuite.app.bridge.DnrRuleInterceptor

object GamingWebViewFactory {

    private const val CONSOLE_TAG = "xCS-WebView"

    interface FullscreenCallback {
        fun onShowCustomView(view: View?, callback: WebChromeClient.CustomViewCallback?)
        fun onHideCustomView()
    }

    private fun logConsole(prefix: String, cm: ConsoleMessage?): Boolean {
        if (cm == null) return false
        val msg = "[$prefix] ${cm.message()} (${cm.sourceId()}:${cm.lineNumber()})"
        when (cm.messageLevel()) {
            ConsoleMessage.MessageLevel.ERROR -> Log.e(CONSOLE_TAG, msg)
            ConsoleMessage.MessageLevel.WARNING -> Log.w(CONSOLE_TAG, msg)
            ConsoleMessage.MessageLevel.DEBUG -> Log.d(CONSOLE_TAG, msg)
            else -> Log.i(CONSOLE_TAG, msg)
        }
        return true
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun configureUiWebView(webView: WebView) {
        webView.setBackgroundColor(Color.parseColor("#070B10"))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            loadWithOverviewMode = true
            useWideViewPort = true
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                return logConsole("UI", consoleMessage)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun configureGameWebView(
        webView: WebView,
        dnrInterceptor: DnrRuleInterceptor,
        fullscreenCallback: FullscreenCallback
    ) {
        webView.setBackgroundColor(Color.parseColor("#070B10"))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT
            loadWithOverviewMode = true
            useWideViewPort = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
        }
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(webView, true)
        dnrInterceptor.applyUserAgentToWebView(webView, forceDesktopForOAuth = true)

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                return logConsole("OAuth", consoleMessage)
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                val allowed = request?.resources?.filter {
                    it == PermissionRequest.RESOURCE_AUDIO_CAPTURE ||
                        it == PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID
                }?.toTypedArray()
                if (!allowed.isNullOrEmpty()) request.grant(allowed) else request?.deny()
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                fullscreenCallback.onShowCustomView(view, callback)
            }

            override fun onHideCustomView() {
                fullscreenCallback.onHideCustomView()
            }
        }
    }
}
