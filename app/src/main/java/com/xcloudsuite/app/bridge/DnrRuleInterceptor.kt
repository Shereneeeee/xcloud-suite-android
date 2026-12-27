package com.xcloudsuite.app.bridge

import android.content.Context
import android.util.Log
import android.webkit.WebView
import org.json.JSONObject

/**
 * Single source of truth untuk:
 * - Resolusi profil User-Agent & Client Hints (sesuai xcloud/background.js)
 * - Resolusi IP Bypass Region (X-Forwarded-For) + validasi IPv4
 * - Metadata header outbound untuk GSSV / xCloud REST API
 */
class DnrRuleInterceptor(private val context: Context) {

    data class UaProfile(
        val key: String,
        val label: String,
        val userAgent: String,
        val secChUa: String? = null,
        val secChUaMobile: String = "?0",
        val secChUaPlatform: String = "\"Linux\"",
        val osName: String = "windows"
    )

    data class BypassConfig(
        val enabled: Boolean,
        val regionBypass: Boolean,
        val regionPreset: String,
        val customRegionIp: String,
        val effectiveIp: String,
        val uaProfile: UaProfile,
        val uaActive: Boolean,
        val activeRules: Int
    )

    data class RuleState(
        val ok: Boolean = true,
        val activeRules: Int = 0,
        val registeredCount: Int = 0,
        val uaActive: Boolean = true,
        val uaLabel: String = "Samsung Tizen 8.0",
        val uaKey: String = "tizen",
        val regionBypass: Boolean = false,
        val regionPreset: String = "sg",
        val customRegionIp: String = "",
        val spoofIp: String = ""
    )

    companion object {
        private const val TAG = "xCS-DNR"

        const val UA_EDGE =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"
        const val UA_CHROME =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        const val UA_TIZEN =
            "Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 108.0.5359.1/8.0 TV Safari/537.36"
        const val UA_TIZEN7 =
            "Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36"
        const val UA_SAMSUNG_HUB_2022 =
            "Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 120.0.6099.5/8.0 TV Safari/537.36"
        const val UA_XBOX_ONE =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox One) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edge/44.18363.8131"

        private val UA_PROFILES = mapOf(
            "tizen" to UaProfile(
                key = "tizen",
                label = "Samsung Tizen 8.0",
                userAgent = UA_TIZEN,
                secChUa = null,
                secChUaMobile = "?0",
                secChUaPlatform = "\"Linux\"",
                osName = "tizen"
            ),
            "tizen7" to UaProfile(
                key = "tizen7",
                label = "Samsung Tizen 7.0",
                userAgent = UA_TIZEN7,
                secChUa = null,
                secChUaMobile = "?0",
                secChUaPlatform = "\"Linux\"",
                osName = "tizen"
            ),
            "edge_desktop" to UaProfile(
                key = "edge_desktop",
                label = "Edge Desktop (Win10)",
                userAgent = UA_EDGE,
                secChUa = "\"Microsoft Edge\";v=\"131\", \"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
                secChUaMobile = "?0",
                secChUaPlatform = "\"Windows\"",
                osName = "windows"
            ),
            "samsung_hub_2022" to UaProfile(
                key = "samsung_hub_2022",
                label = "Samsung Gaming Hub (Tizen 8.0 / FW 2020)",
                userAgent = UA_SAMSUNG_HUB_2022,
                secChUa = "\"Chromium\";v=\"120\", \"Not-A.Brand\";v=\"99\"",
                secChUaMobile = "?0",
                secChUaPlatform = "\"Linux\"",
                osName = "tizen"
            ),
            "xbox_one" to UaProfile(
                key = "xbox_one",
                label = "Xbox One (Edge Console)",
                userAgent = UA_XBOX_ONE,
                secChUa = "\"Microsoft Edge\";v=\"131\", \"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
                secChUaMobile = "?0",
                secChUaPlatform = "\"Windows\"",
                osName = "windows"
            ),
            "off" to UaProfile(
                key = "off",
                label = "Off (Desktop Chrome)",
                userAgent = UA_CHROME,
                secChUa = null,
                secChUaMobile = "?0",
                secChUaPlatform = "\"Windows\"",
                osName = "windows"
            )
        )

