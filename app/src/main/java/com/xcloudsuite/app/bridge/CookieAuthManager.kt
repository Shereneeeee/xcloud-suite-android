package com.xcloudsuite.app.bridge

import android.util.Log
import android.webkit.CookieManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Manager multi-format Cookie JS Xbox:
 * 1) JSON export (array Cookie-Editor / EditThisCookie atau object {"cookies":[...]})
 * 2) Header Cookie string (`Cookie: a=1==; b=2`)
 * 3) Snippet JavaScript (`document.cookie = ...` / `cookieStore.set(...)`)
 *
 * TIDAK PERNAH mencatat nilai cookie mentah ke log atau pesan UI.
 */
class CookieAuthManager {

    companion object {
        private const val TAG = "xCS-CookieAuth"

        private val AUTH_COOKIE_KEYS = listOf(
            "estsauth", "estsauthpersistent", "wlssc", "msaa", "rpssecauth",
            "xbl", "gstoken", "gs_token", "__host-gsa", "pprid", "mspauth",
            "mspprof", "anon", "nap", "xbox", "msrpcc", "x-ms-auth"
        )
        private val STRONG_AUTH_KEYS = listOf(
            "estsauth", "estsauthpersistent", "wlssc", "msaa", "rpssecauth",
            "gstoken", "gs_token", "xbl_token", "mspauth"
        )
        private val ALLOWED_DOMAINS = listOf(
            "xbox.com", "live.com", "microsoft.com", "microsoftonline.com", "xboxlive.com"
        )
    }

    data class ParsedCookie(
        val name: String,
        val value: String,
        val domain: String = ".xbox.com",
        val path: String = "/",
        val secure: Boolean = true,
        val httpOnly: Boolean = false,
        val sameSite: String = "",
        val expiresAtSec: Long? = null
    )

    data class InjectResult(
        val ok: Boolean,
        val stage: String,
        val parsedCount: Int,
        val injectedCount: Int,
        val expiredSkipped: Int,
        val formatDetected: String,
        val domainsApplied: List<String>,
        val matchedAuthNames: List<String>,
        val verifiedAccess: Boolean,
        val httpStatus: Int,
        val hasDirectTokenCookie: Boolean,
        val message: String,
        val diagnosticLog: String
    )

    fun hasAuthenticatedCookies(): Boolean {
        return try {
            val cm = CookieManager.getInstance()
            val combined = listOf(
                cm.getCookie("https://www.xbox.com").orEmpty(),
                cm.getCookie("https://login.live.com").orEmpty(),
                cm.getCookie("https://login.microsoftonline.com").orEmpty(),
                cm.getCookie("https://xgpuweb.gssv-play-prod.xboxlive.com").orEmpty()
            ).joinToString("; ").lowercase()
            STRONG_AUTH_KEYS.any { key -> combined.contains("$key=") } ||
                AUTH_COOKIE_KEYS.any { key -> combined.contains("$key=") }
        } catch (e: Exception) {
            Log.e(TAG, "hasAuthenticatedCookies error: ${e.message}")
            false
        }
    }

    fun hasDirectStreamTokenInCookies(): Boolean {
        return try {
            val cm = CookieManager.getInstance()
            val combined = listOf(
                cm.getCookie("https://www.xbox.com").orEmpty(),
                cm.getCookie("https://login.live.com").orEmpty(),
                cm.getCookie("https://xgpuweb.gssv-play-prod.xboxlive.com").orEmpty()
            ).joinToString("; ")
            val tokenNames = setOf("gstoken", "gs_token", "xbl_token", "access_token", "rpssecauth")
            combined.split(";").any { part ->
                val kv = part.trim().split("=", limit = 2)
                kv.size == 2 && kv[0].trim().lowercase() in tokenNames && kv[1].trim().length > 32
            }
        } catch (e: Exception) {
            Log.w(TAG, "hasDirectStreamTokenInCookies error: ${e.message}")
            false
        }
    }

