package tv.own.owntv.features.addons

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.koin.compose.koinInject
import tv.own.owntv.R
import tv.own.owntv.core.database.dao.ProfileDao
import tv.own.owntv.core.settings.SettingsRepository
import tv.own.owntv.features.settings.SettingValue
import tv.own.owntv.features.settings.StageFieldRow
import tv.own.owntv.features.settings.StageFullPage
import tv.own.owntv.features.settings.StageSettingRow
import tv.own.owntv.features.settings.StageSettingsNote
import tv.own.owntv.ui.components.OwnTVIcon

private data class InstalledAddon(val id: String, val name: String, val url: String)

/** Device-local and profile-specific; app backup is disabled. Do not display manifest URLs. */
private class AddonStore(context: Context, profile: Long) {
    private val prefs = context.getSharedPreferences("nexus_addons", Context.MODE_PRIVATE)
    private val key = "profile_" + profile
    fun read(): List<InstalledAddon> = runCatching {
        val rows = JSONArray(prefs.getString(key, "[]") ?: "[]")
        (0 until rows.length()).take(20).mapNotNull { i ->
            val obj = rows.optJSONObject(i) ?: return@mapNotNull null
            val id = obj.optString("id")
            val name = obj.optString("name")
            val url = obj.optString("url")
            if (id.isBlank() || name.isBlank() || url.isBlank()) null else InstalledAddon(id, name, url)
        }
    }.getOrDefault(emptyList())
    fun write(rows: List<InstalledAddon>) {
        val array = JSONArray()
        for (row in rows.take(20)) array.put(JSONObject().put("id", row.id).put("name", row.name).put("url", row.url))
        prefs.edit().putString(key, array.toString()).apply()
    }
}

@Composable
internal fun AddonScreen(onBack: () -> Unit, onPlay: (Long, String, String) -> Unit, modifier: Modifier = Modifier) {
    val settings = koinInject<SettingsRepository>()
    val profiles = koinInject<ProfileDao>()
    val active by settings.activeProfileId.collectAsStateWithLifecycle(initialValue = -1L)
    val allowedProfile by produceState<Pair<Long, Long>?>(null, active) {
        value = null
        val row = if (active >= 0L) profiles.getById(active) else null
        value = row?.takeIf { !it.isKids }?.let { active to it.id }
    }
    val profile = allowedProfile?.takeIf { it.first == active }?.second
    if (profile == null) {
        StageFullPage(parents = listOf(stringResource(R.string.settings_playlists)), title = stringResource(R.string.addon_title),
            count = "", onBack = onBack, modifier = modifier) {
            StageSettingsNote(stringResource(R.string.addon_unavailable_profile), null)
        }
        return
    }
    key(profile) {
        AddonProfileScreen(profile, settings, profiles, onBack, onPlay, modifier)
    }
}