        /**
         * Disinkronkan 1:1 dengan app/src/main/assets/xcloud/background.js REGION_IPS.
         */
        val REGION_IPS: Map<String, String> = linkedMapOf(
            "sg" to "13.76.0.10",
            "jp" to "138.199.21.239",
            "kr" to "121.125.60.151",
            "us" to "143.244.47.65",
            "uk" to "51.140.0.10",
            "au" to "13.70.0.10",
            "br" to "169.150.198.66",
            "pl" to "45.134.212.66"
        )

        /**
         * Urutan IP non-Azure yang dipakai untuk auto-fallback ketika GSSV mengembalikan HTTP 403.
         * Diambil dari daftar SignInCountry open-xCloud-Suite-.
         */
        val FALLBACK_SERVED_IPS: List<Pair<String, String>> = listOf(
            "us" to "143.244.47.65",
            "jp" to "138.199.21.239",
            "kr" to "121.125.60.151",
            "br" to "169.150.198.66",
            "pl" to "45.134.212.66"
        )

        private val REGION_ALIASES = mapOf(
            "sg" to "sg", "singapore" to "sg", "singapura" to "sg",
            "jp" to "jp", "japan" to "jp", "jepang" to "jp",
            "kr" to "kr", "korea" to "kr",
            "us" to "us", "usa" to "us",
            "uk" to "uk", "gb" to "uk",
            "au" to "au", "australia" to "au",
            "br" to "br", "brazil" to "br", "brasil" to "br",
            "pl" to "pl", "poland" to "pl", "polandia" to "pl"
        )

        fun isValidIPv4(ip: String?): Boolean {
            if (ip.isNullOrBlank()) return false
            val trimmed = ip.trim()
            val parts = trimmed.split(".")
            if (parts.size != 4) return false
            val nums = IntArray(4)
            for (i in 0 until 4) {
                val p = parts[i]
                if (p.isEmpty() || p.length > 3 || !p.all { it.isDigit() }) return false
                val n = p.toIntOrNull() ?: return false
                if (n < 0 || n > 255) return false
                nums[i] = n
            }
            if (trimmed == "0.0.0.0" || trimmed == "255.255.255.255") return false
            if (nums[0] == 0 || nums[0] == 127) return false
            return true
        }

        fun normalizeRegionPreset(raw: String?): String {
            val key = raw?.trim()?.lowercase().orEmpty()
            return REGION_ALIASES[key] ?: "sg"
        }

        /**
         * Satu-satunya resolver bypass IP & UA dari SharedPreferences `xcloud_suite_ext_storage`.
         */
        fun resolveBypassConfig(context: Context): BypassConfig {
            val cfg = AndroidExtensionBridge.readConfigObject(context, "xncConfig") ?: JSONObject()
            return resolveBypassConfigFromJson(cfg)
        }