    suspend fun injectAndVerify(rawInput: String): InjectResult = withContext(Dispatchers.IO) {
        val cleanedInput = rawInput.removePrefix("\uFEFF").trim()
        if (cleanedInput.isEmpty()) {
            return@withContext InjectResult(
                ok = false, stage = "CookieParse", parsedCount = 0, injectedCount = 0,
                expiredSkipped = 0, formatDetected = "Kosong", domainsApplied = emptyList(),
                matchedAuthNames = emptyList(), verifiedAccess = false, httpStatus = 0,
                hasDirectTokenCookie = false,
                message = "Input cookie tidak boleh kosong. Tempel JSON export, Cookie header string, atau snippet document.cookie.",
                diagnosticLog = "stage=CookieParse format=empty error=empty_input"
            )
        }

        val (format, allCookies, parseErr) = parseCookies(cleanedInput)
        if (parseErr != null) {
            return@withContext InjectResult(
                ok = false, stage = "CookieParse", parsedCount = 0, injectedCount = 0,
                expiredSkipped = 0, formatDetected = format, domainsApplied = emptyList(),
                matchedAuthNames = emptyList(), verifiedAccess = false, httpStatus = 0,
                hasDirectTokenCookie = false, message = parseErr,
                diagnosticLog = "stage=CookieParse format=$format error=$parseErr"
            )
        }
        if (allCookies.isEmpty()) {
            return@withContext InjectResult(
                ok = false, stage = "CookieParse", parsedCount = 0, injectedCount = 0,
                expiredSkipped = 0, formatDetected = format, domainsApplied = emptyList(),
                matchedAuthNames = emptyList(), verifiedAccess = false, httpStatus = 0,
                hasDirectTokenCookie = false,
                message = "Format cookie tidak valid. Tidak ditemukan pasangan nama=nilai yang sah.",
                diagnosticLog = "stage=CookieParse format=$format parsed=0 error=no_valid_pairs"
            )
        }

        val nowSec = System.currentTimeMillis() / 1000L
        val freshCookies = mutableListOf<ParsedCookie>()
        var expiredSkipped = 0
        for (c in allCookies) {
            if (c.expiresAtSec != null && c.expiresAtSec in 1L until nowSec) {
                expiredSkipped++
                continue
            }
            freshCookies.add(c)
        }

        if (freshCookies.isEmpty()) {
            return@withContext InjectResult(
                ok = false, stage = "CookieParse", parsedCount = allCookies.size, injectedCount = 0,
                expiredSkipped = expiredSkipped, formatDetected = format, domainsApplied = emptyList(),
                matchedAuthNames = emptyList(), verifiedAccess = false, httpStatus = 0,
                hasDirectTokenCookie = false,
                message = "Semua cookie ($expiredSkipped) sudah kedaluwarsa (expired). Ekspor ulang cookie segar dari xbox.com.",
                diagnosticLog = "stage=CookieParse format=$format parsed=${allCookies.size} expired=$expiredSkipped"
            )
        }

        val matchedAuthNames = freshCookies
            .map { it.name.trim() }
            .filter { n ->
                val low = n.lowercase()
                AUTH_COOKIE_KEYS.any { k -> low.contains(k) }
            }
            .distinct()

        val hasRelevantDomain = freshCookies.any { c ->
            val dom = normalizeDomain(c.domain).lowercase()
            ALLOWED_DOMAINS.any { dom == it || dom.endsWith(".$it") }
        }

        if (matchedAuthNames.isEmpty() && !hasRelevantDomain) {
            return@withContext InjectResult(
                ok = false, stage = "CookieValidate", parsedCount = freshCookies.size, injectedCount = 0,
                expiredSkipped = expiredSkipped, formatDetected = format, domainsApplied = emptyList(),
                matchedAuthNames = emptyList(), verifiedAccess = false, httpStatus = 0,
                hasDirectTokenCookie = false,
                message = "Tidak terdeteksi cookie autentikasi Xbox/Microsoft/Live (mis. ESTSAUTH, WLSSC, MSAA, gsToken).",
                diagnosticLog = "stage=CookieValidate format=$format parsed=${freshCookies.size} authMatched=0 domainRelevant=false"
            )
        }

        val cm = try {
            CookieManager.getInstance().also { it.setAcceptCookie(true) }
        } catch (e: Exception) {
            Log.e(TAG, "CookieManager unavailable: ${e.message}")
            return@withContext InjectResult(
                ok = false, stage = "CookieFlush", parsedCount = freshCookies.size, injectedCount = 0,
                expiredSkipped = expiredSkipped, formatDetected = format, domainsApplied = emptyList(),
                matchedAuthNames = matchedAuthNames, verifiedAccess = false, httpStatus = 0,
                hasDirectTokenCookie = false,
                message = "CookieManager Android tidak tersedia: ${e.message}",
                diagnosticLog = "stage=CookieFlush error=${e.message}"
            )
        }

        val domainsApplied = linkedSetOf<String>()
        var injected = 0
        var rejected = 0

        for (c in freshCookies) {
            val cleanName = sanitizeCookieToken(c.name)
            val cleanValue = sanitizeCookieValue(c.value)
            if (cleanName.isEmpty()) continue

            val rawDom = normalizeDomain(c.domain).ifEmpty { "xbox.com" }
            val hostUrl = buildTargetUrl(rawDom)
            val safePath = if (c.path.startsWith("/")) c.path else "/${c.path}"
            val isHostPrefix = cleanName.startsWith("__Host-", ignoreCase = true)
            val isSecurePrefix = cleanName.startsWith("__Secure-", ignoreCase = true)
            val mustBeSecure = c.secure || isHostPrefix || isSecurePrefix

            val header = buildString {
                append(cleanName).append('=').append(cleanValue)
                append("; Path=").append(if (isHostPrefix) "/" else safePath)
                // RFC 6265: __Host- cookies MUST NOT include Domain attribute
                if (!isHostPrefix && rawDom.isNotEmpty() && c.domain.trim().startsWith(".")) {
                    append("; Domain=.").append(rawDom)
                } else if (!isHostPrefix && rawDom.isNotEmpty() && !rawDom.startsWith("www.") && rawDom.count { it == '.' } == 1) {
                    append("; Domain=.").append(rawDom)
                }
                if (mustBeSecure) append("; Secure")
                if (c.httpOnly) append("; HttpOnly")
                if (c.sameSite.isNotEmpty()) append("; SameSite=").append(c.sameSite)
                if (c.expiresAtSec != null && c.expiresAtSec > nowSec) {
                    append("; Max-Age=").append((c.expiresAtSec - nowSec).coerceAtMost(31536000L))
                }
            }

            try {
                cm.setCookie(hostUrl, header)
                domainsApplied.add(rawDom)
                injected++
            } catch (e: Exception) {
                rejected++
                Log.w(TAG, "Failed to inject cookie '$cleanName' for $rawDom: ${e.message}")
            }
        }

        try {
            cm.flush()
        } catch (e: Exception) {
            Log.e(TAG, "CookieManager.flush failed: ${e.message}")
        }

        val hasDirectToken = hasDirectStreamTokenInCookies()
        val verify = verifyMicrosoftSession(cm)
        val missingAuthWarning = matchedAuthNames.isEmpty()

        val diag = buildString {
            append("stage=").append(if (injected > 0) "CookieVerify" else "CookieFlush")
            append(" format=").append(format)
            append(" parsed=").append(allCookies.size)
            append(" injected=").append(injected)
            if (expiredSkipped > 0) append(" expiredSkipped=").append(expiredSkipped)
            if (rejected > 0) append(" rejected=").append(rejected)
            append(" domains=").append(domainsApplied.joinToString(","))
            append(" authKeys=").append(matchedAuthNames.ifEmpty { listOf("none") }.joinToString(","))
            append(" http=").append(verify.httpStatus)
            append(" verified=").append(verify.verified)
            append(" directToken=").append(hasDirectToken)
            if (verify.note.isNotEmpty()) append(" note=").append(verify.note)
        }
        Log.i(TAG, "Cookie injection result: $diag")

        val msg = when {
            injected == 0 -> "Gagal menyimpan cookie ke CookieManager."
            verify.verified && hasDirectToken ->
                "$injected cookie disimpan ($format) · ${domainsApplied.size} domain · Token streaming & sesi Xbox valid!"
            verify.verified ->
                "$injected cookie disimpan ($format) · ${domainsApplied.size} domain · Sesi Xbox terverifikasi (${verify.note}). Catatan: untuk Direct WebRTC Streaming, pastikan ada token gsToken/OAuth bila stream meminta login ulang."
            missingAuthWarning ->
                "$injected cookie disimpan ($format), tetapi tidak ada cookie auth inti (ESTSAUTH/WLSSC/MSAA/gsToken). Gunakan Login Microsoft atau Code Link jika stream ditolak."
            else ->
                "$injected cookie disimpan ($format) ke ${domainsApplied.joinToString(", ")} (HTTP ${verify.httpStatus}: ${verify.note}). Cookie tersimpan, namun Direct WebRTC tetap membutuhkan XSTS/gsToken aktif."
        }

        InjectResult(
            ok = injected > 0,
            stage = if (verify.verified) "CookieVerified" else "CookieStored",
            parsedCount = allCookies.size,
            injectedCount = injected,
            expiredSkipped = expiredSkipped,
            formatDetected = format,
            domainsApplied = domainsApplied.toList(),
            matchedAuthNames = matchedAuthNames,
            verifiedAccess = verify.verified,
            httpStatus = verify.httpStatus,
            hasDirectTokenCookie = hasDirectToken,
            message = msg,
            diagnosticLog = diag
        )
    }

