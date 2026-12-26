package com.xcloudsuite.app.streaming

import android.content.Context
import android.util.Log
import com.xcloudsuite.app.bridge.DnrRuleInterceptor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Mengambil katalog game resmi Xbox Cloud Gaming dari:
 * 1) assets/ui/catalog.json (19 game terverifikasi + artwork resmi store-images.s-microsoft.com)
 * 2) DisplayCatalog Microsoft (refresh poster/hero resolusi tinggi secara live)
 * 3) xCloud API {baseUrl}/v2/titles (bila gsToken aktif, agar titleId 100% sesuai region akun)
 */
class XCloudCatalogClient(private val context: Context) {

    companion object {
        private const val TAG = "xCS-Catalog"
        private const val DISPLAY_CATALOG_URL = "https://displaycatalog.mp.microsoft.com/v7.0/products"
    }

    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    fun loadLocalCatalogJson(): JSONArray {
        return try {
            val raw = context.assets.open("ui/catalog.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
            JSONArray(raw)
        } catch (e: Exception) {
            Log.e(TAG, "Failed reading local catalog.json: ${e.message}")
            JSONArray()
        }
    }

    /**
     * Sinkronisasi katalog live: memetakan titleId asli dari endpoint /v2/titles xCloud
     * dan memastikan URL poster & hero berasal dari Microsoft Store CDN.
     */
    suspend fun fetchLiveCatalogJson(baseUrl: String = "", gsToken: String = ""): String = withContext(Dispatchers.IO) {
        val baseList = loadLocalCatalogJson()
        val liveTitleMap = mutableMapOf<String, String>() // productId -> real xCloud titleId

        if (baseUrl.isNotBlank() && gsToken.isNotBlank()) {
            try {
                val bypass = DnrRuleInterceptor.resolveBypassConfig(context)
                val reqBuilder = Request.Builder()
                    .url("${baseUrl.trimEnd('/')}/v2/titles")
                    .addHeader("Authorization", "Bearer $gsToken")
                    .addHeader("Accept", "application/json")
                    .addHeader("x-gssv-client", "XboxComBrowser")
                    .addHeader("User-Agent", bypass.uaProfile.userAgent)
                    .get()
                if (bypass.effectiveIp.isNotEmpty()) {
                    reqBuilder.addHeader("X-Forwarded-For", bypass.effectiveIp)
                }
                val req = reqBuilder.build()
                http.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val json = JSONObject(resp.body?.string().orEmpty())
                        val results = json.optJSONArray("results") ?: JSONArray()
                        for (i in 0 until results.length()) {
                            val item = results.optJSONObject(i) ?: continue
                            val tId = item.optString("titleId")
                            val details = item.optJSONObject("details")
                            val pId = details?.optString("productId").orEmpty()
                            if (tId.isNotEmpty() && pId.isNotEmpty()) {
                                liveTitleMap[pId.uppercase()] = tId
                            }
                        }
                        Log.i(TAG, "Mapped ${liveTitleMap.size} live xCloud titleIds from /v2/titles")
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Live /v2/titles skipped: ${e.message}")
            }
        }

        // Kumpulkan productId untuk refresh metadata & artwork resmi DisplayCatalog
        val bigIds = mutableListOf<String>()
        for (i in 0 until baseList.length()) {
            val g = baseList.optJSONObject(i) ?: continue
            val pid = g.optString("productId")
            if (pid.isNotEmpty()) bigIds.add(pid)
            val realTitle = liveTitleMap[pid.uppercase()]
            if (!realTitle.isNullOrEmpty()) {
                g.put("titleId", realTitle)
            }
        }

        if (bigIds.isNotEmpty()) {
            try {
                val url = "$DISPLAY_CATALOG_URL?bigIds=${bigIds.joinToString(",")}&market=US&languages=en-US"
                val req = Request.Builder()
                    .url(url)
                    .addHeader("User-Agent", "Mozilla/5.0")
                    .get()
                    .build()
                http.newCall(req).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val dc = JSONObject(resp.body?.string().orEmpty())
                        val products = dc.optJSONArray("Products") ?: JSONArray()
                        val artMap = mutableMapOf<String, Pair<String, String>>()
                        for (i in 0 until products.length()) {
                            val p = products.optJSONObject(i) ?: continue
                            val pid = p.optString("ProductId").uppercase()
                            val lp = p.optJSONArray("LocalizedProperties")?.optJSONObject(0) ?: continue
                            val imgs = lp.optJSONArray("Images") ?: continue
                            var poster = ""
                            var hero = ""
                            for (j in 0 until imgs.length()) {
                                val im = imgs.optJSONObject(j) ?: continue
                                val purpose = im.optString("ImagePurpose")
                                var uri = im.optString("Uri")
                                if (uri.startsWith("//")) uri = "https:$uri"
                                if (purpose == "Poster" && poster.isEmpty()) poster = uri
                                if (purpose in listOf("SuperHeroArt", "BrandedKeyArt", "TitledHeroArt") && hero.isEmpty()) hero = uri
                            }
                            if (poster.isNotEmpty() || hero.isNotEmpty()) {
                                artMap[pid] = Pair(
                                    if (poster.isNotEmpty()) "$poster?w=420&h=630" else "$hero?w=420&h=630",
                                    if (hero.isNotEmpty()) "$hero?w=1280&h=720" else "$poster?w=1280&h=720"
                                )
                            }
                        }
                        for (i in 0 until baseList.length()) {
                            val g = baseList.optJSONObject(i) ?: continue
                            val pid = g.optString("productId").uppercase()
                            artMap[pid]?.let { (poster, hero) ->
                                g.put("poster", poster)
                                g.put("hero", hero)
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "DisplayCatalog live refresh skipped: ${e.message}")
            }
        }

        baseList.toString()
    }
}
