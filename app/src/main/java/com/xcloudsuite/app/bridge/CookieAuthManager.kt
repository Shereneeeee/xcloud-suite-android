package com.xcloudsuite.app.bridge

import android.webkit.CookieManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class CookieAuthManager {

    data class ParsedCookie(
        val name: String,
        val value: String,
        val domain: String = ".xbox.com",
        val path: String = "/"
    )

    data class InjectResult(
        val ok: Boolean,
        val injectedCount: Int,
        val formatDetected: String,
        val verifiedAccess: Boolean,
        val message: String
    )

    private val authCookieKeys = listOf(
        "estsauth", "wlssc", "msaa", "rpssecauth", "xbl", "gstoken", "gs_token",
        "__host-gsa", "pprid", "mspauth", "mspprof", "anon", "nap", "xbox"
    )
    private val allowedDomains = listOf("xbox.com", "live.com", "microsoft.com", "microsoftonline.com")

    fun hasAuthenticatedCookies(): Boolean {
        return try {
            val cm = CookieManager.getInstance()
            val combined = listOf(
                cm.getCookie("https://www.xbox.com").orEmpty(),
                cm.getCookie("https://login.live.com").orEmpty(),
                cm.getCookie("https://xgpuweb.gssv-play-prod.xboxlive.com").orEmpty()
            ).joinToString("; ").lowercase()
            authCookieKeys.any { key -> combined.contains("$key=") }
        } catch (_: Exception) {
            false
        }
    }

    suspend fun injectAndVerify(rawInput: String): InjectResult = withContext(Dispatchers.IO) {
        val trimmed = rawInput.trim()
        if (trimmed.isEmpty()) {
            return@withContext InjectResult(
                false, 0, "Kosong", false,
                "Input cookie tidak boleh kosong. Tempel JSON export, cookie string, atau snippet document.cookie."
            )
        }

        val (format, cookies, err) = parseCookies(trimmed)
        if (err != null) {
            return@withContext InjectResult(false, 0, format, false, err)
        }
        if (cookies.isEmpty()) {
            return@withContext InjectResult(
                false, 0, format, false,
                "Format cookie tidak valid. Tidak ditemukan pasangan key=value yang sah."
            )
        }

        val relevant = cookies.any { c ->
            val dom = c.domain.lowercase()
            val name = c.name.lowercase()
            allowedDomains.any { dom.contains(it) } || authCookieKeys.any { name.contains(it) }
        }
        if (!relevant) {
            return@withContext InjectResult(
                false, 0, format, false,
                "Tidak terdeteksi cookie autentikasi Xbox/Microsoft/Live di input ini."
            )
        }

        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        var injected = 0
        for (c in cookies) {
            val dom = c.domain.trim().ifEmpty { ".xbox.com" }
            val hostUrl = "https://${dom.trimStart('.')}/"
            val cookieHeader = "${c.name}=${c.value}; Domain=$dom; Path=${c.path.ifEmpty { "/" }}; Secure"
            cm.setCookie(hostUrl, cookieHeader)
            injected++
        }
        cm.flush()

        val verified = verifyXboxPlayAccess(cm.getCookie("https://www.xbox.com").orEmpty())
        val msg = if (verified) {
            "$injected cookie berhasil diinjeksi ($format) dan akses xbox.com/play terverifikasi."
        } else {
            "$injected cookie berhasil diinjeksi ($format). Sesi akan diverifikasi ulang saat membuka game."
        }
        InjectResult(true, injected, format, verified, msg)
    }

    fun clearAllCookies() {
        try {
            val cm = CookieManager.getInstance()
            cm.removeAllCookies(null)
            cm.flush()
        } catch (_: Exception) {}
    }

    private fun parseCookies(raw: String): Triple<String, List<ParsedCookie>, String?> {
        // 1) JSON array
        if (raw.startsWith("[")) {
            return try {
                val arr = JSONArray(raw)
                val out = mutableListOf<ParsedCookie>()
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val name = o.optString("name").trim()
                    val value = o.optString("value")
                    if (name.isEmpty()) continue
                    val domain = o.optString("domain").ifEmpty { ".xbox.com" }
                    val path = o.optString("path").ifEmpty { "/" }
                    out.add(ParsedCookie(name, value, domain, path))
                }
                if (out.isEmpty()) {
                    Triple("JSON Array", emptyList(), "Array JSON valid tetapi tidak berisi properti 'name' dan 'value'.")
                } else {
                    Triple("JSON Cookie Export", out, null)
                }
            } catch (_: Exception) {
                Triple("JSON", emptyList(), "Struktur JSON tidak dikenali. Gunakan array cookie [{ \"name\": ..., \"value\": ..., \"domain\": ... }].")
            }
        }

        // 2) JS document.cookie / cookieStore snippet
        if (raw.contains("document.cookie") || raw.contains("cookieStore.set")) {
            val out = mutableListOf<ParsedCookie>()
            val docRegex = Regex("""document\.cookie\s*=\s*(["'`])([\s\S]*?)\1""")
            for (m in docRegex.findAll(raw)) {
                val body = m.groupValues[2]
                val first = body.split(";").firstOrNull()?.trim().orEmpty()
                val kv = first.split("=", limit = 2)
                if (kv.size == 2 && kv[0].isNotBlank()) {
                    val domMatch = Regex("""domain\s*=\s*([^;\s]+)""", RegexOption.IGNORE_CASE).find(body)
                    val domain = domMatch?.groupValues?.get(1) ?: ".xbox.com"
                    out.add(ParsedCookie(kv[0].trim(), kv[1].trim(), domain))
                }
            }
            val csRegex = Regex("""cookieStore\.set\s*\(\s*["'`]([^"'`]+)["'`]\s*,\s*["'`]([^"'`]*)["'`]\s*\)""")
            for (m in csRegex.findAll(raw)) {
                out.add(ParsedCookie(m.groupValues[1].trim(), m.groupValues[2].trim(), ".xbox.com"))
            }
            return Triple("JavaScript Cookie Snippet", out, null)
        }

        // 3) Header Cookie String
        val cleaned = raw.replace(Regex("""^cookie\s*:\s*""", RegexOption.IGNORE_CASE), "")
        val out = mutableListOf<ParsedCookie>()
        for (part in cleaned.split(";")) {
            val kv = part.trim().split("=", limit = 2)
            if (kv.size == 2 && kv[0].isNotBlank() && kv[1].isNotBlank()) {
                out.add(ParsedCookie(kv[0].trim(), kv[1].trim(), ".xbox.com"))
            }
        }
        return Triple("Header Cookie String", out, null)
    }

    private fun verifyXboxPlayAccess(cookieHeader: String): Boolean {
        if (cookieHeader.isBlank()) return false
        return try {
            val conn = (URL("https://www.xbox.com/en-US/play").openConnection() as HttpURLConnection).apply {
                requestMethod = "HEAD"
                connectTimeout = 8000
                readTimeout = 8000
                instanceFollowRedirects = true
                setRequestProperty("Cookie", cookieHeader)
                setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36")
            }
            val code = conn.responseCode
            conn.disconnect()
            code in 200..399
        } catch (_: Exception) {
            false
        }
    }
}