    fun clearAllCookies() {
        try {
            val cm = CookieManager.getInstance()
            cm.removeAllCookies(null)
            cm.flush()
        } catch (e: Exception) {
            Log.w(TAG, "clearAllCookies failed: ${e.message}")
        }
    }

    internal fun parseCookies(raw: String): Triple<String, List<ParsedCookie>, String?> {
        val trimmed = raw.removePrefix("\uFEFF").trim()

        // 1) JSON array atau object wrapper {"cookies": [...]}
        if (trimmed.startsWith("[") || (trimmed.startsWith("{") && trimmed.contains("\"cookies\""))) {
            return try {
                val arr = if (trimmed.startsWith("[")) {
                    JSONArray(trimmed)
                } else {
                    JSONObject(trimmed).optJSONArray("cookies")
                        ?: return Triple("JSON Object", emptyList(), "Object JSON tidak memiliki array 'cookies'.")
                }
                val out = mutableListOf<ParsedCookie>()
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val name = o.optString("name").trim()
                    if (name.isEmpty()) continue
                    val value = o.optString("value")
                    val domain = o.optString("domain").ifBlank { ".xbox.com" }
                    val path = o.optString("path").ifBlank { "/" }
                    val secure = if (o.has("secure")) o.optBoolean("secure", true) else true
                    val httpOnly = o.optBoolean("httpOnly", false)
                    val sameSite = normalizeSameSite(o.optString("sameSite", ""))
                    val expRaw = when {
                        o.has("expirationDate") && !o.isNull("expirationDate") -> o.optDouble("expirationDate", 0.0)
                        o.has("expires") && !o.isNull("expires") -> o.optDouble("expires", 0.0)
                        else -> 0.0
                    }
                    val expSec = when {
                        expRaw > 10_000_000_000.0 -> (expRaw / 1000.0).toLong() // ms -> sec
                        expRaw > 0.0 -> expRaw.toLong()
                        else -> null
                    }
                    out.add(ParsedCookie(name, value, domain, path, secure, httpOnly, sameSite, expSec))
                }
                if (out.isEmpty()) {
                    Triple("JSON Cookie Export", emptyList(), "Array JSON valid tetapi tidak berisi properti 'name' yang sah.")
                } else {
                    Triple("JSON Cookie Export", out, null)
                }
            } catch (e: Exception) {
                Triple("JSON", emptyList(), "Struktur JSON tidak valid: ${e.message?.take(80) ?: "parse error"}. Gunakan array [{ \"name\": ..., \"value\": ..., \"domain\": ... }].")
            }
        }

