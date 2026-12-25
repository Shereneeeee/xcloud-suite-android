package com.xcloudsuite.app.bridge

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.FormBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class DeviceCodeAuthClient(
    private val scope: CoroutineScope,
    private val onEvent: (JSONObject) -> Unit
) {
    companion object {
        private const val CLIENT_ID = "00000000402b5328"
        private const val SCOPE = "XboxLive.signin offline_access"
        private const val DEVICE_CODE_URL = "https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode"
        private const val TOKEN_URL = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token"
        private const val XBL_AUTH_URL = "https://user.auth.xboxlive.com/user/authenticate"
        private const val XSTS_AUTH_URL = "https://xsts.auth.xboxlive.com/xsts/authorize"
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }

    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    private var pollJob: Job? = null

    fun startDeviceCodeFlow() {
        cancel()
        pollJob = scope.launch(Dispatchers.IO) {
            onEvent(JSONObject().put("event", "requesting").put("message", "Meminta kode verifikasi dari Microsoft..."))

            val reqBody = FormBody.Builder()
                .add("client_id", CLIENT_ID)
                .add("scope", SCOPE)
                .build()

            val dcJson = try {
                http.newCall(Request.Builder().url(DEVICE_CODE_URL).post(reqBody).build()).execute().use { resp ->
                    val txt = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) {
                        onEvent(JSONObject().put("event", "error").put("message", "Gagal meminta kode (HTTP ${resp.code}). Coba gunakan Login WebView atau Cookie JS Xbox."))
                        return@launch
                    }
                    JSONObject(txt)
                }
            } catch (e: Exception) {
                onEvent(JSONObject().put("event", "error").put("message", "Gangguan jaringan: ${e.message}"))
                return@launch
            }

            val deviceCode = dcJson.optString("device_code")
            val userCode = dcJson.optString("user_code")
            val verifyUri = dcJson.optString("verification_uri", "https://www.microsoft.com/link")
            val expiresIn = dcJson.optLong("expires_in", 900L)
            var intervalSec = dcJson.optLong("interval", 5L).coerceAtLeast(3L)

            if (deviceCode.isEmpty() || userCode.isEmpty()) {
                onEvent(JSONObject().put("event", "error").put("message", "Respons Microsoft tidak berisi user_code yang valid."))
                return@launch
            }

            val expiresAtMs = System.currentTimeMillis() + expiresIn * 1000L
            onEvent(JSONObject().apply {
                put("event", "code_ready")
                put("userCode", userCode)
                put("verificationUri", verifyUri)
                put("expiresAt", expiresAtMs)
                put("message", "Masukkan kode $userCode di $verifyUri")
            })

            while (isActive && System.currentTimeMillis() < expiresAtMs) {
                delay(intervalSec * 1000L)
                val pollBody = FormBody.Builder()
                    .add("grant_type", "urn:ietf:params:oauth:grant-type:device_code")
                    .add("client_id", CLIENT_ID)
                    .add("device_code", deviceCode)
                    .build()

                try {
                    http.newCall(Request.Builder().url(TOKEN_URL).post(pollBody).build()).execute().use { resp ->
                        val body = resp.body?.string().orEmpty()
                        val json = try { JSONObject(body) } catch (_: Exception) { JSONObject() }

                        if (resp.isSuccessful) {
                            val access = json.optString("access_token")
                            val refresh = json.optString("refresh_token")
                            val expIn = json.optLong("expires_in", 3600L)
                            val tokenExpMs = System.currentTimeMillis() + expIn * 1000L

                            onEvent(JSONObject().put("event", "verifying").put("message", "Memverifikasi profil Xbox Live..."))
                            val (gt, xuid) = fetchXboxProfile(access)

                            onEvent(JSONObject().apply {
                                put("event", "success")
                                put("accessToken", access)
                                put("refreshToken", refresh)
                                put("expiresAt", tokenExpMs)
                                put("gamertag", gt)
                                put("xuid", xuid)
                                put("message", if (gt.isNotEmpty()) "Login berhasil sebagai $gt!" else "Login Device Code berhasil!")
                            })
                            return@launch
                        }

                        when (json.optString("error")) {
                            "authorization_pending" -> onEvent(JSONObject().put("event", "polling").put("message", "Menunggu persetujuan di browser..."))
                            "slow_down" -> intervalSec += 3L
                            "expired_token" -> {
                                onEvent(JSONObject().put("event", "expired").put("message", "Kode kedaluwarsa. Silakan buat kode baru."))
                                return@launch
                            }
                            "authorization_declined" -> {
                                onEvent(JSONObject().put("event", "error").put("message", "Login ditolak di halaman Microsoft."))
                                return@launch
                            }
                            else -> {
                                onEvent(JSONObject().put("event", "error").put("message", json.optString("error_description", "Device Code Flow gagal.")))
                                return@launch
                            }
                        }
                    }
                } catch (_: Exception) {}
            }

            if (isActive) {
                onEvent(JSONObject().put("event", "expired").put("message", "Waktu verifikasi habis."))
            }
        }
    }

    fun cancel() {
        pollJob?.cancel()
        pollJob = null
    }

    private fun fetchXboxProfile(msAccess: String): Pair<String, String> {
        return try {
            val xblBody = JSONObject().apply {
                put("Properties", JSONObject().apply {
                    put("AuthMethod", "RPS")
                    put("SiteName", "user.auth.xboxlive.com")
                    put("RpsTicket", "d=$msAccess")
                })
                put("RelyingParty", "http://auth.xboxlive.com")
                put("TokenType", "JWT")
            }
            val userToken = http.newCall(
                Request.Builder().url(XBL_AUTH_URL).post(xblBody.toString().toRequestBody(JSON_MEDIA)).build()
            ).execute().use { r ->
                if (!r.isSuccessful) return Pair("", "")
                JSONObject(r.body?.string().orEmpty()).optString("Token")
            }
            if (userToken.isEmpty()) return Pair("", "")

            val xstsBody = JSONObject().apply {
                put("Properties", JSONObject().apply {
                    put("SandboxId", "RETAIL")
                    put("UserTokens", JSONArray().put(userToken))
                })
                put("RelyingParty", "http://xboxlive.com")
                put("TokenType", "JWT")
            }
            http.newCall(
                Request.Builder().url(XSTS_AUTH_URL).post(xstsBody.toString().toRequestBody(JSON_MEDIA)).build()
            ).execute().use { r ->
                if (!r.isSuccessful) return Pair("", "")
                val xui = JSONObject(r.body?.string().orEmpty())
                    .optJSONObject("DisplayClaims")?.optJSONArray("xui")?.optJSONObject(0)
                Pair(xui?.optString("gtg").orEmpty(), xui?.optString("xid").orEmpty())
            }
        } catch (_: Exception) {
            Pair("", "")
        }
    }
}
