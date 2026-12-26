package com.xcloudsuite.app.bridge

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * Jembatan native Kotlin <-> JavaScript untuk:
 * - chrome.storage.local (persisten di SharedPreferences)
 * - Direct xCloud Streaming launch (DirectStreamActivity)
 * - Live catalog refresh (DisplayCatalog + /v2/titles)
 * - Diagnostik live Region Bypass & GSSV
 * - 3 metode login (Interactive WebView OAuth, Device Code Flow, Cookie JS Xbox)
 */
class AndroidExtensionBridge(
    private val context: Context,
    private val sourceTag: String,
    private val dnrInterceptor: DnrRuleInterceptor,
    private val hostCallback: HostCallback
) {

    interface HostCallback {
        fun onStorageChanged(changesJson: String)
        fun onDnrConfigUpdated(configJson: String)
        fun onRouteMessage(fromTag: String, targetTag: String, messageJson: String, requestId: String)
        fun onLaunchDirectGame(titleId: String, title: String, heroUrl: String, isF2P: Boolean)
        fun onRequestLiveCatalog(callbackId: String)
        fun onTestGssvBypass(callbackId: String)
        fun onStartMicrosoftWebViewLogin()
        fun onStartDeviceCodeLogin()
        fun onCancelDeviceCodeLogin()
        fun onInjectCookieJs(rawInput: String, callbackId: String)
        fun onLogoutSession()
        fun onShowToast(message: String)
        fun onSetKeepScreenOn(keepOn: Boolean)
    }

    companion object {
        private const val TAG = "xCS-Bridge"

        const val PREFS_STORAGE = "xcloud_suite_ext_storage"
        const val PREFS_SESSION = "xcloud_suite_auth_session"

        private const val KEY_AUTH_METHOD = "auth_method"
        private const val KEY_AUTH_VERIFIED = "auth_verified"
        private const val KEY_AUTH_UPDATED_AT = "auth_updated_at"
        private const val KEY_AUTH_LABEL = "auth_label"
        private const val KEY_AUTH_GAMERTAG = "auth_gamertag"
        private const val KEY_AUTH_TOKEN_EXP = "auth_token_expires_at"

        /**
         * Helper tunggal untuk membuka wrapper JSONArray(1), nested stringified JSON, atau raw JSONObject
         * yang disimpan oleh `storageSet`. Jangan memecah kontrak JSONArray untuk chrome-polyfill.js!
         */
        fun unwrapJsonObject(raw: String?): JSONObject? {
            if (raw.isNullOrBlank() || raw == "null" || raw == "undefined") return null
            var cur: Any? = raw.trim()
            repeat(4) {
                when (cur) {
                    is JSONObject -> return cur as JSONObject
                    is JSONArray -> {
                        val arr = cur as JSONArray
                        if (arr.length() == 0) return null
                        cur = arr.opt(0)
                    }
                    is String -> {
                        val s = (cur as String).trim()
                        if (s.isEmpty() || s == "null" || s == "undefined") return null
                        cur = try {
                            when {
                                s.startsWith("{") -> JSONObject(s)
                                s.startsWith("[") -> JSONArray(s)
                                s.startsWith("\"") && s.endsWith("\"") -> JSONArray("[$s]").opt(0)
                                else -> return null
                            }
                        } catch (e: Exception) {
                            Log.w(TAG, "Failed to unwrap JSON value: ${e.message}")
                            return null
                        }
                    }
                    else -> return null
                }
            }
            return cur as? JSONObject
        }

        /**
         * Membaca konfigurasi JSONObject dari SharedPreferences `xcloud_suite_ext_storage` secara aman.
         */
        fun readConfigObject(context: Context, key: String): JSONObject? {
            return try {
                val prefs = context.getSharedPreferences(PREFS_STORAGE, Context.MODE_PRIVATE)
                val raw = prefs.getString(key, null) ?: return null
                unwrapJsonObject(raw)
            } catch (e: Exception) {
                Log.e(TAG, "readConfigObject($key) failed: ${e.message}")
                null
            }
        }
    }

    private val storagePrefs: SharedPreferences =
        context.getSharedPreferences(PREFS_STORAGE, Context.MODE_PRIVATE)
    private val sessionPrefs: SharedPreferences =
        context.getSharedPreferences(PREFS_SESSION, Context.MODE_PRIVATE)

    // ==================== chrome.storage.local ====================

    @JavascriptInterface
    fun storageGet(keysJson: String?): String {
        val result = JSONObject()
        val all = storagePrefs.all

        if (keysJson.isNullOrBlank() || keysJson == "null" || keysJson == "undefined") {
            for ((k, v) in all) {
                putStoredValue(result, k, v as? String)
            }
            return result.toString()
        }

        val trimmed = keysJson.trim()
        try {
            when {
                trimmed.startsWith("[") -> {
                    val arr = JSONArray(trimmed)
                    for (i in 0 until arr.length()) {
                        val key = arr.optString(i)
                        if (key.isNotEmpty() && all.containsKey(key)) {
                            putStoredValue(result, key, all[key] as? String)
                        }
                    }
                }
                trimmed.startsWith("{") -> {
                    val defaults = JSONObject(trimmed)
                    val it = defaults.keys()
                    while (it.hasNext()) {
                        val key = it.next()
                        if (all.containsKey(key)) {
                            putStoredValue(result, key, all[key] as? String)
                        } else {
                            result.put(key, defaults.get(key))
                        }
                    }
                }
                else -> {
                    val cleanKey = if (trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
                        JSONArray("[$trimmed]").optString(0)
                    } else trimmed
                    if (cleanKey.isNotEmpty() && all.containsKey(cleanKey)) {
                        putStoredValue(result, cleanKey, all[cleanKey] as? String)
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "storageGet fallback for '$trimmed': ${e.message}")
            if (all.containsKey(trimmed)) {
                putStoredValue(result, trimmed, all[trimmed] as? String)
            }
        }
        return result.toString()
    }

    @JavascriptInterface
    fun storageSet(itemsJson: String): Boolean {
        return try {
            val items = JSONObject(itemsJson)
            val editor = storagePrefs.edit()
            val changes = JSONObject()
            var dnrChanged = false
            var latestXnc: String? = null

            val keys = items.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                val oldRaw = storagePrefs.getString(key, null)
                val newVal = items.get(key)
                val newRaw = JSONArray().put(newVal).toString()
                editor.putString(key, newRaw)

                val changeObj = JSONObject()
                if (oldRaw != null) {
                    val oldArr = try { JSONArray(oldRaw) } catch (_: Exception) { null }
                    if (oldArr != null && oldArr.length() > 0) changeObj.put("oldValue", oldArr.get(0))
                }
                changeObj.put("newValue", newVal)
                changes.put(key, changeObj)

                if (key == "xncConfig") {
                    dnrChanged = true
                    latestXnc = newVal.toString()
                }
            }
            // commit() agar Kotlin reader (XCloudAuthClient / DirectStreamActivity) langsung membaca nilai terbaru tanpa race
            editor.commit()
            if (dnrChanged && latestXnc != null) hostCallback.onDnrConfigUpdated(latestXnc)
            hostCallback.onStorageChanged(changes.toString())
            true
        } catch (e: Exception) {
            Log.e(TAG, "storageSet failed: ${e.message}")
            false
        }
    }

    @JavascriptInterface
    fun storageRemove(keysJson: String): Boolean {
        return try {
            val trimmed = keysJson.trim()
            val keys = mutableListOf<String>()
            when {
                trimmed.startsWith("[") -> {
                    val arr = JSONArray(trimmed)
                    for (i in 0 until arr.length()) arr.optString(i).takeIf { it.isNotEmpty() }?.let(keys::add)
                }
                trimmed.startsWith("\"") && trimmed.endsWith("\"") -> keys.add(JSONArray("[$trimmed]").optString(0))
                else -> keys.add(trimmed)
            }
            val editor = storagePrefs.edit()
            val changes = JSONObject()
            for (key in keys) {
                val oldRaw = storagePrefs.getString(key, null) ?: continue
                val oldArr = try { JSONArray(oldRaw) } catch (_: Exception) { null }
                val c = JSONObject()
                if (oldArr != null && oldArr.length() > 0) c.put("oldValue", oldArr.get(0))
                changes.put(key, c)
                editor.remove(key)
            }
            editor.apply()
            if (changes.length() > 0) hostCallback.onStorageChanged(changes.toString())
            true
        } catch (e: Exception) {
            Log.e(TAG, "storageRemove failed: ${e.message}")
            false
        }
    }

    @JavascriptInterface
    fun storageClear(): Boolean {
        return try {
            storagePrefs.edit().clear().apply()
            true
        } catch (e: Exception) {
            Log.e(TAG, "storageClear failed: ${e.message}")
            false
        }
    }

    private fun putStoredValue(target: JSONObject, key: String, rawWrapped: String?) {
        if (rawWrapped == null) return
        try {
            val arr = JSONArray(rawWrapped)
            if (arr.length() > 0) target.put(key, arr.get(0))
        } catch (_: Exception) {
            try { target.put(key, JSONObject(rawWrapped)) } catch (_: Exception) { target.put(key, rawWrapped) }
        }
    }

    fun getRawXncConfigJson(): String {
        return readConfigObject(context, "xncConfig")?.toString() ?: "{}"
    }

    // ==================== DNR, Diagnostics & Direct Stream ====================

    @JavascriptInterface
    fun syncDnrRules(configJson: String?): String {
        val effective = if (configJson.isNullOrBlank() || configJson == "null") getRawXncConfigJson() else configJson
        hostCallback.onDnrConfigUpdated(effective)
        return dnrInterceptor.getStatusJson().toString()
    }

    @JavascriptInterface
    fun getDnrStatus(): String = dnrInterceptor.getStatusJson().toString()

    @JavascriptInterface
    fun getActiveBypassStatus(): String = dnrInterceptor.getStatusJson().toString()

    @JavascriptInterface
    fun testGssvBypass(callbackId: String) {
        hostCallback.onTestGssvBypass(callbackId)
    }

    @JavascriptInterface
    fun sendCrossMessage(targetTag: String, messageJson: String, requestId: String) {
        hostCallback.onRouteMessage(sourceTag, targetTag, messageJson, requestId)
    }

    @JavascriptInterface
    fun launchDirectGame(titleId: String, title: String, heroUrl: String, isF2P: Boolean) {
        hostCallback.onLaunchDirectGame(titleId, title, heroUrl, isF2P)
    }

    @JavascriptInterface
    fun launchGame(titleIdOrUrl: String, title: String) {
        val clean = titleIdOrUrl.trim()
        val isF2P = clean.contains("fortnite", true)
        val tid = if (clean.startsWith("http")) {
            clean.substringAfterLast("/").ifEmpty { "9NNX1VVR3KNQ" }
        } else clean
        hostCallback.onLaunchDirectGame(tid, title, "", isF2P)
    }

    @JavascriptInterface
    fun requestLiveCatalog(callbackId: String) {
        hostCallback.onRequestLiveCatalog(callbackId)
    }

    @JavascriptInterface
    fun setKeepScreenOn(keepOn: Boolean) {
        hostCallback.onSetKeepScreenOn(keepOn)
    }

    // ==================== Auth & Session ====================

    @JavascriptInterface
    fun getSessionInfo(): String {
        val method = sessionPrefs.getString(KEY_AUTH_METHOD, "") ?: ""
        val verified = sessionPrefs.getBoolean(KEY_AUTH_VERIFIED, false)
        val hasCookies = try { CookieAuthManager().hasAuthenticatedCookies() } catch (e: Exception) {
            Log.w(TAG, "hasAuthenticatedCookies check failed: ${e.message}")
            false
        }
        val tokenExp = sessionPrefs.getLong(KEY_AUTH_TOKEN_EXP, 0L)
        val tokenValid = tokenExp > System.currentTimeMillis()
        val isActive = method.isNotEmpty() && (verified || hasCookies || tokenValid)

        return JSONObject().apply {
            put("loggedIn", isActive)
            put("verified", verified)
            put("method", method)
            put("label", sessionPrefs.getString(KEY_AUTH_LABEL, "") ?: "")
            put("gamertag", sessionPrefs.getString(KEY_AUTH_GAMERTAG, "") ?: "")
            put("updatedAt", sessionPrefs.getLong(KEY_AUTH_UPDATED_AT, 0L))
            put("hasCookies", hasCookies)
            put("tokenValid", tokenValid)
            put("tokenExpiresAt", tokenExp)
        }.toString()
    }

    fun saveSession(method: String, label: String, verified: Boolean, gamertag: String = "", tokenExpiresAt: Long = 0L) {
        sessionPrefs.edit()
            .putString(KEY_AUTH_METHOD, method)
            .putString(KEY_AUTH_LABEL, label)
            .putBoolean(KEY_AUTH_VERIFIED, verified)
            .putString(KEY_AUTH_GAMERTAG, gamertag)
            .putLong(KEY_AUTH_TOKEN_EXP, tokenExpiresAt)
            .putLong(KEY_AUTH_UPDATED_AT, System.currentTimeMillis())
            .commit()
    }

    fun clearSession() {
        sessionPrefs.edit().clear().commit()
    }

    @JavascriptInterface
    fun startMicrosoftWebViewLogin() = hostCallback.onStartMicrosoftWebViewLogin()

    @JavascriptInterface
    fun startDeviceCodeLogin() = hostCallback.onStartDeviceCodeLogin()

    @JavascriptInterface
    fun cancelDeviceCodeLogin() = hostCallback.onCancelDeviceCodeLogin()

    @JavascriptInterface
    fun injectCookieJs(rawInput: String, callbackId: String) = hostCallback.onInjectCookieJs(rawInput, callbackId)

    @JavascriptInterface
    fun logout() = hostCallback.onLogoutSession()

    // ==================== Utilities ====================

    @JavascriptInterface
    fun copyToClipboard(text: String, label: String): Boolean {
        return try {
            val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cb.setPrimaryClip(ClipData.newPlainText(label.ifEmpty { "xCloud Suite" }, text))
            true
        } catch (e: Exception) {
            Log.w(TAG, "copyToClipboard failed: ${e.message}")
            false
        }
    }

    @JavascriptInterface
    fun readFromClipboard(): String {
        return try {
            val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val clip = cb.primaryClip
            if (clip != null && clip.itemCount > 0) clip.getItemAt(0).coerceToText(context)?.toString() ?: "" else ""
        } catch (e: Exception) {
            Log.w(TAG, "readFromClipboard failed: ${e.message}")
            ""
        }
    }

    @JavascriptInterface
    fun openExternalUrl(url: String) {
        try {
            val uri = Uri.parse(url.trim())
            if (uri.scheme == "https" || uri.scheme == "http" || uri.scheme == "mailto") {
                val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    addCategory(Intent.CATEGORY_BROWSABLE)
                }
                context.startActivity(intent)
            } else {
                hostCallback.onShowToast("Skema tautan tidak didukung: ${uri.scheme}")
            }
        } catch (e: Exception) {
            Log.e(TAG, "openExternalUrl failed for $url: ${e.message}")
            hostCallback.onShowToast("Tidak dapat membuka browser eksternal.")
        }
    }

    @JavascriptInterface
    fun showToast(message: String) = hostCallback.onShowToast(message)
}
