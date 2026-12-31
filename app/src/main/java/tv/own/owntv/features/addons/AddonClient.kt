package tv.own.owntv.features.addons

import java.net.InetAddress
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

internal data class AddonCatalog(val type: String, val id: String, val name: String,
    val supportsSearch: Boolean = false, val requiresSearch: Boolean = false,
    val supportsSkip: Boolean = false, val requiresSkip: Boolean = false, val unsupportedRequired: Boolean = false)
internal data class AddonResource(val name: String, val types: Set<String>, val prefixes: Set<String>)
internal data class AddonManifest(
    val id: String, val name: String, val url: String,
    val catalogs: List<AddonCatalog>, val resources: List<AddonResource>, val types: Set<String>,
) {
    fun supports(resource: String, type: String, itemId: String): Boolean = resources.any {
        it.name == resource && (it.types.ifEmpty { types }.let { allowed -> allowed.isEmpty() || type in allowed }) &&
            (it.prefixes.isEmpty() || it.prefixes.any(itemId::startsWith))
    }
}
internal data class AddonItem(val type: String, val id: String, val name: String)
internal data class AddonVideo(val id: String, val title: String)
internal data class AddonDetails(val title: String, val description: String?, val videos: List<AddonVideo>)
internal data class AddonStream(val title: String?, val url: String)

internal enum class AddonError { INVALID, CONFIGURATION, NETWORK, UNSUPPORTED }
internal class AddonException(val reason: AddonError) : Exception()