@Composable
private fun AddonProfileScreen(profile: Long, settings: SettingsRepository, profiles: ProfileDao,
                               onBack: () -> Unit, onPlay: (Long, String, String) -> Unit, modifier: Modifier) {
    val context = LocalContext.current.applicationContext
    val store = remember(profile, context) { AddonStore(context, profile) }
    val client = remember { AddonClient() }
    val scope = rememberCoroutineScope()
    var installed by remember { mutableStateOf(store.read()) }
    var input by remember { mutableStateOf("") }
    var addon by remember { mutableStateOf<AddonManifest?>(null) }
    var catalog by remember { mutableStateOf<AddonCatalog?>(null) }
    var items by remember { mutableStateOf<List<AddonItem>>(emptyList()) }
    var search by remember { mutableStateOf("") }
    var submittedSearch by remember { mutableStateOf("") }
    var pageSkip by remember { mutableStateOf(0) }
    var catalogLoaded by remember { mutableStateOf(false) }
    var item by remember { mutableStateOf<AddonItem?>(null) }
    var detail by remember { mutableStateOf<AddonDetails?>(null) }
    var streams by remember { mutableStateOf<List<AddonStream>?>(null) }
    var streamTitle by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<AddonError?>(null) }
    var work by remember { mutableStateOf<Job?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun load(action: suspend () -> Unit) {
        if (busy) return
        error = null
        busy = true
        work = scope.launch {
            try { action() }
            catch (e: CancellationException) { throw e }
            catch (e: AddonException) { error = e.reason }
            catch (_: Exception) { error = AddonError.NETWORK }
            finally { busy = false }
        }
    }
    fun back() {
        work?.cancel()
        error = null
        when {
            streams != null -> streams = null
            item != null -> { item = null; detail = null }
            catalog != null -> { catalog = null; items = emptyList(); search = ""; submittedSearch = ""; pageSkip = 0; catalogLoaded = false }
            addon != null -> addon = null
            busy -> Unit
            else -> onBack()
        }
    }
    val title = when {
        streams != null -> streamTitle
        item != null -> detail?.title ?: item?.name.orEmpty()
        catalog != null -> catalog?.name.orEmpty()
        addon != null -> addon?.name.orEmpty()
        else -> stringResource(R.string.addon_title)
    }
    val first = remember { FocusRequester() }
    val page = listOf(addon?.id, catalog?.id, item?.id, streams != null, busy, installed.size, pageSkip, catalogLoaded)
    LaunchedEffect(page) {
        if (!busy) {
            androidx.compose.runtime.withFrameNanos { }
            runCatching { first.requestFocus() }
        }
    }
    StageFullPage(parents = listOf(stringResource(R.string.settings_playlists)), title = title,
        count = "", onBack = ::back, modifier = modifier, settingsRoot = false) {
        error?.let { failure ->
            val res = when (failure) {
                AddonError.INVALID -> R.string.addon_invalid
                AddonError.NETWORK -> R.string.addon_network_error
                AddonError.CONFIGURATION -> R.string.addon_configuration_required
                AddonError.UNSUPPORTED -> R.string.addon_unsupported
            }
            StageSettingsNote(stringResource(res), null)
        }
        if (busy) StageSettingsNote(stringResource(R.string.addon_loading), null)
        val current = addon
        val selected = item
        val activeStreams = streams
        val details = detail
        if (current == null) {
            StageSettingsNote(stringResource(R.string.addon_notice_title), stringResource(R.string.addon_notice_body))
            StageFieldRow(OwnTVIcon.PENCIL, stringResource(R.string.addon_manifest), input, { input = it.take(4096) },
                modifier = if (installed.isEmpty()) Modifier.focusRequester(first) else Modifier,
                password = true, keyboardType = KeyboardType.Uri)
            StageSettingRow(OwnTVIcon.ADD, stringResource(R.string.addon_install), null,
                SettingValue.Action(stringResource(R.string.common_save)), enabled = !busy && input.isNotBlank() && installed.size < 20,
                onClick = {
                    val candidate = input
                    load {
                        val manifest = withContext(Dispatchers.IO) { client.manifest(candidate) }
                        val updated = installed.filterNot { it.id == manifest.id || it.url == manifest.url } +
                            InstalledAddon(manifest.id, manifest.name, manifest.url)
                        store.write(updated)
                        installed = updated
                        input = ""
                        addon = manifest
                    }
                })
            installed.forEachIndexed { index, saved ->
                StageSettingRow(OwnTVIcon.PLAYLIST, saved.name, null, SettingValue.Opens(null),
                    enabled = !busy, modifier = if (index == 0) Modifier.focusRequester(first) else Modifier, onClick = {
                        load {
                            val loaded = withContext(Dispatchers.IO) { client.manifest(saved.url) }
                            if (loaded.id != saved.id) throw AddonException(AddonError.INVALID)
                            addon = loaded
                        }
                    })
                // Removal works even when the manifest is unreachable or no longer compatible.
                StageSettingRow(OwnTVIcon.PLAYLIST, stringResource(R.string.addon_remove_named, saved.name), null,
                    SettingValue.Action(stringResource(R.string.addon_remove)), enabled = !busy, onClick = {
                        val updated = installed.filterNot { it.url == saved.url }
                        store.write(updated)
                        installed = updated
                    })
            }
        } else if (catalog == null) {
            current.catalogs.forEachIndexed { index, row ->
                StageSettingRow(OwnTVIcon.PLAYLIST, row.name, null, SettingValue.Opens(null), enabled = !busy,
                    modifier = if (index == 0) Modifier.focusRequester(first) else Modifier, onClick = {
                        search = ""
                        submittedSearch = ""
                        pageSkip = 0
                        catalogLoaded = false
                        items = emptyList()
                        catalog = row
                        if (!row.requiresSearch && !row.unsupportedRequired) load {
                            items = withContext(Dispatchers.IO) { client.catalog(current, row) }
                            catalogLoaded = true
                        }
                    })
            }
        } else if (selected == null) {
            val rowCatalog = catalog ?: return@StageFullPage
            if (rowCatalog.unsupportedRequired) {
                StageSettingsNote(stringResource(R.string.addon_unsupported_filters), null)
            } else {
            if (rowCatalog.supportsSearch) {
                StageFieldRow(OwnTVIcon.SEARCH, stringResource(R.string.addon_search), search, { search = it.take(120) },
                    modifier = if (!catalogLoaded || items.isEmpty()) Modifier.focusRequester(first) else Modifier)
                StageSettingRow(OwnTVIcon.SEARCH, stringResource(R.string.addon_search), null, SettingValue.Opens(null),
                    enabled = !busy && (!rowCatalog.requiresSearch || search.isNotBlank()), onClick = {
                        val term = search.trim()
                        load {
                            items = withContext(Dispatchers.IO) { client.catalog(current, rowCatalog, term, 0) }
                            submittedSearch = term; pageSkip = 0; catalogLoaded = true
                        }
                    })
            }
            if (catalogLoaded && items.isEmpty()) StageSettingsNote(stringResource(R.string.addon_empty_catalog), null)
            items.forEachIndexed { index, row ->
                StageSettingRow(OwnTVIcon.MOVIES, row.name, null, SettingValue.Opens(null), enabled = !busy,
                    modifier = if (index == 0) Modifier.focusRequester(first) else Modifier, onClick = {
                        load {
                            detail = withContext(Dispatchers.IO) { client.details(current, row) }
                            item = row
                        }
                    })
            }
            if (rowCatalog.supportsSkip && catalogLoaded) {
                if (pageSkip > 0) StageSettingRow(OwnTVIcon.CHEVRON_LEFT, stringResource(R.string.addon_previous_page), null,
                    SettingValue.Opens(null), enabled = !busy, onClick = {
                        val offset = (pageSkip - 100).coerceAtLeast(0)
                        load {
                            items = withContext(Dispatchers.IO) { client.catalog(current, rowCatalog, submittedSearch, offset) }
                            pageSkip = offset
                        }
                    })
                if (pageSkip < 1000 && items.isNotEmpty()) StageSettingRow(OwnTVIcon.CHEVRON, stringResource(R.string.addon_next_page), null,
                    SettingValue.Opens(null), enabled = !busy, onClick = {
                        val offset = pageSkip + 100
                        load {
                            items = withContext(Dispatchers.IO) { client.catalog(current, rowCatalog, submittedSearch, offset) }
                            pageSkip = offset
                        }
                    })
            }
            }
        } else if (activeStreams == null && details != null) {
            StageSettingsNote(details.title, details.description)
            val videos = details.videos.ifEmpty {
                if (selected.type == "movie" && current.supports("stream", selected.type, selected.id))
                    listOf(AddonVideo(selected.id, details.title)) else emptyList()
            }
            if (videos.isEmpty()) StageSettingsNote(stringResource(R.string.addon_no_videos), null)
            videos.forEachIndexed { index, video ->
                StageSettingRow(OwnTVIcon.PLAY, video.title, null, SettingValue.Opens(null), enabled = !busy,
                    modifier = if (index == 0) Modifier.focusRequester(first) else Modifier, onClick = {
                        load {
                            streams = withContext(Dispatchers.IO) { client.streams(current, selected.type, video.id) }
                            streamTitle = video.title
                        }
                    })
            }
        } else if (activeStreams != null) {
            if (activeStreams.isEmpty()) StageSettingsNote(stringResource(R.string.addon_no_streams), null)
            activeStreams.forEachIndexed { index, stream ->
                StageSettingRow(OwnTVIcon.PLAY, stream.title ?: stringResource(R.string.addon_stream_number, index + 1),
                    null, SettingValue.Action(stringResource(R.string.addon_play)), enabled = !busy,
                    modifier = if (index == 0) Modifier.focusRequester(first) else Modifier, onClick = {
                        load {
                            val url = withContext(Dispatchers.IO) { client.checkedPlaybackUrl(stream.url) }
                            if (profiles.getById(profile)?.isKids != false ||
                                settings.activeProfileId.first() != profile) throw AddonException(AddonError.UNSUPPORTED)
                            onPlay(profile, streamTitle, url)
                        }
                    })
            }
        }
    }
}
