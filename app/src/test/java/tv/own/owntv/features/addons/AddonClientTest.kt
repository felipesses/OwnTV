package tv.own.owntv.features.addons

import java.net.InetAddress
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AddonClientTest {
    private fun manifest() = AddonClient.parseManifest(JSONObject("""
        {"id":"demo","name":"Synthetic","types":["movie","series"],
         "resources":["catalog",{"name":"meta","types":["movie","series"]},
           {"name":"stream","types":["movie"],"idPrefixes":["demo:"]}],
         "catalogs":[{"type":"movie","id":"demo/movie","name":"Synthetic"},
           {"type":"series","id":"search","extra":[{"name":"search","isRequired":true}]}]}
    """.trimIndent()), "https://fixture.example/config/manifest.json")

    @Test fun manifestAndEncodedEndpoint() {
        val m = manifest()
        assertEquals(2, m.catalogs.size)
        assertTrue(m.catalogs[1].requiresSearch)
        assertEquals("https://fixture.example/config/catalog/movie/demo%2Fmovie.json",
            AddonClient.endpoint(m, "catalog", "movie", "demo/movie").toString())
        assertTrue(m.supports("stream", "movie", "demo:one"))
        assertFalse(m.supports("stream", "movie", "other:one"))
        assertFalse(m.supports("stream", "series", "demo:one"))
    }

    @Test fun rejectsUnsafeManifestUrls() {
        listOf("http://fixture.example/manifest.json", "https://localhost/manifest.json",
            "https://127.0.0.1/manifest.json", "https://[::1]/manifest.json",
            "https://fixture.example/manifest.json?q=secret", "https://user:pass@fixture.example/manifest.json",
            "https://fixture.example/wrong.json", "https://fixture.example/manifest.json#private",
            "https://box.local/manifest.json").forEach {
            try { AddonClient.manifestUrl(it); fail("Expected invalid URL") }
            catch (e: AddonException) { assertEquals(AddonError.INVALID, e.reason) }
        }
        listOf("127.0.0.1","10.1.2.3","192.168.1.2","169.254.169.254","100.64.0.1","::1","fc00::1").forEach {
            assertFalse(AddonClient.isPublic(InetAddress.getByName(it)))
        }
        assertTrue(AddonClient.isPublic(InetAddress.getByName("8.8.8.8")))
    }

    @Test fun keepsOnlyDirectStreams() {
        val values = AddonClient.parseStreams(JSONObject("""
            {"streams":[{"url":"https://fixture.example/authorized.mp4","title":"Synthetic"},
             {"infoHash":"not-supported"}, {"url":"magnet:?xt=1"},
             {"externalUrl":"https://fixture.example"}, {"url":"http://127.0.0.1/demo.mp4"},
             {"url":"https://fixture.example/needs-auth","behaviorHints":{"proxyHeaders":{"request":{"Authorization":"x"}}}},
             {"url":"https://fixture.example/authorized.mp4"}]}
        """.trimIndent()))
        assertEquals(listOf("https://fixture.example/authorized.mp4"), values.map { it.url })
    }

    @Test fun requiredConfigurationReported() {
        try {
            AddonClient.parseManifest(JSONObject("""{"id":"demo","name":"Synthetic","behaviorHints":{"configurationRequired":true}}"""),
                "https://fixture.example/manifest.json")
            fail("Expected configuration")
        } catch (e: AddonException) { assertEquals(AddonError.CONFIGURATION, e.reason) }
    }
    @Test fun syntheticManifestCatalogMetaStreamTraversal() {
        val requests = mutableListOf<String>()
        val client = AddonClient { url ->
            requests += url.encodedPath
            when (url.encodedPath) {
                "/configured/manifest.json" -> JSONObject("""{"id":"synthetic","name":"Example","types":["series"],
                    "resources":["catalog","meta","stream"],"catalogs":[{"type":"series","id":"demo"}]}""")
                "/configured/catalog/series/demo.json" ->
                    JSONObject("""{"metas":[{"id":"fixture-series","name":"Fictional","type":"series"}]}""")
                "/configured/meta/series/fixture-series.json" ->
                    JSONObject("""{"meta":{"name":"Fictional","videos":[{"id":"episode:1","title":"Episode 1"}]}}""")
                "/configured/stream/series/episode:1.json" ->
                    JSONObject("""{"streams":[{"url":"https://fixture.example/authorized.mp4","name":"Synthetic"}]}""")
                else -> error("Unexpected synthetic request")
            }
        }
        val manifest = client.manifest("https://fixture.example/configured/manifest.json")
        val item = client.catalog(manifest, manifest.catalogs.single()).single()
        val episode = client.details(manifest, item).videos.single()
        assertEquals("Episode 1", episode.title)
        assertEquals("https://fixture.example/authorized.mp4", client.streams(manifest, item.type, episode.id).single().url)
        assertEquals(4, requests.size)
    }
    @Test fun playbackKeyIsProfileScopedAndDoesNotExposeUrl() {
        val url = "https://fixture.example/authorized.mp4?token=private-synthetic"
        val key = AddonClient.playbackKey(1L, url)
        assertFalse(key.contains(url))
        assertFalse(key.contains("private-synthetic"))
        assertEquals(key, AddonClient.playbackKey(1L, url))
        assertNotEquals(key, AddonClient.playbackKey(2L, url))
    }
    @Test fun requiredSearchAndEncodedExtras() {
        val m = manifest()
        val catalog = m.catalogs[1]
        assertTrue(catalog.requiresSearch)
        try {
            AddonClient { error("No request without search") }.catalog(m, catalog)
            fail("Expected required search rejection")
        } catch (e: AddonException) { assertEquals(AddonError.UNSUPPORTED, e.reason) }
        val url = AddonClient.endpoint(m, "catalog", "series", "test/id", linkedMapOf("search" to "a&b / c", "skip" to "100"))
        assertEquals("https://fixture.example/config/catalog/series/test%2Fid/search=a%26b%20%2F%20c&skip=100.json", url.toString())
    }
}