/** Stremio-compatible JSON over HTTPS, with no redirects or access to private network targets. */
internal class AddonClient(private val fetchOverride: ((HttpUrl) -> JSONObject)? = null) {
    private val dns = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
            val addresses = Dns.SYSTEM.lookup(hostname)
            if (addresses.isEmpty() || addresses.any { !isPublic(it) }) throw UnknownHostException()
            return addresses
        }
    }
    private val http = OkHttpClient.Builder()
        .dns(dns)
        .proxy(java.net.Proxy.NO_PROXY)
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .callTimeout(18, TimeUnit.SECONDS)
        .build()

    fun manifest(raw: String): AddonManifest {
        val url = manifestUrl(raw)
        return parseManifest(fetch(url), url.toString())
    }

    fun catalog(addon: AddonManifest, catalog: AddonCatalog, search: String = "", skip: Int = 0): List<AddonItem> {
        val term = search.trim()
        if (catalog.unsupportedRequired || (catalog.requiresSearch && term.isEmpty()) || term.length > 120 ||
            (term.isNotEmpty() && !catalog.supportsSearch) || skip !in 0..1000 ||
            (skip != 0 && !catalog.supportsSkip)) throw AddonException(AddonError.UNSUPPORTED)
        val extras = linkedMapOf<String, String>()
        if (term.isNotEmpty()) extras["search"] = term
        if (skip != 0 || catalog.requiresSkip) extras["skip"] = skip.toString()
        val json = fetch(endpoint(addon, "catalog", catalog.type, catalog.id, extras))
        return json.optJSONArray("metas").objects().mapNotNull {
            val id = clean(it, "id") ?: return@mapNotNull null
            val type = clean(it, "type") ?: catalog.type
            val name = clean(it, "name") ?: id
            if (type != catalog.type || (!addon.supports("meta", type, id) && !addon.supports("stream", type, id))) return@mapNotNull null
            AddonItem(type, id, name)
        }.distinctBy { it.id }.take(120)
    }

    fun details(addon: AddonManifest, item: AddonItem): AddonDetails {
        if (!addon.supports("meta", item.type, item.id)) return AddonDetails(item.name, null, emptyList())
        val meta = fetch(endpoint(addon, "meta", item.type, item.id)).optJSONObject("meta")
            ?: throw AddonException(AddonError.INVALID)
        val videos = meta.optJSONArray("videos").objects().mapNotNull {
            val id = clean(it, "id") ?: return@mapNotNull null
            val title = clean(it, "title") ?: clean(it, "name") ?: id
            if (!addon.supports("stream", item.type, id)) return@mapNotNull null
            AddonVideo(id, title)
        }.distinctBy { it.id }.take(300)
        return AddonDetails(clean(meta, "name") ?: item.name, clean(meta, "description", 2000), videos)
    }

    fun streams(addon: AddonManifest, type: String, id: String): List<AddonStream> {
        if (!addon.supports("stream", type, id)) throw AddonException(AddonError.UNSUPPORTED)
        return parseStreams(fetch(endpoint(addon, "stream", type, id)))
    }

    /** Recheck a selected direct-media URL on IO before passing it to the existing player. */
    fun checkedPlaybackUrl(raw: String): String {
        val url = directUrl(raw) ?: throw AddonException(AddonError.INVALID)
        try { dns.lookup(url.host) } catch (_: Exception) { throw AddonException(AddonError.NETWORK) }
        return url.toString()
    }

    private fun fetch(url: HttpUrl): JSONObject = try {
        fetchOverride?.invoke(url) ?: http.newCall(Request.Builder().url(url).header("Accept", "application/json").build()).execute().use { response ->
            if (!response.isSuccessful) throw AddonException(AddonError.NETWORK)
            val body = response.body ?: throw AddonException(AddonError.INVALID)
            if (body.contentLength() > MAX_BODY) throw AddonException(AddonError.INVALID)
            val source = body.source()
            if (source.request(MAX_BODY + 1)) throw AddonException(AddonError.INVALID)
            JSONObject(source.readUtf8())
        }
    } catch (e: AddonException) { throw e }
      catch (_: Exception) { throw AddonException(AddonError.NETWORK) }

    companion object {
        /** Player preferences may persist this key, never the raw direct-media URL. */
        internal fun playbackKey(profile: Long, url: String): String {
            val bytes = java.security.MessageDigest.getInstance("SHA-256").digest(url.toByteArray(Charsets.UTF_8))
            return "addon:" + profile + ":" + java.math.BigInteger(1, bytes).toString(16).padStart(64, '0')
        }

        private const val MAX_BODY = 2L * 1024 * 1024

        internal fun manifestUrl(raw: String): HttpUrl {
            val url = raw.trim().takeIf { it.length <= 4096 }?.toHttpUrlOrNull()
                ?: throw AddonException(AddonError.INVALID)
            if (!url.isHttps || url.username.isNotEmpty() || url.password.isNotEmpty() ||
                url.fragment != null || url.query != null || url.pathSegments.lastOrNull() != "manifest.json" ||
                !validHost(url.host)) throw AddonException(AddonError.INVALID)
            return url
        }

        internal fun endpoint(addon: AddonManifest, resource: String, type: String, id: String, extras: Map<String, String> = emptyMap()): HttpUrl {
            if (type.isBlank() || id.isBlank() || type.length > 128 || id.length > 512 ||
                type == "." || type == ".." || id == "." || id == "..") throw AddonException(AddonError.INVALID)
            val url = manifestUrl(addon.url)
            val builder = url.newBuilder().removePathSegment(url.pathSize - 1)
                .addPathSegment(resource).addPathSegment(type)
            if (extras.isEmpty()) builder.addPathSegment(id + ".json")
            else {
                val encoded = extras.entries.joinToString("&") { (key, value) ->
                    require(key == "search" || key == "skip")
                    key + "=" + java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")
                }
                builder.addPathSegment(id).addEncodedPathSegment(encoded + ".json")
            }
            return builder.build()
        }

        internal fun parseManifest(json: JSONObject, url: String): AddonManifest {
            val id = clean(json, "id") ?: throw AddonException(AddonError.INVALID)
            val name = clean(json, "name") ?: throw AddonException(AddonError.INVALID)
            if (json.optJSONObject("behaviorHints")?.optBoolean("configurationRequired") == true)
                throw AddonException(AddonError.CONFIGURATION)
            val types = json.optJSONArray("types").strings().toSet()
            val prefixes = json.optJSONArray("idPrefixes").strings().toSet()
            val resources = json.optJSONArray("resources").let { arr ->
                (0 until (arr?.length() ?: 0)).take(40).mapNotNull { i ->
                    when (val value = arr?.opt(i)) {
                        is String -> AddonResource(value, emptySet(), prefixes)
                        is JSONObject -> clean(value, "name")?.let {
                            AddonResource(it, value.optJSONArray("types").strings().toSet(),
                                value.optJSONArray("idPrefixes").strings().toSet().ifEmpty { prefixes })
                        }
                        else -> null
                    }
                }
            }
            val supported = setOf("movie", "series")
            val catalogs = json.optJSONArray("catalogs").objects().mapNotNull {
                val type = clean(it, "type")?.takeIf { t -> t in supported } ?: return@mapNotNull null
                val idValue = clean(it, "id") ?: return@mapNotNull null
                val extras = it.optJSONArray("extra").objects()
                val required = extras.filter { extra -> extra.optBoolean("isRequired") }.mapNotNull { extra -> clean(extra, "name") }.toSet() +
                    it.optJSONArray("extraRequired").strings()
                val supportedExtras = extras.mapNotNull { extra -> clean(extra, "name") }.toSet() +
                    it.optJSONArray("extraSupported").strings() + required
                AddonCatalog(type, idValue, clean(it, "name") ?: idValue,
                    supportsSearch = "search" in supportedExtras, requiresSearch = "search" in required,
                    supportsSkip = "skip" in supportedExtras, requiresSkip = "skip" in required,
                    unsupportedRequired = required.any { filter -> filter !in setOf("search", "skip") })
            }.distinctBy { it.type to it.id }.take(40)
            if (catalogs.isEmpty() || resources.none { it.name == "catalog" } ||
                resources.none { it.name == "stream" }) throw AddonException(AddonError.UNSUPPORTED)
            return AddonManifest(id, name, url, catalogs, resources, types)
        }

        internal fun parseStreams(json: JSONObject): List<AddonStream> =
            json.optJSONArray("streams").objects().mapNotNull {
                // Direct video media only. Ignore magnet/torrent/external-player/browser streams,
                // DRM negotiation and custom credential/header requirements.
                if (it.has("infoHash") || it.has("externalUrl") || it.has("ytId") || it.has("nzbUrl") ||
                    it.optJSONObject("behaviorHints")?.has("proxyHeaders") == true) return@mapNotNull null
                val raw = clean(it, "url", 8192) ?: return@mapNotNull null
                val url = directUrl(raw) ?: return@mapNotNull null
                AddonStream(clean(it, "title") ?: clean(it, "name") ?: clean(it, "description"), url.toString())
            }.distinctBy { it.url }.take(60)

        private fun directUrl(raw: String): HttpUrl? = raw.toHttpUrlOrNull()?.takeIf {
            (it.scheme == "https" || it.scheme == "http") && it.username.isEmpty() &&
                it.password.isEmpty() && it.fragment == null && validHost(it.host) &&
                !it.encodedPath.endsWith(".torrent", ignoreCase = true)
        }

        private fun validHost(host: String): Boolean =
            host.contains('.') && !host.endsWith(".local", true) && !host.endsWith(".internal", true) &&
                !host.contains(':') && !host.matches(Regex("^[0-9.]+$"))

        internal fun isPublic(address: InetAddress): Boolean {
            if (address.isAnyLocalAddress || address.isLoopbackAddress || address.isLinkLocalAddress ||
                address.isSiteLocalAddress || address.isMulticastAddress) return false
            val bytes = address.address.map { it.toInt() and 255 }
            return if (bytes.size == 4) {
                val (a, b) = bytes
                a in 1..223 && a != 127 && !(a == 100 && b in 64..127) &&
                    !(a == 192 && (b == 0 || b == 168)) && !(a == 198 && b in 18..19)
            } else bytes.size == 16 && bytes[0] in 0x20..0x3f &&
                !(bytes[0] == 0x20 && bytes[1] == 0x01 && bytes[2] == 0x0d && bytes[3] == 0xb8)
        }

        private fun clean(obj: JSONObject, name: String, max: Int = 512): String? =
            (obj.opt(name) as? String)?.trim()?.takeIf { it.isNotEmpty() && it.length <= max && it.none(Char::isISOControl) }

        private fun JSONArray?.objects(): List<JSONObject> =
            (0 until (this?.length() ?: 0)).take(1000).mapNotNull { this?.optJSONObject(it) }

        private fun JSONArray?.strings(): List<String> =
            (0 until (this?.length() ?: 0)).take(100).mapNotNull { this?.opt(it) as? String }
    }
}