        fun resolveBypassConfigFromJson(cfg: JSONObject): BypassConfig {
            val enabled = cfg.optBoolean("enabled", true)
            val expSpoof = cfg.optString("experimentalSpoof", "off").trim().lowercase()
            val rawUaKey = cfg.optString("uaSpoof", "tizen").trim().lowercase()
            val normalizedUaKey = when {
                expSpoof == "samsung_hub_2022" || expSpoof == "xbox_one" -> expSpoof
                rawUaKey == "edge" -> "edge_desktop"
                rawUaKey == "chrome" -> "off"
                UA_PROFILES.containsKey(rawUaKey) -> rawUaKey
                else -> "tizen"
            }
            val uaProfile = UA_PROFILES[normalizedUaKey] ?: UA_PROFILES.getValue("tizen")
            val uaActive = enabled && normalizedUaKey != "off"

            val regionBypass = cfg.optBoolean("regionBypass", false)
            val regionPreset = normalizeRegionPreset(cfg.optString("regionPreset", "sg"))
            // Baca kunci resmi `customRegionIp` terlebih dahulu, fallback legacy `customIp`
            val customRegionIp = cfg.optString("customRegionIp", "")
                .ifBlank { cfg.optString("customIp", "") }
                .trim()

            // Bypass region tetap berlaku jika toggle regionBypass ON (meski enabled codec toggle diubah, atau konsisten ikut bypass)
            val effectiveIp = if (enabled && regionBypass) {
                if (isValidIPv4(customRegionIp)) customRegionIp
                else REGION_IPS[regionPreset] ?: REGION_IPS.getValue("sg")
            } else {
                ""
            }

            var activeRules = 0
            if (enabled) {
                if (uaActive) activeRules += 2 // UA + Client Hints (mirror background.js RULE_IDS.UA & CLIENT_HINTS)
                if (effectiveIp.isNotEmpty()) activeRules += 1 // X-Forwarded-For (RULE_IDS.REGION)
            }

            return BypassConfig(
                enabled = enabled,
                regionBypass = regionBypass,
                regionPreset = regionPreset,
                customRegionIp = customRegionIp,
                effectiveIp = effectiveIp,
                uaProfile = uaProfile,
                uaActive = uaActive,
                activeRules = activeRules
            )
        }

        fun resolveBypassIp(context: Context): String = resolveBypassConfig(context).effectiveIp

        fun resolveAcceptLanguage(regionPreset: String): String {
            return when (normalizeRegionPreset(regionPreset)) {
                "kr" -> "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7"
                "jp" -> "ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7"
                "uk" -> "en-GB,en;q=0.9,en-US;q=0.8"
                "au" -> "en-AU,en;q=0.9,en-US;q=0.8"
                "br" -> "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7"
                "pl" -> "pl-PL,pl;q=0.9,en-US;q=0.8,en;q=0.7"
                "sg" -> "en-SG,en;q=0.9,en-US;q=0.8"
                else -> "en-US,en;q=0.9"
            }
        }
    }

    @Volatile
    private var state = RuleState()

    @Volatile
    private var activeUa = UA_PROFILES.getValue("tizen")

    fun syncFromConfig(configJson: String?) {
        val cfg = AndroidExtensionBridge.unwrapJsonObject(configJson)
            ?: AndroidExtensionBridge.readConfigObject(context, "xncConfig")
            ?: JSONObject()

        val resolved = resolveBypassConfigFromJson(cfg)
        activeUa = resolved.uaProfile
        state = RuleState(
            ok = true,
            activeRules = resolved.activeRules,
            registeredCount = resolved.activeRules,
            uaActive = resolved.uaActive,
            uaKey = resolved.uaProfile.key,
            uaLabel = resolved.uaProfile.label,
            regionBypass = resolved.regionBypass,
            regionPreset = resolved.regionPreset,
            customRegionIp = resolved.customRegionIp,
            spoofIp = resolved.effectiveIp
        )
        Log.i(
            TAG,
            "DNR synced: enabled=${resolved.enabled} rules=${resolved.activeRules} ua=${resolved.uaProfile.key} bypass=${resolved.regionBypass} preset=${resolved.regionPreset} ip=${resolved.effectiveIp.ifEmpty { "OFF" }}"
        )
    }

    fun getStatusJson(): JSONObject {
        val live = resolveBypassConfig(context)
        return JSONObject().apply {
            put("ok", true)
            put("enabled", live.enabled)
            put("activeRules", live.activeRules)
            put("registeredCount", live.activeRules)
            put("uaActive", live.uaActive)
            put("uaKey", live.uaProfile.key)
            put("uaLabel", live.uaProfile.label)
            put("regionBypass", live.regionBypass)
            put("regionActive", live.effectiveIp.isNotEmpty())
            put("regionPreset", live.regionPreset)
            put("customRegionIp", live.customRegionIp)
            put("regionIp", live.effectiveIp)
            put("spoofIp", live.effectiveIp)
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
