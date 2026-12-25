package com.xcloudsuite.app.bridge

import android.content.Context
import android.util.Log
import android.webkit.WebView
import org.json.JSONObject

class DnrRuleInterceptor(private val context: Context) {

    data class UaProfile(val label: String, val userAgent: String)

    data class RuleState(
        val ok: Boolean = true,
        val activeRules: Int = 0,
        val registeredCount: Int = 0,
        val uaLabel: String = "Desktop Edge",
        val regionBypass: Boolean = false,
        val spoofIp: String = ""
    )

    companion object {
        private const val TAG = "DnrRuleInterceptor"
        private const val UA_EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"
        private const val UA_CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        private const val UA_TIZEN = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 108.0.5359.1/8.0 TV Safari/537.36"
        private const val UA_XBOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox One) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edge/44.1836"

        private val REGION_IPS = mapOf(
            "sg" to "13.76.0.10",
            "jp" to "13.78.0.10",
            "kr" to "20.200.0.10",
            "us" to "104.215.0.10",
            "uk" to "51.140.0.10",
            "au" to "13.75.0.10",
            "br" to "20.226.0.10"
        )
    }

    @Volatile
    private var state = RuleState()
    @Volatile
    private var activeUa = UaProfile("Samsung Tizen 8.0", UA_TIZEN)

    fun syncFromConfig(configJson: String?) {
        val cfg = try {
            if (configJson.isNullOrBlank() || configJson == "null") JSONObject() else JSONObject(configJson)
        } catch (_: Exception) {
            JSONObject()
        }

        val enabled = cfg.optBoolean("enabled", true)
        val uaKey = cfg.optString("uaSpoof", "tizen").lowercase()
        val expSpoof = cfg.optString("experimentalSpoof", "off").lowercase()
        val regionBypass = cfg.optBoolean("regionBypass", false)
        val regionPreset = cfg.optString("regionPreset", "sg").lowercase()
        val customIp = cfg.optString("customRegionIp", "").trim()

        activeUa = when {
            expSpoof == "xbox_one" -> UaProfile("Xbox One Console", UA_XBOX)
            uaKey == "edge" -> UaProfile("Windows Edge 131", UA_EDGE)
            uaKey == "chrome" -> UaProfile("Windows Chrome 131", UA_CHROME)
            else -> UaProfile("Samsung Tizen 8.0", UA_TIZEN)
        }

        val spoofIp = if (regionBypass) customIp.ifEmpty { REGION_IPS[regionPreset] ?: "13.76.0.10" } else ""
        val activeCount = if (!enabled) 0 else (1 + if (regionBypass) 1 else 0)
        state = RuleState(
            ok = true,
            activeRules = activeCount,
            registeredCount = activeCount,
            uaLabel = activeUa.label,
            regionBypass = regionBypass,
            spoofIp = spoofIp
        )
    }

    fun getStatusJson(): JSONObject {
        return JSONObject().apply {
            put("ok", state.ok)
            put("activeRules", state.activeRules)
            put("registeredCount", state.registeredCount)
            put("uaLabel", state.uaLabel)
            put("regionBypass", state.regionBypass)
            put("spoofIp", state.spoofIp)
            put("mode", "Direct xCloud Native Engine")
        }
    }

    fun applyUserAgentToWebView(webView: WebView, forceDesktopForOAuth: Boolean = false) {
        try {
            webView.settings.userAgentString = if (forceDesktopForOAuth) UA_EDGE else activeUa.userAgent
        } catch (e: Exception) {
            Log.w(TAG, "Failed to update WebView User-Agent: ${e.message}")
        }
    }
}