        // 2) JS document.cookie / cookieStore.set snippet
        if (trimmed.contains("document.cookie") || trimmed.contains("cookieStore.set")) {
            val out = mutableListOf<ParsedCookie>()
            // Buang komentar JS satu baris & blok
            val stripped = trimmed
                .replace(Regex("""/\*[\s\S]*?\*/"""), "")
                .replace(Regex("""^\s*//.*$""", RegexOption.MULTILINE), "")

            val docRegex = Regex("""document\.cookie\s*=\s*(["'`])((?:\\.|(?!\1)[\s\S])*)\1""")
            for (m in docRegex.findAll(stripped)) {
                val body = unescapeJsString(m.groupValues[2])
                val parts = body.split(";")
                val first = parts.firstOrNull()?.trim().orEmpty()
                val eqIdx = first.indexOf('=')
                if (eqIdx <= 0) continue
                val name = first.substring(0, eqIdx).trim()
                val value = first.substring(eqIdx + 1).trim()
                var domain = ".xbox.com"
                var path = "/"
                var secure = true
                var sameSite = ""
                for (attr in parts.drop(1)) {
                    val a = attr.trim()
                    val aEq = a.indexOf('=')
                    val ak = (if (aEq >= 0) a.substring(0, aEq) else a).trim().lowercase()
                    val av = if (aEq >= 0) a.substring(aEq + 1).trim() else ""
                    when (ak) {
                        "domain" -> if (av.isNotEmpty()) domain = av
                        "path" -> if (av.isNotEmpty()) path = av
                        "secure" -> secure = true
                        "samesite" -> sameSite = normalizeSameSite(av)
                    }
                }
                if (name.isNotEmpty()) {
                    out.add(ParsedCookie(name, value, domain, path, secure, false, sameSite))
                }
            }

            val csRegex = Regex("""cookieStore\.set\s*\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1\s*,\s*(["'`])((?:\\.|(?!\3)[\s\S])*)\3""")
            for (m in csRegex.findAll(stripped)) {
                val name = unescapeJsString(m.groupValues[2]).trim()
                val value = unescapeJsString(m.groupValues[4])
                if (name.isNotEmpty()) {
                    out.add(ParsedCookie(name, value, ".xbox.com"))
                }
            }
            return Triple("JavaScript Cookie Snippet", out, null)
        }

