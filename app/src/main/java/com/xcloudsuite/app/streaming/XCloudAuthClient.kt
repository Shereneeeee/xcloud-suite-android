package com.xcloudsuite.app.streaming

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import android.webkit.CookieManager
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.FormBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Pipeline autentikasi & pertukaran token native xCloud (ala XStreaming):
 * 1) Microsoft Access Token (OAuth / Device Code / Cookie extraction)
 * 2) Xbox Live User Token (user.auth.xboxlive.com/user/authenticate)
 * 3) XSTS GSSV Token (xsts.auth.xboxlive.com/xsts/authorize)
 * 4) xCloud GS Token & Offering Regions (xgpuweb / xgpuwebf2p)
 */
class XCloudAuthClient(private val context: Context) {

    data class RegionInfo(
        val name: String,
        val baseUri: String,
        val isDefault: Boolean,
        val networkTestEndpoint: String = ""
    )

    data class GsSession(
        val gsToken: String,
        val offeringId: String,
        val baseUrl: String,
        val regions: List<RegionInfo>,
        val expiresAtMs: Long,
        val gamertag: String = "",
        val xuid: String = ""
    )

    data class AuthResult<T>(
        val ok: Boolean,
        val data: T? = null,
        val errorMessage: String = ""
    )

    companion object {
        private const val TAG = "XCloudAuthClient"
        private const val PREFS_NAME = "xcloud_direct_tokens_secure"
        private const val PREFS_FALLBACK = "xcloud_direct_tokens_fallback"

        private const val KEY_MS_ACCESS = "ms_access_token"
        private const val KEY_MS_REFRESH = "ms_refresh_token"
        private const val KEY_MS_EXP = "ms_expires_at"
        private const val KEY_XBL_TOKEN = "xbl_user_token"
        private const val KEY_XBL_UHS = "xbl_uhs"
        private const val KEY_XSTS_GSSV = "xsts_gssv_token"
        private const val KEY_GS_TOKEN = "gs_token"
        private const val KEY_GS_BASE_URL = "gs_base_url"
        private const val KEY_GS_OFFERING = "gs_offering"
        private const val KEY_GS_REGIONS = "gs_regions_json"
        private const val KEY_GS_EXP = "gs_expires_at"
        private const val KEY_F2P_TOKEN = "f2p_gs_token"
        private const val KEY_F2P_BASE_URL = "f2p_gs_base_url"
        private const val KEY_F2P_EXP = "f2p_expires_at"
        private const val KEY_GAMERTAG = "gamertag"
        private const val KEY_XUID = "xuid"

        private const val MS_TOKEN_URL = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token"
        private const val XBL_AUTH_URL = "https://user.auth.xboxlive.com/user/authenticate"
        private const val XSTS_AUTH_URL = "https://xsts.auth.xboxlive.com/xsts/authorize"
        private const val GSSV_LOGIN_GPU = "https://xgpuweb.gssv-play-prod.xboxlive.com/v2/login/user"
        private const val GSSV_LOGIN_F2P = "https://xgpuwebf2p.gssv-play-prod.xboxlive.com/v2/login/user"

        private const val DEFAULT_CLIENT_ID = "00000000402b5328"
        private const val FIVE_MIN_MS = 5 * 60 * 1000L

        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }

    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val prefs: SharedPreferences by lazy {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) {
            Log.w(TAG, "EncryptedSharedPreferences unavailable, falling back: ${e.message}")
            context.getSharedPreferences(PREFS_FALLBACK, Context.MODE_PRIVATE)
        }
    }

    fun saveMicrosoftTokens(
        accessToken: String,
        refreshToken: String,
        expiresAtMs: Long,
        gamertag: String = "",
        xuid: String = ""
    ) {
        prefs.edit().apply {
            putString(KEY_MS_ACCESS, accessToken)
            if (refreshToken.isNotEmpty()) putString(KEY_MS_REFRESH, refreshToken)
            putLong(KEY_MS_EXP, expiresAtMs)
            if (gamertag.isNotEmpty()) putString(KEY_GAMERTAG, gamertag)
            if (xuid.isNotEmpty()) putString(KEY_XUID, xuid)
        }.apply()
    }

    fun saveWebViewGsTokenIfPresent(token: String, baseUrl: String = "", offeringId: String = "xgpuweb") {
        if (token.length < 40) return
        val effectiveBase = baseUrl.ifBlank { "https://xgpuweb.gssv-play-prod.xboxlive.com" }
        prefs.edit().apply {
            putString(KEY_GS_TOKEN, token)
            putString(KEY_GS_BASE_URL, effectiveBase.trimEnd('/'))
            putString(KEY_GS_OFFERING, offeringId)
            putLong(KEY_GS_EXP, System.currentTimeMillis() + 3 * 60 * 60 * 1000L)
        }.apply()
    }

    fun clearAllTokens() {
        prefs.edit().clear().apply()
    }

    fun getGamertag(): String = prefs.getString(KEY_GAMERTAG, "").orEmpty()

    fun getCachedRegions(): List<RegionInfo> {
        val raw = prefs.getString(KEY_GS_REGIONS, null) ?: return emptyList()
        return parseRegions(raw)
    }

    /**
     * Memastikan token xCloud GS valid (auto-refresh jika sisa < 5 menit).
     * Untuk game F2P (mis. Fortnite), otomatis menggunakan offering `xgpuwebf2p`.
     */
    suspend fun ensureGsSession(
        isF2P: Boolean = false,
        preferredRegionKey: String = ""
    ): AuthResult<GsSession> = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()

        // 1. Cek cache token yang masih segar (>= 5 menit)
        if (isF2P) {
            val f2pToken = prefs.getString(KEY_F2P_TOKEN, "").orEmpty()
            val f2pBase = prefs.getString(KEY_F2P_BASE_URL, "").orEmpty()
            val f2pExp = prefs.getLong(KEY_F2P_EXP, 0L)
            if (f2pToken.isNotEmpty() && f2pBase.isNotEmpty() && (f2pExp - now) > FIVE_MIN_MS) {
                return@withContext AuthResult(
                    ok = true,
                    data = GsSession(
                        gsToken = f2pToken,
                        offeringId = "xgpuwebf2p",
                        baseUrl = f2pBase,
                        regions = getCachedRegions(),
                        expiresAtMs = f2pExp,
                        gamertag = getGamertag(),
                        xuid = prefs.getString(KEY_XUID, "").orEmpty()
                    )
                )
            }
        } else {
            val gsToken = prefs.getString(KEY_GS_TOKEN, "").orEmpty()
            val gsBase = prefs.getString(KEY_GS_BASE_URL, "").orEmpty()
            val gsExp = prefs.getLong(KEY_GS_EXP, 0L)
            if (gsToken.isNotEmpty() && gsBase.isNotEmpty() && (gsExp - now) > FIVE_MIN_MS) {
                return@withContext AuthResult(
                    ok = true,
                    data = GsSession(
                        gsToken = gsToken,
                        offeringId = prefs.getString(KEY_GS_OFFERING, "xgpuweb") ?: "xgpuweb",
                        baseUrl = resolveBestBaseUrl(getCachedRegions(), preferredRegionKey).ifEmpty { gsBase },
                        regions = getCachedRegions(),
                        expiresAtMs = gsExp,
                        gamertag = getGamertag(),
                        xuid = prefs.getString(KEY_XUID, "").orEmpty()
                    )
                )
            }
        }

        // 2. Pastikan Microsoft Access Token tersedia (refresh bila perlu)
        var msAccess = prefs.getString(KEY_MS_ACCESS, "").orEmpty()
        val msRefresh = prefs.getString(KEY_MS_REFRESH, "").orEmpty()
        val msExp = prefs.getLong(KEY_MS_EXP, 0L)

        if ((msAccess.isEmpty() || (msExp - now) < FIVE_MIN_MS) && msRefresh.isNotEmpty()) {
            val refreshed = refreshMicrosoftAccessToken(msRefresh)
            if (refreshed.ok && refreshed.data != null) {
                msAccess = refreshed.data
            }
        }

        // 3. Fallback: ekstrak token / cookie dari CookieManager (untuk login Cookie JS / WebView OAuth)
        if (msAccess.isEmpty()) {
            val extracted = extractTokenFromXboxCookies()
            if (extracted != null) {
                if (extracted.startsWith("eyJ")) {
                    // Langsung token GS / JWT
                    saveWebViewGsTokenIfPresent(extracted)
                    return@withContext AuthResult(
                        ok = true,
                        data = GsSession(
                            gsToken = extracted,
                            offeringId = if (isF2P) "xgpuwebf2p" else "xgpuweb",
                            baseUrl = if (isF2P) "https://xgpuwebf2p.gssv-play-prod.xboxlive.com"
                            else "https://xgpuweb.gssv-play-prod.xboxlive.com",
                            regions = getCachedRegions(),
                            expiresAtMs = now + 3600_000L,
                            gamertag = getGamertag()
                        )
                    )
                }
                msAccess = extracted
            }
        }

        if (msAccess.isEmpty()) {
            return@withContext AuthResult(
                ok = false,
                errorMessage = "Token Microsoft/xCloud tidak ditemukan. Silakan login ulang menggunakan Code Link Microsoft atau Microsoft WebView OAuth agar Direct WebRTC Streaming mendapatkan token akses resmi."
            )
        }

        // 4. Tukar ke Xbox Live User Token
        val xblRes = exchangeXblUserToken(msAccess)
        if (!xblRes.ok || xblRes.data == null) {
            return@withContext AuthResult(ok = false, errorMessage = xblRes.errorMessage)
        }
        val (userToken, uhs) = xblRes.data
        prefs.edit().putString(KEY_XBL_TOKEN, userToken).putString(KEY_XBL_UHS, uhs).apply()

        // 5. Tukar ke XSTS GSSV Token (Cloud Gaming)
        val xstsRes = exchangeXstsGssvToken(userToken)
        if (!xstsRes.ok || xstsRes.data == null) {
            return@withContext AuthResult(ok = false, errorMessage = xstsRes.errorMessage)
        }
        val xstsToken = xstsRes.data
        prefs.edit().putString(KEY_XSTS_GSSV, xstsToken).apply()

        // 6. Tukar ke xCloud GS Token (GPU Ultimate atau fallback F2P)
        val primaryOffering = if (isF2P) "xgpuwebf2p" else "xgpuweb"
        val primaryEndpoint = if (isF2P) GSSV_LOGIN_F2P else GSSV_LOGIN_GPU

        var gsRes = exchangeGsToken(xstsToken, primaryOffering, primaryEndpoint, preferredRegionKey)
        if (!gsRes.ok && !isF2P) {
            Log.w(TAG, "Primary xgpuweb login failed (${gsRes.errorMessage}); trying F2P fallback.")
            gsRes = exchangeGsToken(xstsToken, "xgpuwebf2p", GSSV_LOGIN_F2P, preferredRegionKey)
        }
        return@withContext gsRes
    }

    private fun refreshMicrosoftAccessToken(refreshToken: String): AuthResult<String> {
        return try {
            val form = FormBody.Builder()
                .add("client_id", DEFAULT_CLIENT_ID)
                .add("grant_type", "refresh_token")
                .add("refresh_token", refreshToken)
                .add("scope", "XboxLive.signin offline_access")
                .build()
            val req = Request.Builder().url(MS_TOKEN_URL).post(form).build()
            http.newCall(req).execute().use { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    return AuthResult(false, errorMessage = "Gagal memperbarui token Microsoft (HTTP ${resp.code}).")
                }
                val json = JSONObject(body)
                val access = json.optString("access_token")
                val nextRefresh = json.optString("refresh_token", refreshToken)
                val expiresIn = json.optLong("expires_in", 3600L)
                if (access.isEmpty()) return AuthResult(false, errorMessage = "Respons refresh token kosong.")
                saveMicrosoftTokens(access, nextRefresh, System.currentTimeMillis() + expiresIn * 1000L)
                AuthResult(true, data = access)
            }
        } catch (e: Exception) {
            AuthResult(false, errorMessage = "Error jaringan saat refresh token: ${e.message}")
        }
    }

    private fun exchangeXblUserToken(msAccessToken: String): AuthResult<Pair<String, String>> {
        val prefixes = if (msAccessToken.startsWith("t=") || msAccessToken.startsWith("d=")) listOf("") else listOf("d=", "t=")
        var lastCode = 0
        for (prefix in prefixes) {
            val res = try {
                val payload = JSONObject().apply {
                    put("Properties", JSONObject().apply {
                        put("AuthMethod", "RPS")
                        put("SiteName", "user.auth.xboxlive.com")
                        put("RpsTicket", "$prefix$msAccessToken")
                    })
                    put("RelyingParty", "http://auth.xboxlive.com")
                    put("TokenType", "JWT")
                }
                val req = Request.Builder()
                    .url(XBL_AUTH_URL)
                    .post(payload.toString().toRequestBody(JSON_MEDIA))
                    .addHeader("Accept", "application/json")
                    .build()
                http.newCall(req).execute().use { resp ->
                    lastCode = resp.code
                    val text = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) return@use null
                    val json = JSONObject(text)
                    val token = json.optString("Token")
                    val xui = json.optJSONObject("DisplayClaims")?.optJSONArray("xui")?.optJSONObject(0)
                    val uhs = xui?.optString("uhs").orEmpty()
                    if (token.isNotEmpty()) Pair(token, uhs) else null
                }
            } catch (e: Exception) {
                return AuthResult(false, errorMessage = "Gagal terhubung ke Xbox Live Auth: ${e.message}")
            }
            if (res != null) return AuthResult(true, data = res)
        }
        return AuthResult(false, errorMessage = "Autentikasi Xbox Live gagal (HTTP $lastCode). Silakan login ulang.")
    }

    private fun exchangeXstsGssvToken(userToken: String): AuthResult<String> {
        return try {
            val payload = JSONObject().apply {
                put("Properties", JSONObject().apply {
                    put("SandboxId", "RETAIL")
                    put("UserTokens", JSONArray().put(userToken))
                })
                put("RelyingParty", "http://gssv.xboxlive.com/")
                put("TokenType", "JWT")
            }
            val req = Request.Builder()
                .url(XSTS_AUTH_URL)
                .post(payload.toString().toRequestBody(JSON_MEDIA))
                .addHeader("Accept", "application/json")
                .build()

            http.newCall(req).execute().use { resp ->
                val text = resp.body?.string().orEmpty()
                val json = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
                if (!resp.isSuccessful) {
                    val xErr = json.optLong("XErr", 0L)
                    return AuthResult(false, errorMessage = translateXstsError(xErr, resp.code))
                }
                val token = json.optString("Token")
                if (token.isEmpty()) {
                    return AuthResult(false, errorMessage = "Respons XSTS tidak berisi token GSSV.")
                }
                AuthResult(true, data = token)
            }
        } catch (e: Exception) {
            AuthResult(false, errorMessage = "Gagal mengambil XSTS Cloud Token: ${e.message}")
        }
    }

    private fun resolveRegionBypassIp(): String {
        return try {
            val raw = prefs.getString("xncConfig", null)
                ?: context.getSharedPreferences("xcloud_suite_ext_storage", Context.MODE_PRIVATE).getString("xncConfig", null)
                ?: return ""
            val trimmed = raw.trim()
            val cfg = if (trimmed.startsWith("[")) {
                val arr = org.json.JSONArray(trimmed)
                if (arr.length() == 0) return ""
                when (val first = arr.get(0)) {
                    is JSONObject -> first
                    is String -> JSONObject(first)
                    else -> return ""
                }
            } else {
                JSONObject(trimmed)
            }
            if (!cfg.optBoolean("regionBypass", false)) return ""
            val customIp = cfg.optString("customIp", "").trim()
            if (customIp.isNotEmpty()) return customIp
            when (cfg.optString("regionPreset", "sg").lowercase()) {
                "jp", "japan" -> "13.78.0.10"
                "us", "usa" -> "13.64.0.10"
                "kr", "korea" -> "52.141.0.10"
                "uk", "gb" -> "51.104.0.10"
                "de", "eu" -> "13.80.0.10"
                "au" -> "13.70.0.10"
                else -> "13.76.0.10"
            }
        } catch (_: Exception) {
            ""
        }
    }

    private fun exchangeGsToken(
        xstsToken: String,
        offeringId: String,
        endpoint: String,
        preferredRegionKey: String
    ): AuthResult<GsSession> {
        return try {
            val payload = JSONObject().apply {
                put("token", xstsToken)
                put("offeringId", offeringId)
            }
            val reqBuilder = Request.Builder()
                .url(endpoint)
                .post(payload.toString().toRequestBody(JSON_MEDIA))
                .addHeader("Content-Type", "application/json")
                .addHeader("Accept", "application/json")
            val spoofIp = resolveRegionBypassIp()
            if (spoofIp.isNotEmpty()) {
                reqBuilder.addHeader("X-Forwarded-For", spoofIp)
            }
            val req = reqBuilder.build()

            http.newCall(req).execute().use { resp ->
                val text = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    val hint = when (resp.code) {
                        401, 403 -> "Akses ditolak untuk offering '$offeringId' (HTTP ${resp.code}, bypass=${if (spoofIp.isNotEmpty()) spoofIp else "OFF"}). Detail: ${text.take(180)}"
                        404 -> "Endpoint offering '$offeringId' tidak tersedia."
                        else -> "Server xCloud menolak login (HTTP ${resp.code})."
                    }
                    return AuthResult(false, errorMessage = hint)
                }
                val json = JSONObject(text)
                val gsToken = json.optString("gsToken")
                if (gsToken.isEmpty()) {
                    return AuthResult(false, errorMessage = "Respons login xCloud tidak berisi gsToken.")
                }
                val durationSec = json.optLong("durationInSeconds", 14400L)
                val expMs = System.currentTimeMillis() + (durationSec * 1000L)

                val regionsArr = json.optJSONObject("offeringSettings")?.optJSONArray("regions")
                val regionsJsonStr = regionsArr?.toString() ?: "[]"
                val regions = parseRegions(regionsJsonStr)
                val bestBase = resolveBestBaseUrl(regions, preferredRegionKey).ifEmpty {
                    endpoint.substringBefore("/v2/login")
                }

                prefs.edit().apply {
                    if (offeringId == "xgpuwebf2p") {
                        putString(KEY_F2P_TOKEN, gsToken)
                        putString(KEY_F2P_BASE_URL, bestBase)
                        putLong(KEY_F2P_EXP, expMs)
                    } else {
                        putString(KEY_GS_TOKEN, gsToken)
                        putString(KEY_GS_BASE_URL, bestBase)
                        putString(KEY_GS_OFFERING, offeringId)
                        putString(KEY_GS_REGIONS, regionsJsonStr)
                        putLong(KEY_GS_EXP, expMs)
                    }
                }.apply()

                AuthResult(
                    ok = true,
                    data = GsSession(
                        gsToken = gsToken,
                        offeringId = offeringId,
                        baseUrl = bestBase,
                        regions = regions,
                        expiresAtMs = expMs,
                        gamertag = getGamertag(),
                        xuid = prefs.getString(KEY_XUID, "").orEmpty()
                    )
                )
            }
        } catch (e: Exception) {
            AuthResult(false, errorMessage = "Gagal menghubungi server xCloud GSSV: ${e.message}")
        }
    }

    private fun extractTokenFromXboxCookies(): String? {
        return try {
            val cm = CookieManager.getInstance()
            val sources = listOf(
                cm.getCookie("https://www.xbox.com").orEmpty(),
                cm.getCookie("https://login.live.com").orEmpty(),
                cm.getCookie("https://xgpuweb.gssv-play-prod.xboxlive.com").orEmpty()
            ).joinToString("; ")

            val candidates = listOf("gstoken", "gs_token", "xbl_token", "access_token", "xbxx", "rpssecauth")
            for (part in sources.split(";")) {
                val kv = part.trim().split("=", limit = 2)
                if (kv.size != 2) continue
                val key = kv[0].trim().lowercase()
                val value = kv[1].trim()
                if (key in candidates && value.length > 32) {
                    return value
                }
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    private fun parseRegions(raw: String): List<RegionInfo> {
        return try {
            val arr = JSONArray(raw)
            val list = mutableListOf<RegionInfo>()
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val name = o.optString("name", "")
                val baseUri = o.optString("baseUri", "").trimEnd('/')
                if (name.isNotEmpty() && baseUri.isNotEmpty()) {
                    list.add(
                        RegionInfo(
                            name = name,
                            baseUri = baseUri,
                            isDefault = o.optBoolean("isDefault", false),
                            networkTestEndpoint = o.optString("networkTestUI", "")
                        )
                    )
                }
            }
            list
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun resolveBestBaseUrl(regions: List<RegionInfo>, preferredRegionKey: String): String {
        if (regions.isEmpty()) return ""
        val hintMap = mapOf(
            "sg" to listOf("southeastasia", "singapore", "sea"),
            "jp" to listOf("japaneast", "japan", "jp"),
            "kr" to listOf("koreacentral", "korea", "kr"),
            "us" to listOf("westus", "eastus", "centralus", "us"),
            "uk" to listOf("uksouth", "ukwest", "uk"),
            "au" to listOf("australiaeast", "australia", "au"),
            "br" to listOf("brazilsouth", "brazil", "br")
        )
        val needles = hintMap[preferredRegionKey.lowercase()].orEmpty()
        if (needles.isNotEmpty()) {
            regions.firstOrNull { r ->
                val low = r.name.lowercase()
                needles.any { low.contains(it) }
            }?.let { return it.baseUri }
        }
        return regions.firstOrNull { it.isDefault }?.baseUri ?: regions.first().baseUri
    }

    private fun translateXstsError(xErr: Long, httpCode: Int): String {
        return when (xErr) {
            2148916233L -> "Akun Microsoft ini belum memiliki profil Xbox. Silakan buat Gamertag Xbox terlebih dahulu."
            2148916235L -> "Xbox Cloud Gaming belum tersedia di region akun ini. Aktifkan Region Bypass atau gunakan akun di region didukung."
            2148916236L, 2148916237L -> "Akun memerlukan verifikasi usia dewasa di pengaturan akun Microsoft."
            2148916238L -> "Akun anak memerlukan persetujuan keluarga Microsoft untuk bermain Cloud Gaming."
            2148916227L -> "Akun Xbox sedang ditangguhkan (suspended)."
            else -> "Otorisasi XSTS GSSV gagal (HTTP $httpCode${if (xErr != 0L) ", XErr $xErr" else ""}). Pastikan akun mendukung Xbox Cloud Gaming / Game Pass Ultimate."
        }
    }
}
