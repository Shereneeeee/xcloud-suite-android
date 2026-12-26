package com.xcloudsuite.app.bridge

import android.util.Log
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
import java.util.concurrent.atomic.AtomicLong

/**
 * Microsoft OAuth Device Code Flow untuk akun personal Microsoft / Xbox Cloud Gaming.
 *
 * Root cause sebelumnya:
 * - Memakai client_id legacy `00000000402b5328` di endpoint Azure AD v2.0 (`/consumers/oauth2/v2.0/devicecode`),
 *   yang menolak permintaan Device Code Flow (`invalid_client` / `unauthorized_client`).
 * - Menggunakan client_id publik Xbox `1f907974-e22b-4810-a9de-d9647380c97e` + scope
 *   `XboxLive.signin openid profile offline_access`.
 */
class DeviceCodeAuthClient(
    private val scope: CoroutineScope,
    private val onEvent: (JSONObject) -> Unit
) {
    companion object {
        private const val TAG = "xCS-DeviceCode"
        const val CLIENT_ID = "1f907974-e22b-4810-a9de-d9647380c97e"
        const val SCOPE = "XboxLive.signin openid profile offline_access"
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
    private val activeRunId = AtomicLong(0L)

    fun startDeviceCodeFlow() {
        cancel()
        val runId = activeRunId.incrementAndGet()
        pollJob = scope.launch(Dispatchers.IO) {
            fun emitIfCurrent(json: JSONObject) {
                if (activeRunId.get() == runId && isActive) {
                    onEvent(json)
                }
            }

            emitIfCurrent(
                JSONObject()
                    .put("event", "requesting")
                    .put("stage", "DeviceCode")
                    .put("message", "Meminta kode verifikasi dari Microsoft...")
            )

            val reqBody = FormBody.Builder()
                .add("client_id", CLIENT_ID)
                .add("scope", SCOPE)
                .build()

            val dcJson = try {
                val req = Request.Builder()
                    .url(DEVICE_CODE_URL)
                    .post(reqBody)
                    .addHeader("Accept", "application/json")
                    .build()
                http.newCall(req).execute().use { resp ->
                    val txt = resp.body?.string().orEmpty()
                    val parsed = try { JSONObject(txt) } catch (_: Exception) { JSONObject() }
                    if (!resp.isSuccessful) {
                        val err = parsed.optString("error", "http_${resp.code}")
                        val desc = parsed.optString("error_description", txt.take(200)).replace("\r", " ").replace("\n", " ")
                        val diag = "stage=DeviceCode http=${resp.code} error=$err desc=${desc.take(180)}"
                        Log.e(TAG, diag)
                        emitIfCurrent(
                            JSONObject()
                                .put("event", "error")
                                .put("stage", "DeviceCode")
                                .put("httpStatus", resp.code)
                                .put("errorCode", err)
                                .put("diagnosticLog", diag)
                                .put("message", "Gagal meminta kode verifikasi (HTTP ${resp.code} · $err): ${desc.take(160)}")
                        )
                        return@launch
                    }
                    parsed
                }
            } catch (e: Exception) {
                val diag = "stage=DeviceCode error=network detail=${e.message}"
                Log.e(TAG, diag, e)
                emitIfCurrent(
                    JSONObject()
                        .put("event", "error")
                        .put("stage", "DeviceCode")
                        .put("diagnosticLog", diag)
                        .put("message", "Gangguan jaringan saat meminta kode: ${e.message}")
                )
                return@launch
            }

            val deviceCode = dcJson.optString("device_code")
            val userCode = dcJson.optString("user_code")
            val verifyUri = dcJson.optString("verification_uri").ifBlank { "https://www.microsoft.com/link" }
            val expiresIn = dcJson.optLong("expires_in", 900L)
            var intervalSec = dcJson.optLong("interval", 5L).coerceAtLeast(3L)

            if (deviceCode.isEmpty() || userCode.isEmpty()) {
                val diag = "stage=DeviceCode error=missing_fields keys=${dcJson.names()}"
                Log.e(TAG, diag)
                emitIfCurrent(
                    JSONObject()
                        .put("event", "error")
                        .put("stage", "DeviceCode")
                        .put("diagnosticLog", diag)
                        .put("message", "Respons Microsoft tidak berisi user_code / device_code yang valid.")
                )
                return@launch
            }

            val expiresAtMs = System.currentTimeMillis() + expiresIn * 1000L
            Log.i(TAG, "Device code ready: uri=$verifyUri expiresIn=${expiresIn}s interval=${intervalSec}s")
            emitIfCurrent(JSONObject().apply {
                put("event", "code_ready")
                put("stage", "TokenPoll")
                put("userCode", userCode)
                put("verificationUri", verifyUri)
                put("expiresAt", expiresAtMs)
                put("intervalSec", intervalSec)
                put("message", "Masukkan kode $userCode di $verifyUri")
            })

            var consecutiveNetErrors = 0
            while (isActive && activeRunId.get() == runId && System.currentTimeMillis() < expiresAtMs) {
                delay(intervalSec * 1000L)
                if (!isActive || activeRunId.get() != runId) return@launch

                val pollBody = FormBody.Builder()
                    .add("grant_type", "urn:ietf:params:oauth:grant-type:device_code")
                    .add("client_id", CLIENT_ID)
                    .add("device_code", deviceCode)
                    .build()

                try {
                    http.newCall(
                        Request.Builder()
                            .url(TOKEN_URL)
                            .post(pollBody)
                            .addHeader("Accept", "application/json")
                            .build()
                    ).execute().use { resp ->
                        consecutiveNetErrors = 0
                        val body = resp.body?.string().orEmpty()
                        val json = try { JSONObject(body) } catch (_: Exception) { JSONObject() }

                        if (resp.isSuccessful) {
                            val access = json.optString("access_token")
                            val refresh = json.optString("refresh_token")
                            val expIn = json.optLong("expires_in", 3600L)
                            val tokenExpMs = System.currentTimeMillis() + expIn * 1000L

                            if (access.isEmpty()) {
                                val diag = "stage=TokenPoll http=${resp.code} error=empty_access_token"
                                Log.e(TAG, diag)
                                emitIfCurrent(
                                    JSONObject()
                                        .put("event", "error")
                                        .put("stage", "TokenPoll")
                                        .put("diagnosticLog", diag)
                                        .put("message", "Token Microsoft kosong setelah persetujuan.")
                                )
                                return@launch
                            }

                            emitIfCurrent(
                                JSONObject()
                                    .put("event", "verifying")
                                    .put("stage", "XBL")
                                    .put("message", "Persetujuan diterima! Menukar token Xbox Live...")
                            )

                            val profile = fetchXboxProfile(access)
                            if (!profile.ok) {
                                Log.w(TAG, "Profile verification failed (${profile.diagnosticLog})")
                                // Jangan gagal diam-diam bila XBL/XSTS menolak: tampilkan penyebab nyata
                                if (profile.stage == "XSTS" && profile.xErr != 0L) {
                                    emitIfCurrent(
                                        JSONObject()
                                            .put("event", "error")
                                            .put("stage", profile.stage)
                                            .put("httpStatus", profile.httpStatus)
                                            .put("xErr", profile.xErr)
                                            .put("diagnosticLog", profile.diagnosticLog)
                                            .put("message", profile.message)
                                    )
                                    return@launch
                                }
                            }

                            emitIfCurrent(JSONObject().apply {
                                put("event", "success")
                                put("stage", if (profile.ok) "GSSV" else profile.stage)
                                put("clientId", CLIENT_ID)
                                put("authSource", "device_code")
                                put("accessToken", access)
                                put("refreshToken", refresh)
                                put("expiresAt", tokenExpMs)
                                put("gamertag", profile.gamertag)
                                put("xuid", profile.xuid)
                                put("profileNote", if (profile.ok) "" else profile.message)
                                put("diagnosticLog", profile.diagnosticLog)
                                put(
                                    "message",
                                    if (profile.gamertag.isNotEmpty()) {
                                        "Login berhasil sebagai ${profile.gamertag}! Mengambil sesi xCloud..."
                                    } else {
                                        "Token Microsoft diterima! Melanjutkan otorisasi xCloud..."
                                    }
                                )
                            })
                            return@launch
                        }

                        val errCode = json.optString("error", "http_${resp.code}")
                        val errDesc = json.optString("error_description", "").replace("\r", " ").replace("\n", " ")
                        when (errCode) {
                            "authorization_pending" -> {
                                emitIfCurrent(
                                    JSONObject()
                                        .put("event", "polling")
                                        .put("stage", "TokenPoll")
                                        .put("message", "Menunggu persetujuan di $verifyUri...")
                                )
                            }
                            "slow_down" -> {
                                intervalSec = (intervalSec + 5L).coerceAtMost(30L)
                                Log.i(TAG, "OAuth slow_down received, interval increased to ${intervalSec}s")
                            }
                            "expired_token" -> {
                                val diag = "stage=TokenPoll http=${resp.code} error=expired_token"
                                Log.w(TAG, diag)
                                emitIfCurrent(
                                    JSONObject()
                                        .put("event", "expired")
                                        .put("stage", "TokenPoll")
                                        .put("diagnosticLog", diag)
                                        .put("message", "Kode kedaluwarsa. Silakan buat kode baru.")
                                )
                                return@launch
                            }
                            "authorization_declined" -> {
                                val diag = "stage=TokenPoll http=${resp.code} error=authorization_declined"
                                Log.w(TAG, diag)
                                emitIfCurrent(
                                    JSONObject()
                                        .put("event", "error")
                                        .put("stage", "TokenPoll")
                                        .put("diagnosticLog", diag)
                                        .put("message", "Login ditolak di halaman Microsoft.")
                                )
                                return@launch
                            }
                            "bad_verification_code" -> {
                                val diag = "stage=TokenPoll http=${resp.code} error=bad_verification_code"
                                Log.w(TAG, diag)
                                emitIfCurrent(
                                    JSONObject()
                                        .put("event", "error")
                                        .put("stage", "TokenPoll")
                                        .put("diagnosticLog", diag)
                                        .put("message", "Kode verifikasi tidak valid atau sudah dipakai. Buat kode baru.")
                                )
                                return@launch
                            }
                            else -> {
                                val diag = "stage=TokenPoll http=${resp.code} error=$errCode desc=${errDesc.take(180)}"
                                Log.e(TAG, diag)
                                emitIfCurrent(
                                    JSONObject()
                                        .put("event", "error")
                                        .put("stage", "TokenPoll")
                                        .put("httpStatus", resp.code)
                                        .put("errorCode", errCode)
                                        .put("diagnosticLog", diag)
                                        .put("message", "Device Code gagal ($errCode): ${errDesc.ifEmpty { "HTTP ${resp.code}" }.take(180)}")
                                )
                                return@launch
                            }
                        }
                    }
                } catch (e: Exception) {
                    consecutiveNetErrors++
                    Log.w(TAG, "Polling error #$consecutiveNetErrors: ${e.message}")
                    if (consecutiveNetErrors >= 4) {
                        emitIfCurrent(
                            JSONObject()
                                .put("event", "polling")
                                .put("stage", "TokenPoll")
                                .put("message", "Koneksi tidak stabil saat polling (${e.message?.take(60)}). Mencoba ulang...")
                        )
                    }
                }
            }

            if (isActive && activeRunId.get() == runId) {
                emitIfCurrent(
                    JSONObject()
                        .put("event", "expired")
                        .put("stage", "TokenPoll")
                        .put("diagnosticLog", "stage=TokenPoll error=timeout")
                        .put("message", "Waktu verifikasi habis. Silakan buat kode baru.")
                )
            }
        }
    }

    fun cancel() {
        activeRunId.incrementAndGet()
        pollJob?.cancel()
        pollJob = null
    }

    private data class ProfileResult(
        val ok: Boolean,
        val stage: String,
        val gamertag: String = "",
        val xuid: String = "",
        val httpStatus: Int = 0,
        val xErr: Long = 0L,
        val message: String = "",
        val diagnosticLog: String = ""
    )

    private fun fetchXboxProfile(msAccess: String): ProfileResult {
        val prefixes = listOf("d=", "t=")
        var userToken = ""
        var lastXblCode = 0
        var lastXblErr = ""
        for (prefix in prefixes) {
            try {
                val xblBody = JSONObject().apply {
                    put("Properties", JSONObject().apply {
                        put("AuthMethod", "RPS")
                        put("SiteName", "user.auth.xboxlive.com")
                        put("RpsTicket", "$prefix$msAccess")
                    })
                    put("RelyingParty", "http://auth.xboxlive.com")
                    put("TokenType", "JWT")
                }
                val req = Request.Builder()
                    .url(XBL_AUTH_URL)
                    .post(xblBody.toString().toRequestBody(JSON_MEDIA))
                    .addHeader("Accept", "application/json")
                    .addHeader("x-xbl-contract-version", "1")
                    .build()
                http.newCall(req).execute().use { r ->
                    lastXblCode = r.code
                    val txt = r.body?.string().orEmpty()
                    if (r.isSuccessful) {
                        userToken = JSONObject(txt).optString("Token")
                    } else {
                        lastXblErr = txt.take(140)
                        Log.w(TAG, "XBL auth failed prefix=$prefix http=${r.code}")
                    }
                }
                if (userToken.isNotEmpty()) break
            } catch (e: Exception) {
                lastXblErr = e.message.orEmpty()
                Log.e(TAG, "XBL auth exception prefix=$prefix: ${e.message}")
            }
        }
        if (userToken.isEmpty()) {
            return ProfileResult(
                ok = false, stage = "XBL", httpStatus = lastXblCode,
                message = "Gagal autentikasi Xbox Live (HTTP $lastXblCode).",
                diagnosticLog = "stage=XBL http=$lastXblCode err=${lastXblErr.take(100)}"
            )
        }

        return try {
            val xstsBody = JSONObject().apply {
                put("Properties", JSONObject().apply {
                    put("SandboxId", "RETAIL")
                    put("UserTokens", JSONArray().put(userToken))
                })
                put("RelyingParty", "http://xboxlive.com")
                put("TokenType", "JWT")
            }
            val req = Request.Builder()
                .url(XSTS_AUTH_URL)
                .post(xstsBody.toString().toRequestBody(JSON_MEDIA))
                .addHeader("Accept", "application/json")
                .addHeader("x-xbl-contract-version", "1")
                .build()
            http.newCall(req).execute().use { r ->
                val txt = r.body?.string().orEmpty()
                val json = try { JSONObject(txt) } catch (_: Exception) { JSONObject() }
                if (!r.isSuccessful) {
                    val xErr = json.optLong("XErr", 0L)
                    val msg = when (xErr) {
                        2148916233L -> "Akun Microsoft ini belum memiliki profil Xbox. Buat Gamertag terlebih dahulu di xbox.com."
                        2148916235L -> "Xbox Live belum tersedia di region akun ini (XErr 2148916235)."
                        2148916236L, 2148916237L -> "Akun memerlukan verifikasi usia dewasa."
                        2148916238L -> "Akun anak memerlukan persetujuan keluarga Microsoft."
                        2148916227L -> "Akun Xbox sedang ditangguhkan (suspended)."
                        else -> "Otorisasi profil XSTS gagal (HTTP ${r.code}${if (xErr != 0L) ", XErr $xErr" else ""})."
                    }
                    return ProfileResult(
                        ok = false, stage = "XSTS", httpStatus = r.code, xErr = xErr,
                        message = msg, diagnosticLog = "stage=XSTS http=${r.code} xErr=$xErr"
                    )
                }
                val xui = json.optJSONObject("DisplayClaims")?.optJSONArray("xui")?.optJSONObject(0)
                val gt = xui?.optString("gtg").orEmpty()
                val xid = xui?.optString("xid").orEmpty()
                ProfileResult(
                    ok = true, stage = "XSTS", gamertag = gt, xuid = xid,
                    httpStatus = r.code, diagnosticLog = "stage=XSTS ok=true gamertag_present=${gt.isNotEmpty()}"
                )
            }
        } catch (e: Exception) {
            Log.e(TAG, "XSTS profile exception: ${e.message}", e)
            ProfileResult(
                ok = false, stage = "XSTS",
                message = "Gangguan saat mengambil profil Xbox: ${e.message}",
                diagnosticLog = "stage=XSTS error=${e.message}"
            )
        }
    }
}