        // 3) Header Cookie String (`Cookie: a=1==; b=2`)
        val cleaned = trimmed
            .replace(Regex("""^cookie\s*:\s*""", RegexOption.IGNORE_CASE), "")
            .replace("\r", " ")
            .replace("\n", "; ")
        val out = mutableListOf<ParsedCookie>()
        val attrSkip = setOf("path", "domain", "expires", "max-age", "samesite", "secure", "httponly", "priority", "partitioned")
        for (part in cleaned.split(";")) {
            val p = part.trim()
            if (p.isEmpty()) continue
            val eqIdx = p.indexOf('=')
            if (eqIdx <= 0) continue
            val name = p.substring(0, eqIdx).trim()
            val value = p.substring(eqIdx + 1).trim()
            if (name.isEmpty() || name.lowercase() in attrSkip) continue
            out.add(ParsedCookie(name, value, ".xbox.com"))
        }
        return Triple("Header Cookie String", out, null)
    }

    private fun unescapeJsString(s: String): String {
        return s
            .replace("\\\"", "\"")
            .replace("\\'", "'")
            .replace("\\`", "`")
            .replace("\\\\", "\\")
    }

    private fun sanitizeCookieToken(s: String): String {
        return s.replace(Regex("""[\r\n\u0000-\u001F\u007F;,\s]"""), "").trim()
    }

    private fun sanitizeCookieValue(s: String): String {
        return s.replace(Regex("""[\r\n\u0000-\u001F\u007F]"""), "")
    }

    private fun normalizeDomain(raw: String): String {
        return raw.trim()
            .removePrefix("https://")
            .removePrefix("http://")
            .substringBefore("/")
            .substringBefore(":")
            .trimStart('.')
            .lowercase()
    }

    private fun buildTargetUrl(normalizedDomain: String): String {
        return when {
            normalizedDomain == "xbox.com" -> "https://www.xbox.com/"
            normalizedDomain.isEmpty() -> "https://www.xbox.com/"
            else -> "https://$normalizedDomain/"
        }
    }

    private fun normalizeSameSite(raw: String): String {
        return when (raw.trim().lowercase()) {
            "none", "no_restriction" -> "None"
            "lax" -> "Lax"
            "strict" -> "Strict"
            else -> ""
        }
    }

    private data class VerifyResult(val verified: Boolean, val httpStatus: Int, val note: String)

    private fun verifyMicrosoftSession(cm: CookieManager): VerifyResult {
        val liveCookies = cm.getCookie("https://login.live.com").orEmpty()
        val xboxCookies = cm.getCookie("https://www.xbox.com").orEmpty()
        if (liveCookies.isBlank() && xboxCookies.isBlank()) {
            return VerifyResult(false, 0, "Cookie tidak terbaca kembali dari CookieManager")
        }

        // Cek endpoint autentikasi ringan tanpa follow redirect agar tahu apakah benar-benar redirect ke login atau terautentikasi
        return try {
            val targetUrl = if (liveCookies.isNotBlank()) "https://login.live.com/oauth20_desktop.srf" else "https://www.xbox.com/en-US/play"
            val cookieHeader = if (liveCookies.isNotBlank()) liveCookies else xboxCookies
            val conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                instanceFollowRedirects = false
                setRequestProperty("Cookie", cookieHeader)
                setRequestProperty("User-Agent", DnrRuleInterceptor.UA_EDGE)
            }
            val code = conn.responseCode
            val loc = conn.getHeaderField("Location").orEmpty().lowercase()
            conn.disconnect()

            when {
                loc.contains("login.live.com") || loc.contains("login.microsoftonline.com") ->
                    VerifyResult(false, code, "Redirect ke halaman login Microsoft (cookie mungkin kurang/expired)")
                code in 200..299 && xboxCookies.isNotBlank() && hasStrongAuthCookie(xboxCookies) ->
                    VerifyResult(true, code, "Cookie auth Xbox terdeteksi")
                code in 200..299 && liveCookies.isNotBlank() && hasStrongAuthCookie(liveCookies) ->
                    VerifyResult(true, code, "Cookie sesi Microsoft Live terdeteksi")
                else ->
                    VerifyResult(false, code, "Sesi belum terkonfirmasi penuh")
            }
        } catch (e: Exception) {
            Log.w(TAG, "verifyMicrosoftSession network error: ${e.message}")
            VerifyResult(false, 0, "Gagal verifikasi jaringan: ${e.message?.take(60)}")
        }
    }

    private fun hasStrongAuthCookie(cookieHeader: String): Boolean {
        val low = cookieHeader.lowercase()
        return STRONG_AUTH_KEYS.any { low.contains("$it=") }
    }
}
