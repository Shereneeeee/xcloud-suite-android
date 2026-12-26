package com.xcloudsuite.app.streaming

import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import com.xcloudsuite.app.bridge.DnrRuleInterceptor
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Mengelola siklus hidup sesi Direct xCloud REST API:
 * - POST   {baseUrl}/v5/sessions/cloud/play
 * - GET    {baseUrl}/v5/sessions/cloud/{sessionId}/state (polling antrean & provisioning)
 * - POST/GET .../sdp (negosiasi SDP Offer/Answer)
 * - POST/GET .../ice (negosiasi ICE candidates)
 * - DELETE {baseUrl}/v5/sessions/cloud/{sessionId} (bersihkan sesi di server Microsoft)
 */
class XCloudSessionManager(
    private val baseUrl: String,
    private val gsToken: String,
    private val bypassConfig: DnrRuleInterceptor.BypassConfig? = null
) {

    data class SessionStateUpdate(
        val state: String,
        val message: String,
        val waitTimeSec: Int = 0,
        val isReady: Boolean = false,
        val isFailed: Boolean = false,
        val errorDetail: String = ""
    )

    companion object {
        private const val TAG = "xCS-Session"
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }

    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    @Volatile
    var sessionId: String = ""
        private set

    private val normalizedBase: String
        get() = baseUrl.trimEnd('/')

    private fun Request.Builder.withAuth(): Request.Builder {
        addHeader("Authorization", "Bearer $gsToken")
            .addHeader("Accept", "application/json")
            .addHeader("Cache-Control", "no-store, must-revalidate, no-cache")
            .addHeader("x-gssv-client", "XboxComBrowser")
            .addHeader("Origin", "https://www.xbox.com")
            .addHeader("Referer", "https://www.xbox.com/")
            .addHeader(
                "X-MS-Device-Info",
                """{"appInfo":{"env":{"clientAppId":"www.xbox.com","clientAppType":"browser","clientAppVersion":"21.0.25","clientSdkVersion":"8.5.3","httpEnvironment":"prod","sdkInstallId":""}},"dev":{"hw":{"make":"Microsoft","model":"unknown","sdktype":"web"},"os":{"name":"windows","ver":"22631.2715","platform":"desktop"},"displayInfo":{"dimensions":{"widthInPixels":1920,"heightInPixels":1080},"pixelDensity":{"dpiX":2,"dpiY":2}}}}"""
            )
        val bp = bypassConfig
        if (bp != null) {
            addHeader("User-Agent", bp.uaProfile.userAgent)
            addHeader("Accept-Language", DnrRuleInterceptor.resolveAcceptLanguage(bp.regionPreset))
            if (bp.uaActive) {
                addHeader("sec-ch-ua-mobile", bp.uaProfile.secChUaMobile)
                addHeader("sec-ch-ua-platform", bp.uaProfile.secChUaPlatform)
                bp.uaProfile.secChUa?.let { addHeader("sec-ch-ua", it) }
            }
            if (bp.effectiveIp.isNotEmpty()) {
                addHeader("X-Forwarded-For", bp.effectiveIp)
            }
        }
        return this
    }

    /**
     * 1) Inisiasi sesi play di server xCloud.
     */
    suspend fun startPlaySession(
        titleId: String,
        targetResolution: String = "1080p",
        locale: String = "en-US",
        osProfile: String = "windows"
    ): Result<String> = withContext(Dispatchers.IO) {
        try {
            val tzOffset = -TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000
            val payload = JSONObject().apply {
                put("titleId", titleId)
                put("systemUpdateGroup", "")
                put("clientSessionId", UUID.randomUUID().toString())
                put("settings", JSONObject().apply {
                    put("nanoVersion", "V3;WebrtcTransport.dll")
                    put("enableTextToSpeech", false)
                    put("highContrast", 0)
                    put("locale", locale)
                    put("useIceConnection", false)
                    put("timezoneOffsetMinutes", tzOffset)
                    put("sdkType", "web")
                    put("osName", if (targetResolution == "1080p") "windows" else osProfile)
                })
            }

            val url = "$normalizedBase/v5/sessions/cloud/play"
            val req = Request.Builder()
                .url(url)
                .withAuth()
                .post(payload.toString().toRequestBody(JSON_MEDIA))
                .build()

            http.newCall(req).execute().use { resp ->
                val text = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    val errMsg = parseErrorMessage(text, resp.code)
                    return@withContext Result.failure(IllegalStateException(errMsg))
                }
                val json = JSONObject(text)
                val path = json.optString("sessionPath")
                val id = json.optString("sessionId")
                    .ifEmpty { path.substringAfterLast("/").trim() }
                if (id.isEmpty()) {
                    return@withContext Result.failure(IllegalStateException("Respons sesi xCloud tidak menyertakan sessionId."))
                }
                sessionId = id
                Log.i(TAG, "Started xCloud session id=$sessionId for title=$titleId")
                Result.success(id)
            }
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Gagal memulai sesi xCloud: ${e.message}"))
        }
    }

    /**
     * 2) Polling status sesi setiap 1.5 detik sampai Provisioned / ReadyToConnect.
     */
    suspend fun pollUntilReady(
        maxWaitSec: Int = 180,
        onUpdate: (SessionStateUpdate) -> Unit
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        if (sessionId.isEmpty()) {
            return@withContext Result.failure(IllegalStateException("Session ID kosong."))
        }

        val url = "$normalizedBase/v5/sessions/cloud/$sessionId/state"
        val deadline = System.currentTimeMillis() + (maxWaitSec * 1000L)

        while (System.currentTimeMillis() < deadline) {
            try {
                val req = Request.Builder().url(url).withAuth().get().build()
                val update = http.newCall(req).execute().use { resp ->
                    val text = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) {
                        val msg = parseErrorMessage(text, resp.code)
                        SessionStateUpdate(
                            state = "Failed",
                            message = msg,
                            isFailed = true,
                            errorDetail = msg
                        )
                    } else {
                        val json = JSONObject(text)
                        val state = json.optString("state", "Unknown")
                        val waitSec = json.optJSONObject("waitingTimes")?.optInt("estimatedTotalWaitTimeInSeconds", 0)
                            ?: json.optInt("estimatedTotalWaitTimeInSeconds", 0)
                        val errDetails = json.optJSONObject("errorDetails")
                        val errCode = errDetails?.optString("code", "").orEmpty()
                        val errMsg = errDetails?.optString("message", "").orEmpty()

                        when (state) {
                            "WaitingForResources", "Queued" -> SessionStateUpdate(
                                state = state,
                                message = if (waitSec > 0) "Dalam antrean server (estimasi ~${waitSec} dtk)..." else "Menunggu slot mesin cloud tersedia...",
                                waitTimeSec = waitSec
                            )
                            "Provisioning" -> SessionStateUpdate(
                                state = state,
                                message = "Menyiapkan mesin cloud..."
                            )
                            "Provisioned", "ReadyToConnect" -> SessionStateUpdate(
                                state = state,
                                message = "Mesin siap! Menghubungkan WebRTC...",
                                isReady = true
                            )
                            "Failed" -> SessionStateUpdate(
                                state = state,
                                message = "Gagal menyiapkan game cloud",
                                isFailed = true,
                                errorDetail = errMsg.ifEmpty { if (errCode.isNotEmpty()) "Kode error Xbox: $errCode" else "Server penuh atau sesi ditolak." }
                            )
                            else -> SessionStateUpdate(
                                state = state,
                                message = "Status sesi: $state..."
                            )
                        }
                    }
                }

                onUpdate(update)
                if (update.isReady) return@withContext Result.success(true)
                if (update.isFailed) return@withContext Result.failure(IllegalStateException(update.errorDetail.ifEmpty { update.message }))
            } catch (e: Exception) {
                Log.w(TAG, "State poll retry after error: ${e.message}")
            }
            delay(1500L)
        }

        Result.failure(IllegalStateException("Waktu tunggu antrean habis (${maxWaitSec} detik). Coba beberapa saat lagi."))
    }

    /**
     * 3) Kirim SDP Offer & polling SDP Answer.
     */
    suspend fun exchangeSdpOffer(sdpOffer: String): Result<String> = withContext(Dispatchers.IO) {
        if (sessionId.isEmpty()) return@withContext Result.failure(IllegalStateException("Session ID kosong."))

        val sdpUrl = "$normalizedBase/v5/sessions/cloud/$sessionId/sdp"
        try {
            val payload = JSONObject().apply {
                put("messageType", "offer")
                put("sdp", sdpOffer)
                put("configuration", JSONObject().apply {
                    put("chatConfiguration", JSONObject().apply {
                        put("bytesPerSample", 2)
                        put("expectedClipDurationMs", 100)
                        put("format", JSONObject().apply {
                            put("codec", "opus")
                            put("container", "webm")
                        })
                        put("numChannels", 1)
                        put("sampleFrequencyHz", 24000)
                    })
                    put("chat", JSONObject().put("minVersion", 1).put("maxVersion", 1))
                    put("control", JSONObject().put("minVersion", 1).put("maxVersion", 3))
                    put("input", JSONObject().apply {
                        put("minVersion", 1)
                        put("maxVersion", 8)
                    })
                    put("message", JSONObject().put("minVersion", 1).put("maxVersion", 1))
                })
            }

            val postReq = Request.Builder()
                .url(sdpUrl)
                .withAuth()
                .post(payload.toString().toRequestBody(JSON_MEDIA))
                .build()

            http.newCall(postReq).execute().use { resp ->
                if (!resp.isSuccessful && resp.code != 202) {
                    return@withContext Result.failure(IllegalStateException("Gagal mengirim SDP Offer (HTTP ${resp.code})."))
                }
            }

            // Polling GET .../sdp hingga SDP Answer diterima
            repeat(25) {
                delay(700L)
                val getReq = Request.Builder().url(sdpUrl).withAuth().get().build()
                http.newCall(getReq).execute().use { resp ->
                    if (resp.code == 204) return@use
                    val text = resp.body?.string().orEmpty()
                    if (resp.isSuccessful && text.isNotBlank()) {
                        val json = JSONObject(text)
                        val rawEx = json.opt("exchangeResponse")
                        val answerObj = when (rawEx) {
                            is JSONObject -> rawEx
                            is String -> try { JSONObject(rawEx) } catch (_: Exception) { json }
                            else -> json
                        }
                        val answerSdp = answerObj.optString("sdp", "")
                        if (answerSdp.isNotEmpty()) {
                            return@withContext Result.success(answerSdp)
                        }
                    }
                }
            }
            Result.failure(IllegalStateException("Timeout menunggu SDP Answer dari server Xbox Cloud."))
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Negosiasi SDP gagal: ${e.message}"))
        }
    }

    /**
     * 4) Kirim ICE Candidates lokal & ambil ICE Candidates dari server.
     */
    suspend fun sendIceCandidates(candidates: JSONArray): Result<Boolean> = withContext(Dispatchers.IO) {
        if (sessionId.isEmpty() || candidates.length() == 0) return@withContext Result.success(true)
        val iceUrl = "$normalizedBase/v5/sessions/cloud/$sessionId/ice"
        return@withContext try {
            val payload = JSONObject().put("candidates", candidates)
            val req = Request.Builder()
                .url(iceUrl)
                .withAuth()
                .post(payload.toString().toRequestBody(JSON_MEDIA))
                .build()
            http.newCall(req).execute().use { resp ->
                Result.success(resp.isSuccessful || resp.code == 202)
            }
        } catch (e: Exception) {
            Log.w(TAG, "sendIceCandidates error: ${e.message}")
            Result.failure(e)
        }
    }

    suspend fun fetchRemoteIceCandidates(): Result<JSONArray> = withContext(Dispatchers.IO) {
        if (sessionId.isEmpty()) return@withContext Result.success(JSONArray())
        val iceUrl = "$normalizedBase/v5/sessions/cloud/$sessionId/ice"
        return@withContext try {
            repeat(15) {
                val req = Request.Builder().url(iceUrl).withAuth().get().build()
                http.newCall(req).execute().use { resp ->
                    if (resp.code == 204) return@use
                    val text = resp.body?.string().orEmpty()
                    if (resp.isSuccessful && text.isNotBlank()) {
                        val json = JSONObject(text)
                        val rawEx = json.opt("exchangeResponse")
                        val arr = when (rawEx) {
                            is JSONArray -> rawEx
                            is String -> try { JSONArray(rawEx) } catch (_: Exception) { null }
                            else -> json.optJSONArray("candidates")
                        }
                        if (arr != null && arr.length() > 0) {
                            return@withContext Result.success(arr)
                        }
                    }
                }
                delay(600L)
            }
            Result.success(JSONArray())
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * 5) Tutup sesi secara bersih di server Microsoft agar blade cloud langsung dilepas.
     */
    suspend fun terminateSession() = withContext(Dispatchers.IO) {
        val id = sessionId
        if (id.isEmpty()) return@withContext
        sessionId = ""
        try {
            val req = Request.Builder()
                .url("$normalizedBase/v5/sessions/cloud/$id")
                .withAuth()
                .delete()
                .build()
            http.newCall(req).execute().close()
            Log.i(TAG, "Terminated xCloud session id=$id")
        } catch (e: Exception) {
            Log.w(TAG, "terminateSession failed: ${e.message}")
        }
    }

    private fun parseErrorMessage(body: String, code: Int): String {
        val detail = try {
            val j = JSONObject(body)
            j.optString("message").ifEmpty { j.optString("error") }
        } catch (_: Exception) {
            ""
        }
        return when (code) {
            401, 403 -> "Sesi xCloud ditolak (HTTP $code). Token habis atau akun belum berlangganan Game Pass Ultimate."
            404 -> "Game/titleId tidak ditemukan di region server ini (HTTP 404)."
            409 -> "Anda masih memiliki sesi game aktif di perangkat lain (HTTP 409). Tunggu beberapa detik lalu coba lagi."
            429 -> "Terlalu banyak permintaan ke server Xbox (HTTP 429). Tunggu sebentar."
            503 -> "Server Xbox Cloud sedang penuh/maintenance (HTTP 503)."
            else -> if (detail.isNotBlank()) "Error xCloud ($code): $detail" else "Gagal menghubungi sesi xCloud (HTTP $code)."
        }
    }
}
