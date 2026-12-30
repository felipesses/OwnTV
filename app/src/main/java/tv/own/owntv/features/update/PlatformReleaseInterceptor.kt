package tv.own.owntv.features.update

import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject

/**
 * Filters GitHub Releases JSON payloads so the TV app and the Mobile app can share a single
 * GitHub repository (`felipesses/OwnTV`) and release tag without `UpdateManager` downloading
 * the sibling platform's APK.
 */
class PlatformReleaseInterceptor(
    private val isMobile: Boolean,
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val response = chain.proceed(request)
        val url = request.url.toString()
        if (!response.isSuccessful || !url.contains("/releases/")) {
            return response
        }
        val body = response.body
        val contentType = body.contentType()
        val raw = body.string()
        val filtered = runCatching {
            val root = JSONObject(raw)
            val assets = root.optJSONArray("assets") ?: return@runCatching raw
            val kept = JSONArray()
            for (i in 0 until assets.length()) {
                val asset = assets.optJSONObject(i) ?: continue
                val name = asset.optString("name")
                if (!name.endsWith(".apk", ignoreCase = true)) {
                    kept.put(asset)
                    continue
                }
                val assetIsMobile = name.contains("mobile", ignoreCase = true)
                if (assetIsMobile == isMobile) {
                    kept.put(asset)
                }
            }
            root.put("assets", kept)
            root.toString()
        }.getOrDefault(raw)

        return response.newBuilder()
            .body(filtered.toResponseBody(contentType ?: "application/json".toMediaType()))
            .build()
    }
}
