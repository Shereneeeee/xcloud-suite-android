package com.xcloudsuite.app.webview

import android.annotation.SuppressLint
import android.graphics.Color
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import com.xcloudsuite.app.bridge.DnrRuleInterceptor

object GamingWebViewFactory {

    interface FullscreenCallback {
        fun onShowCustomView(view: View?, callback: WebChromeClient.CustomViewCallback?)
        fun onHideCustomView()
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun configureUiWebView(webView: WebView) {
        webView.setBackgroundColor(Color.parseColor("#060A0E"))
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
        webView.webChromeClient = WebChromeClient()
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun configureGameWebView(
        webView: WebView,
        dnrInterceptor: DnrRuleInterceptor,
        fullscreenCallback: FullscreenCallback
    ) {
        webView.setBackgroundColor(Color.parseColor("#060A0E"))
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
