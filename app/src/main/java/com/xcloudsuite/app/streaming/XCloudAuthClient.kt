package com.xcloudsuite.app.streaming

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import android.webkit.CookieManager
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.xcloudsuite.app.bridge.DeviceCodeAuthClient
import com.xcloudsuite.app.bridge.DnrRuleInterceptor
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
 * Pipeline autentikasi & pertukaran token native xCloud:
 * 1) Microsoft Access Token (OAuth WebView / Device Code / Cookie extraction)
 * 2) Xbox Live User Token (user.auth.xboxlive.com/user/authenticate)
 * 3) XSTS GSSV Token (xsts.auth.xboxlive.com/xsts/authorize, relyingParty=http://gssv.xboxlive.com/)
 * 4) xCloud GS Token & Offering Regions (xgpuweb / xgpuwebf2p) dengan header bypass region + UA terpadu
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

    data class AttemptInfo(
        val offeringId: String,
        val httpCode: Int,
        val bypassIp: String,
        val uaLabel: String,
        val detail: String,
        val ok: Boolean
    ) {
        fun toJson(): JSONObject = JSONObject().apply {
            put("offeringId", offeringId)
            put("httpCode", httpCode)
            put("bypassIp", bypassIp.ifEmpty { "OFF" })
            put("uaLabel", uaLabel)
            put("detail", detail)
            put("ok", ok)
        }
    }

    data class AuthResult<T>(
        val ok: Boolean,
        val data: T? = null,
        val errorMessage: String = "",
        val httpCode: Int = 0,
        val offeringId: String = "",
        val bypassIp: String = "",
        val uaLabel: String = "",
        val rawDetail: String = "",
        val attempts: List<AttemptInfo> = emptyList()
    )

    companion object {
        private const val TAG = "xCS-Auth"
        private const val PREFS_NAME = "xcloud_direct_tokens_secure"
        private const val PREFS_FALLBACK = "xcloud_direct_tokens_fallback"

        private const val KEY_MS_ACCESS = "ms_access_token"
        private const val KEY_MS_REFRESH = "ms_refresh_token"
        private const val KEY_MS_EXP = "ms_expires_at"
        private const val KEY_MS_CLIENT_ID = "ms_client_id"
        private const val KEY_MS_AUTH_SOURCE = "ms_auth_source"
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

        private const val MS_TOKEN_URL_V2 = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token"
        private const val MS_TOKEN_URL_LIVE = "https://login.live.com/oauth20_token.srf"
        private const val XBL_AUTH_URL = "https://user.auth.xboxlive.com/user/authenticate"
        private const val XSTS_AUTH_URL = "https://xsts.auth.xboxlive.com/xsts/authorize"
        private const val GSSV_LOGIN_GPU = "https://xgpuweb.gssv-play-prod.xboxlive.com/v2/login/user"
        private const val GSSV_LOGIN_F2P = "https://xgpuwebf2p.gssv-play-prod.xboxlive.com/v2/login/user"

        const val LIVE_OAUTH_CLIENT_ID = "00000000402b5328"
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
        xuid: String = "",
        clientId: String = LIVE_OAUTH_CLIENT_ID,
        authSource: String = "microsoft_webview"
    ) {
        prefs.edit().apply {
            putString(KEY_MS_ACCESS, accessToken)
            if (refreshToken.isNotEmpty()) putString(KEY_MS_REFRESH, refreshToken)
            putLong(KEY_MS_EXP, expiresAtMs)
            putString(KEY_MS_CLIENT_ID, clientId.ifBlank { LIVE_OAUTH_CLIENT_ID })
            putString(KEY_MS_AUTH_SOURCE, authSource.ifBlank { "microsoft_webview" })
            if (gamertag.isNotEmpty()) putString(KEY_GAMERTAG, gamertag)
            if (xuid.isNotEmpty()) putString(KEY_XUID, xuid)
        }.commit()
    }

    fun saveWebViewGsTokenIfPresent(token: String, baseUrl: String = "", offeringId: String = "xgpuweb") {
        if (token.length < 40) return
        val isF2pOffering = offeringId == "xgpuwebf2p"
        val defaultBase = if (isF2pOffering) {
            "https://xgpuwebf2p.gssv-play-prod.xboxlive.com"
        } else {
            "https://xgpuweb.gssv-play-prod.xboxlive.com"
        }
        val effectiveBase = baseUrl.ifBlank { defaultBase }.trimEnd('/')
        val expMs = System.currentTimeMillis() + 3 * 60 * 60 * 1000L
        prefs.edit().apply {
            if (isF2pOffering) {
                putString(KEY_F2P_TOKEN, token)
                putString(KEY_F2P_BASE_URL, effectiveBase)
                putLong(KEY_F2P_EXP, expMs)
            } else {
                putString(KEY_GS_TOKEN, token)
                putString(KEY_GS_BASE_URL, effectiveBase)
                putString(KEY_GS_OFFERING, offeringId)
                putLong(KEY_GS_EXP, expMs)
            }
        }.commit()
    }

    fun clearAllTokens() {
        prefs.edit().clear().commit()
    }

    fun isUsingLegacyWebViewToken(): Boolean {
        val src = prefs.getString(KEY_MS_AUTH_SOURCE, "").orEmpty()
        val cid = prefs.getString(KEY_MS_CLIENT_ID, "").orEmpty()
        return src == "microsoft_webview" || cid == LIVE_OAUTH_CLIENT_ID
    }

    fun getGamertag(): String = prefs.getString(KEY_GAMERTAG, "").orEmpty()

    fun getCachedRegions(): List<RegionInfo> {
        val raw = prefs.getString(KEY_GS_REGIONS, null) ?: return emptyList()
        return parseRegions(raw)
    }

    /**
     * Terapkan header bypass region (X-Forwarded-For) + UA + Client Hints + x-gssv-client secara konsisten.
     */
    /**
     * Header minimal 1:1 dengan open-xCloud-Suite- AuthRepository.loginAs():
     * tidak mengirim User-Agent Tizen TV ataupun sec-ch-ua-* agar tidak bentrok
     * dengan x-gssv-client: XboxComBrowser.
     */
    private fun applyGssvHeaders(
        builder: Request.Builder,
        bypass: DnrRuleInterceptor.BypassConfig,
        overrideIp: String = bypass.effectiveIp,
        overrideRegionPreset: String = bypass.regionPreset
    ): Request.Builder {
        builder.header("Accept", "application/json")
            .addHeader("Cache-Control", "no-store, must-revalidate, no-cache")
            .addHeader("x-gssv-client", "XboxComBrowser")
            .addHeader("Origin", "https://www.xbox.com")
            .addHeader("Referer", "https://www.xbox.com/")
        if (overrideIp.isNotEmpty()) {
            builder.addHeader("X-Forwarded-For", overrideIp)
        }
        return builder
    }

    /**
     * Diagnostik live bypass region ke endpoint GSSV tanpa mencetak token/cookie apa pun.
     */
    suspend fun testGssvBypass(): JSONObject = withContext(Dispatchers.IO) {
        val bypass = DnrRuleInterceptor.resolveBypassConfig(context)
        val result = JSONObject().apply {
            put("enabled", bypass.enabled)
            put("regionBypass", bypass.regionBypass)
            put("regionPreset", bypass.regionPreset)
            put("effectiveIp", bypass.effectiveIp.ifEmpty { "OFF" })
            put("uaLabel", bypass.uaProfile.label)
            put("activeRules", bypass.activeRules)
        }

        val xstsRes = resolveValidXstsGssvToken()
        if (!xstsRes.ok || xstsRes.data == null) {
            result.put("ok", false)
            result.put("stage", "Auth/XSTS")
            result.put("summary", xstsRes.errorMessage)
            result.put("attempts", JSONArray())
            return@withContext result
        }

        val attempts = mutableListOf<AttemptInfo>()
        val gpu = exchangeGsToken(xstsRes.data, "xgpuweb", GSSV_LOGIN_GPU, bypass.regionPreset, bypass)
        attempts.addAll(gpu.attempts)
        val f2p = exchangeGsToken(xstsRes.data, "xgpuwebf2p", GSSV_LOGIN_F2P, bypass.regionPreset, bypass)
        attempts.addAll(f2p.attempts)

        val anyOk = gpu.ok || f2p.ok
        result.put("ok", anyOk)
        result.put("stage", "GSSV")
        result.put("gpuOk", gpu.ok)
        result.put("f2pOk", f2p.ok)
        result.put("attempts", JSONArray().apply { attempts.forEach { put(it.toJson()) } })
        result.put(
            "summary",
            when {
                gpu.ok && f2p.ok -> "Sukses! Kedua offering (xgpuweb & xgpuwebf2p) menerima bypass=${bypass.effectiveIp.ifEmpty { "OFF" }}."
                gpu.ok -> "xgpuweb OK (HTTP 200), xgpuwebf2p HTTP ${f2p.httpCode}."
                f2p.ok -> "xgpuwebf2p OK (HTTP 200). xgpuweb ditolak (HTTP ${gpu.httpCode}, biasanya butuh Game Pass Ultimate)."
                else -> "Keduanya gagal — xgpuweb: HTTP ${gpu.httpCode} | xgpuwebf2p: HTTP ${f2p.httpCode} (bypass=${bypass.effectiveIp.ifEmpty { "OFF" }})."
            }
        )
        result
    }

    /**
     * Memastikan token xCloud GS valid (auto-refresh jika sisa < 5 menit).
     * Untuk game F2P (mis. Fortnite), menggunakan offering `xgpuwebf2p`.
     */
    suspend fun ensureGsSession(
        isF2P: Boolean = false,
        preferredRegionKey: String = ""
    ): AuthResult<GsSession> = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        val bypass = DnrRuleInterceptor.resolveBypassConfig(context)
        val effRegion = preferredRegionKey.ifBlank { bypass.regionPreset }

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
                    ),
                    offeringId = "xgpuwebf2p",
                    bypassIp = bypass.effectiveIp,
                    uaLabel = bypass.uaProfile.label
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
                        baseUrl = resolveBestBaseUrl(getCachedRegions(), effRegion).ifEmpty { gsBase },
                        regions = getCachedRegions(),
                        expiresAtMs = gsExp,
                        gamertag = getGamertag(),
                        xuid = prefs.getString(KEY_XUID, "").orEmpty()
                    ),
                    offeringId = prefs.getString(KEY_GS_OFFERING, "xgpuweb") ?: "xgpuweb",
                    bypassIp = bypass.effectiveIp,
                    uaLabel = bypass.uaProfile.label
                )
            }
        }

        // 2. Fallback langsung JWT gsToken dari CookieManager bila ada
        val cookieToken = if (prefs.getString(KEY_MS_ACCESS, "").isNullOrEmpty()) {
            extractTokenFromXboxCookies()
        } else null
        if (cookieToken != null && cookieToken.startsWith("eyJ")) {
            val cookieOffering = if (isF2P) "xgpuwebf2p" else "xgpuweb"
            val cookieBase = if (isF2P) {
                "https://xgpuwebf2p.gssv-play-prod.xboxlive.com"
            } else {
                "https://xgpuweb.gssv-play-prod.xboxlive.com"
            }
            saveWebViewGsTokenIfPresent(cookieToken, baseUrl = cookieBase, offeringId = cookieOffering)
            return@withContext AuthResult(
                ok = true,
                data = GsSession(
                    gsToken = cookieToken,
                    offeringId = cookieOffering,
                    baseUrl = cookieBase,
                    regions = getCachedRegions(),
                    expiresAtMs = now + 3600_000L,
                    gamertag = getGamertag()
                ),
                offeringId = cookieOffering,
                bypassIp = bypass.effectiveIp,
                uaLabel = bypass.uaProfile.label
            )
        }

        // 3. Ambil / tukar XSTS GSSV token
        val xstsRes = resolveValidXstsGssvToken(cookieFallback = cookieToken)
        if (!xstsRes.ok || xstsRes.data == null) {
            return@withContext AuthResult(
                ok = false,
                errorMessage = xstsRes.errorMessage,
                httpCode = xstsRes.httpCode,
                bypassIp = bypass.effectiveIp,
                uaLabel = bypass.uaProfile.label
            )
        }
        val xstsToken = xstsRes.data

        // 4. Tukar ke xCloud GS Token (GPU Ultimate atau fallback F2P)
        val primaryOffering = if (isF2P) "xgpuwebf2p" else "xgpuweb"
        val primaryEndpoint = if (isF2P) GSSV_LOGIN_F2P else GSSV_LOGIN_GPU

        val primaryRes = exchangeGsToken(xstsToken, primaryOffering, primaryEndpoint, effRegion, bypass)
        if (primaryRes.ok) return@withContext primaryRes

        val fallbackOffering = if (isF2P) "xgpuweb" else "xgpuwebf2p"
        val fallbackEndpoint = if (isF2P) GSSV_LOGIN_GPU else GSSV_LOGIN_F2P
        if (primaryRes.httpCode == 403 || !isF2P) {
            Log.w(TAG, "Primary $primaryOffering failed (HTTP ${primaryRes.httpCode}, bypass=${bypass.effectiveIp.ifEmpty { "OFF" }}); trying $fallbackOffering fallback.")
            val fallbackRes = exchangeGsToken(xstsToken, fallbackOffering, fallbackEndpoint, effRegion, bypass)
            if (fallbackRes.ok) return@withContext fallbackRes

            val combinedAttempts = primaryRes.attempts + fallbackRes.attempts
            val combinedMsg = buildString {
                append("Gagal autentikasi xCloud GSSV (bypass=")
                append(bypass.effectiveIp.ifEmpty { "OFF" })
                append(", UA=").append(bypass.uaProfile.label).append(").\n")
                append("• xgpuweb: HTTP ").append(primaryRes.httpCode).append(" — ").append(primaryRes.rawDetail.ifEmpty { primaryRes.errorMessage }).append("\n")
                append("• xgpuwebf2p: HTTP ").append(fallbackRes.httpCode).append(" — ").append(fallbackRes.rawDetail.ifEmpty { fallbackRes.errorMessage })
            }
            return@withContext AuthResult(
                ok = false,
                errorMessage = combinedMsg,
                httpCode = fallbackRes.httpCode.takeIf { it != 0 } ?: primaryRes.httpCode,
                offeringId = "${primaryRes.offeringId}+${fallbackRes.offeringId}",
                bypassIp = bypass.effectiveIp,
                uaLabel = bypass.uaProfile.label,
                rawDetail = fallbackRes.rawDetail.ifEmpty { primaryRes.rawDetail },
                attempts = combinedAttempts
            )
        }

        return@withContext primaryRes
    }

    private fun resolveValidXstsGssvToken(cookieFallback: String? = null): AuthResult<String> {
        val now = System.currentTimeMillis()
        var msAccess = prefs.getString(KEY_MS_ACCESS, "").orEmpty()
        val msRefresh = prefs.getString(KEY_MS_REFRESH, "").orEmpty()
        val msExp = prefs.getLong(KEY_MS_EXP, 0L)

        if ((msAccess.isEmpty() || (msExp - now) < FIVE_MIN_MS) && msRefresh.isNotEmpty()) {
            val refreshed = refreshMicrosoftAccessToken(msRefresh)
            if (refreshed.ok && refreshed.data != null) {
                msAccess = refreshed.data
            } else {
                Log.w(TAG, "Token refresh failed: ${refreshed.errorMessage}")
            }
        }

        if (msAccess.isEmpty() && !cookieFallback.isNullOrEmpty()) {
            msAccess = cookieFallback
        } else if (msAccess.isEmpty()) {
            msAccess = extractTokenFromXboxCookies().orEmpty()
        }

        if (msAccess.isEmpty()) {
            return AuthResult(
                ok = false,
                errorMessage = "Token Microsoft/xCloud tidak ditemukan. Silakan login menggunakan Code Link Microsoft atau Login via Microsoft agar Direct WebRTC Streaming memperoleh token akses resmi."
            )
        }

        val xblRes = exchangeXblUserToken(msAccess)
        if (!xblRes.ok || xblRes.data == null) {
            return AuthResult(ok = false, errorMessage = xblRes.errorMessage, httpCode = xblRes.httpCode)
        }
        val (userToken, uhs) = xblRes.data
        prefs.edit().putString(KEY_XBL_TOKEN, userToken).putString(KEY_XBL_UHS, uhs).commit()

        val xstsRes = exchangeXstsGssvToken(userToken)
        if (!xstsRes.ok || xstsRes.data == null) {
            return AuthResult(ok = false, errorMessage = xstsRes.errorMessage, httpCode = xstsRes.httpCode)
        }
        val xstsToken = xstsRes.data
        prefs.edit().putString(KEY_XSTS_GSSV, xstsToken).commit()
        return AuthResult(ok = true, data = xstsToken)
    }

    private fun refreshMicrosoftAccessToken(refreshToken: String): AuthResult<String> {
        val storedClientId = prefs.getString(KEY_MS_CLIENT_ID, LIVE_OAUTH_CLIENT_ID).orEmpty().ifBlank { LIVE_OAUTH_CLIENT_ID }
        val authSource = prefs.getString(KEY_MS_AUTH_SOURCE, "").orEmpty()
        val isDeviceCode = authSource == "device_code" || storedClientId == DeviceCodeAuthClient.CLIENT_ID
        val tokenUrl = if (isDeviceCode) MS_TOKEN_URL_V2 else MS_TOKEN_URL_LIVE
        val scope = if (isDeviceCode) DeviceCodeAuthClient.SCOPE else "XboxLive.signin offline_access"

        return try {
            val form = FormBody.Builder()
                .add("client_id", storedClientId)
                .add("grant_type", "refresh_token")
                .add("refresh_token", refreshToken)
                .add("scope", scope)
                .build()
            val req = Request.Builder().url(tokenUrl).post(form).addHeader("Accept", "application/json").build()
            http.newCall(req).execute().use { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    val err = try { JSONObject(body).optString("error") } catch (_: Exception) { "" }
                    Log.e(TAG, "Refresh token failed url=$tokenUrl http=${resp.code} err=$err")
                    return AuthResult(false, errorMessage = "Gagal memperbarui token Microsoft (HTTP ${resp.code}${if (err.isNotEmpty()) ", $err" else ""}).", httpCode = resp.code)
                }
                val json = JSONObject(body)
                val access = json.optString("access_token")
                val nextRefresh = json.optString("refresh_token", refreshToken)
                val expiresIn = json.optLong("expires_in", 3600L)
                if (access.isEmpty()) return AuthResult(false, errorMessage = "Respons refresh token kosong.")
                saveMicrosoftTokens(
                    accessToken = access,
                    refreshToken = nextRefresh,
                    expiresAtMs = System.currentTimeMillis() + expiresIn * 1000L,
                    clientId = storedClientId,
                    authSource = if (isDeviceCode) "device_code" else "microsoft_webview"
                )
                AuthResult(true, data = access)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Refresh token exception: ${e.message}", e)
            AuthResult(false, errorMessage = "Error jaringan saat refresh token: ${e.message}")
        }
    }

    private fun exchangeXblUserToken(msAccessToken: String): AuthResult<Pair<String, String>> {
        val prefixes = if (msAccessToken.startsWith("t=") || msAccessToken.startsWith("d=")) listOf("") else listOf("d=", "t=")
        var lastCode = 0
        var lastBody = ""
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
                    .addHeader("x-xbl-contract-version", "1")
                    .addHeader("Origin", "https://www.xbox.com")
                    .addHeader("Referer", "https://www.xbox.com/")
                    .build()
                http.newCall(req).execute().use { resp ->
                    lastCode = resp.code
                    val text = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) {
                        lastBody = text.take(180)
                        Log.w(TAG, "XBL user auth rejected prefix=$prefix http=${resp.code}")
                        return@use null
                    }
                    val json = JSONObject(text)
                    val token = json.optString("Token")
                    val xui = json.optJSONObject("DisplayClaims")?.optJSONArray("xui")?.optJSONObject(0)
                    val uhs = xui?.optString("uhs").orEmpty()
                    if (token.isNotEmpty()) Pair(token, uhs) else null
                }
            } catch (e: Exception) {
                Log.e(TAG, "exchangeXblUserToken exception: ${e.message}", e)
                return AuthResult(false, errorMessage = "Gagal terhubung ke Xbox Live Auth: ${e.message}")
            }
            if (res != null) return AuthResult(true, data = res)
        }
        return AuthResult(
            false,
            errorMessage = "Autentikasi Xbox Live gagal (HTTP $lastCode). ${if (lastBody.isNotBlank()) "Detail: $lastBody" else "Silakan login ulang."}",
            httpCode = lastCode
        )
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
                .addHeader("x-xbl-contract-version", "1")
                .addHeader("Origin", "https://www.xbox.com")
                .addHeader("Referer", "https://www.xbox.com/")
                .build()

            http.newCall(req).execute().use { resp ->
                val text = resp.body?.string().orEmpty()
                val json = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
                if (!resp.isSuccessful) {
                    val xErr = json.optLong("XErr", 0L)
                    Log.e(TAG, "XSTS GSSV rejected http=${resp.code} xErr=$xErr")
                    return AuthResult(false, errorMessage = translateXstsError(xErr, resp.code), httpCode = resp.code)
                }
                val token = json.optString("Token")
                if (token.isEmpty()) {
                    return AuthResult(false, errorMessage = "Respons XSTS tidak berisi token GSSV.")
                }
                AuthResult(true, data = token)
            }
        } catch (e: Exception) {
            Log.e(TAG, "exchangeXstsGssvToken exception: ${e.message}", e)
            AuthResult(false, errorMessage = "Gagal mengambil XSTS Cloud Token: ${e.message}")
        }
    }

    private fun exchangeGsToken(
        xstsToken: String,
        offeringId: String,
        endpoint: String,
        preferredRegionKey: String,
        bypass: DnrRuleInterceptor.BypassConfig
    ): AuthResult<GsSession> {
        val candidates = mutableListOf<Pair<String, String>>()
        // Coba konfigurasi user dulu, lalu tanpa X-Forwarded-For (bila VPN aktif), lalu daftar IP non-Azure
        candidates.add(bypass.regionPreset to bypass.effectiveIp)
        if (bypass.effectiveIp.isNotEmpty()) {
            candidates.add("" to "")
        }
        if (bypass.regionBypass) {
            for ((preset, ip) in DnrRuleInterceptor.FALLBACK_SERVED_IPS) {
                if (ip != bypass.effectiveIp) {
                    candidates.add(preset to ip)
                }
            }
        }

        val authSource = prefs.getString(KEY_MS_AUTH_SOURCE, "unknown").orEmpty().ifBlank { "unknown" }
        val clientId = prefs.getString(KEY_MS_CLIENT_ID, "unknown").orEmpty().ifBlank { "unknown" }
        val gssvUaLabel = "XboxComBrowser (no-Tizen-UA)"

        val allAttempts = mutableListOf<AttemptInfo>()
        var lastCode = 0
        var lastDetail = ""
        var lastIp = bypass.effectiveIp

        val payload = JSONObject().apply {
            put("token", xstsToken)
            put("offeringId", offeringId)
        }

        for ((presetKey, spoofIp) in candidates) {
            val hostsToTry = buildList {
                add(endpoint)
                val cleanPreset = presetKey.trim().lowercase()
                if (cleanPreset.isNotEmpty()) {
                    add("https://$cleanPreset.core.gssv-play-prod.xboxlive.com/v2/login/user")
                }
            }
            for (targetUrl in hostsToTry) {
            lastIp = spoofIp
            val attemptRes = try {
                val reqBuilder = Request.Builder()
                    .url(targetUrl)
                    .post(payload.toString().toRequestBody(JSON_MEDIA))
                applyGssvHeaders(
                    builder = reqBuilder,
                    bypass = bypass,
                    overrideIp = spoofIp,
                    overrideRegionPreset = presetKey
                )
                val req = reqBuilder.build()

                http.newCall(req).execute().use { resp ->
                    val text = resp.body?.string().orEmpty()
                    val sanitized = text.replace(Regex("\"(gsToken|token)\"\\s*:\\s*\"[^\"]+\""), "\"$1\":\"[REDACTED]\"").take(220)
                    lastCode = resp.code
                    lastDetail = sanitized

                    if (!resp.isSuccessful) {
                        val diagDetail = "$sanitized [src=$authSource clientId=$clientId]"
                        val attempt = AttemptInfo(
                            offeringId = offeringId,
                            httpCode = resp.code,
                            bypassIp = spoofIp,
                            uaLabel = gssvUaLabel,
                            detail = diagDetail,
                            ok = false
                        )
                        allAttempts.add(attempt)
                        Log.w(TAG, "GSSV login failed: offering=$offeringId http=${resp.code} preset=$presetKey bypass=${spoofIp.ifEmpty { "OFF" }} src=$authSource clientId=$clientId body=$sanitized")
                        return@use null
                    }

                    val json = JSONObject(text)
                    val gsToken = json.optString("gsToken")
                    if (gsToken.isEmpty()) {
                        allAttempts.add(
                            AttemptInfo(
                                offeringId = offeringId,
                                httpCode = resp.code,
                                bypassIp = spoofIp,
                                uaLabel = bypass.uaProfile.label,
                                detail = "Empty gsToken",
                                ok = false
                            )
                        )
                        return@use null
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
                            if (regions.isNotEmpty()) putString(KEY_GS_REGIONS, regionsJsonStr)
                        } else {
                            putString(KEY_GS_TOKEN, gsToken)
                            putString(KEY_GS_BASE_URL, bestBase)
                            putString(KEY_GS_OFFERING, offeringId)
                            putString(KEY_GS_REGIONS, regionsJsonStr)
                            putLong(KEY_GS_EXP, expMs)
                        }
                    }.commit()

                    allAttempts.add(AttemptInfo(offeringId, resp.code, spoofIp, bypass.uaProfile.label, "OK ($presetKey)", true))
                    Log.i(TAG, "GSSV login OK: offering=$offeringId preset=$presetKey base=$bestBase regions=${regions.size} bypass=${spoofIp.ifEmpty { "OFF" }}")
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
                        ),
                        httpCode = resp.code,
                        offeringId = offeringId,
                        bypassIp = spoofIp,
                        uaLabel = bypass.uaProfile.label,
                        attempts = allAttempts
                    )
                }
            } catch (e: Exception) {
                lastDetail = e.message.orEmpty()
                allAttempts.add(AttemptInfo(offeringId, 0, spoofIp, bypass.uaProfile.label, lastDetail, false))
                Log.e(TAG, "exchangeGsToken exception offering=$offeringId preset=$presetKey: ${e.message}", e)
                return AuthResult(
                    ok = false,
                    errorMessage = "Gagal menghubungi server xCloud GSSV ($offeringId): ${e.message}",
                    offeringId = offeringId,
                    bypassIp = spoofIp,
                    uaLabel = bypass.uaProfile.label,
                    rawDetail = lastDetail,
                    attempts = allAttempts
                )
            }

            if (attemptRes != null) return attemptRes
            // Hanya retry host/IP fallback jika server menolak akses/wilayah (HTTP 403)
            if (lastCode != 403) break
            }
            if (lastCode != 403) break
        }

        val legacyNote = if (clientId == LIVE_OAUTH_CLIENT_ID || authSource == "microsoft_webview") {
            " Token masih berasal dari login WebView lama ($LIVE_OAUTH_CLIENT_ID). Logout lalu login ulang agar memakai client_id open-xCloud (${DeviceCodeAuthClient.CLIENT_ID})."
        } else {
            ""
        }
        val hint = when (lastCode) {
            401, 403 -> "Akses ditolak untuk offering '$offeringId' (HTTP $lastCode, bypass=${lastIp.ifEmpty { "OFF" }}, src=$authSource, clientId=$clientId).$legacyNote Detail: $lastDetail"
            404 -> "Endpoint offering '$offeringId' tidak tersedia (HTTP 404)."
            else -> "Server xCloud menolak login (HTTP $lastCode, src=$authSource, clientId=$clientId). Detail: $lastDetail"
        }
        return AuthResult(
            ok = false,
            errorMessage = hint,
            httpCode = lastCode,
            offeringId = offeringId,
            bypassIp = lastIp,
            uaLabel = gssvUaLabel,
            rawDetail = "$lastDetail [src=$authSource clientId=$clientId]",
            attempts = allAttempts
        )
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
        } catch (e: Exception) {
            Log.e(TAG, "extractTokenFromXboxCookies error: ${e.message}")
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
        } catch (e: Exception) {
            Log.w(TAG, "parseRegions failed: ${e.message}")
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
            "br" to listOf("brazilsouth", "brazil", "br"),
            "pl" to listOf("poland", "pl", "westeurope", "northeurope")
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
