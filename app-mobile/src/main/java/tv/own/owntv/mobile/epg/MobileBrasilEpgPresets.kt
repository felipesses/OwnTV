package tv.own.owntv.mobile.epg

import android.annotation.SuppressLint
import android.content.Context
import tv.own.owntv.core.epg.EpgSourceStore
import tv.own.owntv.core.settings.EpgAutoRefresh
import tv.own.owntv.core.settings.EpgRefresh
import tv.own.owntv.core.settings.SettingsRepository
import tv.own.owntv.mobile.R
import tv.own.owntv.mobile.ui.screens.settings.EpgSourcesViewModel

/**
 * Built-in Brazilian EPG integration (EPG-Scrapper-BR + NexusTV GZIP pipeline)
 * and first-run pt-BR default locale bootstrap for Android phones and tablets.
 */
object MobileBrasilEpgPresets {

    private const val LOCALE_PREFS = "owntv_locale"
    private const val KEY_UI_LANGUAGE = "ui_language"
    private const val DEFAULT_LOCALE_TAG = "pt-BR"

    private const val SEED_PREFS = "nexustv_epg_seed"
    private const val KEY_SEEDED = "br_epg_seeded_v1"

    const val URL_BR_FULL_GZ =
        "https://github.com/felipesses/OwnTV/releases/download/epg-latest/epg-br.xml.gz"
    const val URL_BR_UFC_GZ =
        "https://github.com/felipesses/OwnTV/releases/download/epg-latest/epg-ufc.xml.gz"
    const val URL_BR_MIRROR_XML =
        "https://raw.githubusercontent.com/marcoshimselfxd/EPG-Scrapper-BR/main/epg.xml"

    @SuppressLint("ApplySharedPref")
    fun ensureDefaultPtBrLocale(context: Context) {
        runCatching {
            val prefs = context.getSharedPreferences(LOCALE_PREFS, Context.MODE_PRIVATE)
            if (!prefs.contains(KEY_UI_LANGUAGE)) {
                prefs.edit().putString(KEY_UI_LANGUAGE, DEFAULT_LOCALE_TAG).commit()
            }
        }
    }

    suspend fun seedIfFirstRun(
        context: Context,
        store: EpgSourceStore,
        settings: SettingsRepository,
    ) {
        val prefs = context.getSharedPreferences(SEED_PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean(KEY_SEEDED, false)) return
        val source = store.ensure(
            name = context.getString(R.string.epg_preset_br_full),
            url = URL_BR_FULL_GZ,
        )
        settings.setEpgAutoRefresh(source.id, EpgRefresh(EpgAutoRefresh.HOURS_12))
        prefs.edit().putBoolean(KEY_SEEDED, true).apply()
    }

    fun options(context: Context): List<EpgSourcesViewModel.PlaylistEpg> = listOf(
        EpgSourcesViewModel.PlaylistEpg(
            name = context.getString(R.string.epg_preset_br_full),
            url = URL_BR_FULL_GZ,
        ),
        EpgSourcesViewModel.PlaylistEpg(
            name = context.getString(R.string.epg_preset_br_ufc),
            url = URL_BR_UFC_GZ,
        ),
        EpgSourcesViewModel.PlaylistEpg(
            name = context.getString(R.string.epg_preset_br_mirror),
            url = URL_BR_MIRROR_XML,
        ),
    )
}
