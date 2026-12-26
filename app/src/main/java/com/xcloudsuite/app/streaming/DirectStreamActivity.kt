package com.xcloudsuite.app.streaming

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import coil.load
import com.xcloudsuite.app.MainActivity
import com.xcloudsuite.app.R
import com.xcloudsuite.app.bridge.AndroidExtensionBridge
import com.xcloudsuite.app.bridge.DnrRuleInterceptor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.webrtc.SurfaceViewRenderer
import java.util.Locale

/**
 * Activity Direct xCloud Streaming Native (ala XStreaming):
 * - Skip total halaman web xbox.com/play.
 * - Alur: XCloudAuthClient -> XCloudSessionManager -> XCloudWebRtcClient -> SurfaceViewRenderer.
 * - Hanya memiliki SATU handle tipis di kiri atas yang membuka Quick Control Panel modern (tanpa dot bulat).
 */
class DirectStreamActivity : AppCompatActivity(), XCloudWebRtcClient.Callbacks {

    companion object {
        const val EXTRA_TITLE_ID = "extra_title_id"
        const val EXTRA_GAME_TITLE = "extra_game_title"
        const val EXTRA_HERO_URL = "extra_hero_url"
        const val EXTRA_IS_F2P = "extra_is_f2p"
    }

    private lateinit var surfaceRenderer: SurfaceViewRenderer
    private lateinit var colorFilterOverlay: View
    private lateinit var virtualController: VirtualControllerOverlayView
    private lateinit var statsHudBar: LinearLayout
    private lateinit var statsHudText: TextView

    private lateinit var loadingOverlay: FrameLayout
    private lateinit var loadingHeroImage: ImageView
    private lateinit var loadingGameTitle: TextView
    private lateinit var loadingStatusText: TextView
    private lateinit var btnCancelLoading: Button

    private lateinit var errorOverlay: FrameLayout
    private lateinit var errorBadgeOffering: TextView
    private lateinit var errorBadgeHttp: TextView
    private lateinit var errorBadgeBypass: TextView
    private lateinit var errorDetailText: TextView
    private lateinit var btnToggleRawError: TextView
    private lateinit var errorRawDetailText: TextView
    private lateinit var btnErrorRetry: Button
    private lateinit var btnErrorBypassSettings: Button
    private lateinit var btnErrorCopyLog: Button
    private lateinit var btnErrorHome: Button
    private var lastErrorLog: String = ""

    private lateinit var panelScrim: View
    private lateinit var edgeHandleTab: TextView
    private lateinit var quickControlPanel: LinearLayout
    private lateinit var btnCollapsePanel: TextView
    private lateinit var panelResFpsLabel: TextView
    private lateinit var panelStatusPill: TextView

    private lateinit var tileHome: TextView
    private lateinit var tileCodec: TextView
    private lateinit var tileController: TextView
    private lateinit var tileHud: TextView
    private lateinit var tileSettings: TextView
    private lateinit var tileCloseSession: TextView
    private lateinit var quickSubOptions: LinearLayout
    private lateinit var btnSubEditPad: TextView
    private lateinit var btnSubKbm: TextView

    private lateinit var sliderVolume: SeekBar
    private lateinit var labelVolumeVal: TextView
    private lateinit var sliderBrightness: SeekBar
    private lateinit var labelBrightnessVal: TextView

    private lateinit var authClient: XCloudAuthClient
    private val inputChannel = XCloudInputChannel()
    private var sessionManager: XCloudSessionManager? = null
    private lateinit var webRtcClient: XCloudWebRtcClient

    private var titleId = ""
    private var gameTitle = "Xbox Cloud Gaming"
    private var heroUrl = ""
    private var isF2P = false

    private var targetResolution = "1080p"
    private var preferredCodec = "auto"
    private var maxBitrateMbps = 20
    private var colorProfile = "auto"
    private var regionPreset = "sg"
    private var videoFit = "contain"
    private var kbmEnabled = false
    private var showHud = true
    private var panelExpanded = false
    private var sessionActive = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(R.layout.activity_direct_stream)
        applyImmersiveFullscreen()

        titleId = intent.getStringExtra(EXTRA_TITLE_ID).orEmpty()
        gameTitle = intent.getStringExtra(EXTRA_GAME_TITLE).orEmpty().ifBlank { "Xbox Cloud Gaming" }
        heroUrl = intent.getStringExtra(EXTRA_HERO_URL).orEmpty()
        isF2P = intent.getBooleanExtra(EXTRA_IS_F2P, false)

        loadUserSettings()
        bindViews()
        setupQuickControlPanel()
        setupBackHandler()

        authClient = XCloudAuthClient(this)
        webRtcClient = XCloudWebRtcClient(this, lifecycleScope, inputChannel, this)
        webRtcClient.initRenderer(surfaceRenderer)
        webRtcClient.applyVideoFit(videoFit)
        applyColorProfile(colorProfile)
        virtualController.inputChannel = inputChannel

        // Muat artwork hero di layar loading via Coil
        loadingGameTitle.text = gameTitle
        if (heroUrl.isNotBlank()) {
            loadingHeroImage.load(heroUrl) {
                crossfade(true)
            }
        }

        startDirectStreamingFlow()
    }

    private fun loadUserSettings() {
        val cfg = AndroidExtensionBridge.readConfigObject(this, "xncConfig")
        if (cfg != null) {
            targetResolution = cfg.optString("targetResolution", "1080p")
            preferredCodec = cfg.optString("codec", "auto")
            maxBitrateMbps = cfg.optInt("maxBitrateMbps", 20)
            colorProfile = cfg.optString("colorProfile", "auto")
            regionPreset = DnrRuleInterceptor.normalizeRegionPreset(cfg.optString("regionPreset", "sg"))
            videoFit = cfg.optString("videoFit", "contain")
            showHud = cfg.optBoolean("showHud", true)
        }
        val ctrl = AndroidExtensionBridge.readConfigObject(this, "xvcSettings")
        if (ctrl != null) {
            kbmEnabled = ctrl.optBoolean("keyboardFallback", false)
            inputChannel.deadzone = ctrl.optDouble("deadzone", 0.08).toFloat()
            inputChannel.sensitivity = ctrl.optDouble("stickSensitivity", 1.0).toFloat()
        }
    }

    private fun bindViews() {
        surfaceRenderer = findViewById(R.id.surfaceRenderer)
        colorFilterOverlay = findViewById(R.id.colorFilterOverlay)
        virtualController = findViewById(R.id.virtualController)
        statsHudBar = findViewById(R.id.statsHudBar)
        statsHudText = findViewById(R.id.statsHudText)

        loadingOverlay = findViewById(R.id.loadingOverlay)
        loadingHeroImage = findViewById(R.id.loadingHeroImage)
        loadingGameTitle = findViewById(R.id.loadingGameTitle)
        loadingStatusText = findViewById(R.id.loadingStatusText)
        btnCancelLoading = findViewById(R.id.btnCancelLoading)

        errorOverlay = findViewById(R.id.errorOverlay)
        errorBadgeOffering = findViewById(R.id.errorBadgeOffering)
        errorBadgeHttp = findViewById(R.id.errorBadgeHttp)
        errorBadgeBypass = findViewById(R.id.errorBadgeBypass)
        errorDetailText = findViewById(R.id.errorDetailText)
        btnToggleRawError = findViewById(R.id.btnToggleRawError)
        errorRawDetailText = findViewById(R.id.errorRawDetailText)
        btnErrorRetry = findViewById(R.id.btnErrorRetry)
        btnErrorBypassSettings = findViewById(R.id.btnErrorBypassSettings)
        btnErrorCopyLog = findViewById(R.id.btnErrorCopyLog)
        btnErrorHome = findViewById(R.id.btnErrorHome)

        panelScrim = findViewById(R.id.panelScrim)
        edgeHandleTab = findViewById(R.id.edgeHandleTab)
        quickControlPanel = findViewById(R.id.quickControlPanel)
        btnCollapsePanel = findViewById(R.id.btnCollapsePanel)
        panelResFpsLabel = findViewById(R.id.panelResFpsLabel)
        panelStatusPill = findViewById(R.id.panelStatusPill)

        tileHome = findViewById(R.id.tileHome)
        tileCodec = findViewById(R.id.tileCodec)
        tileController = findViewById(R.id.tileController)
        tileHud = findViewById(R.id.tileHud)
        tileSettings = findViewById(R.id.tileSettings)
        tileCloseSession = findViewById(R.id.tileCloseSession)
        quickSubOptions = findViewById(R.id.quickSubOptions)
        btnSubEditPad = findViewById(R.id.btnSubEditPad)
        btnSubKbm = findViewById(R.id.btnSubKbm)

        sliderVolume = findViewById(R.id.sliderVolume)
        labelVolumeVal = findViewById(R.id.labelVolumeVal)
        sliderBrightness = findViewById(R.id.sliderBrightness)
        labelBrightnessVal = findViewById(R.id.labelBrightnessVal)

        statsHudBar.visibility = if (showHud) View.VISIBLE else View.GONE
        tileCodec.text = "HD\nCodec: $targetResolution"
        btnSubKbm.text = "KB+M: ${if (kbmEnabled) "ON" else "OFF"}"

        // Apply controller theme/opacity/scale from saved settings
        AndroidExtensionBridge.readConfigObject(this, "xvcSettings")?.let { ctrl ->
            virtualController.setTheme(ctrl.optString("theme", "obsidian"))
            virtualController.overlayAlpha = ctrl.optDouble("opacity", 0.78).toFloat()
            virtualController.globalScale = ctrl.optDouble("scale", 1.0).toFloat()
            virtualController.hapticsEnabled = ctrl.optBoolean("haptics", true)
            val vis = ctrl.optBoolean("visible", true) && !(kbmEnabled && ctrl.optBoolean("hideOverlayWhenKbm", false))
            virtualController.visibility = if (vis) View.VISIBLE else View.GONE
        }

        btnCancelLoading.setOnClickListener { closeSessionAndFinish() }
        btnErrorRetry.setOnClickListener {
            loadUserSettings()
            startDirectStreamingFlow()
        }
        btnErrorHome.setOnClickListener { closeSessionAndFinish() }
        btnErrorBypassSettings.setOnClickListener {
            val intent = Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra(MainActivity.EXTRA_OPEN_SETTINGS_TAB, "codec")
                putExtra(MainActivity.EXTRA_OPEN_XNC_SUBTAB, "network")
            }
            startActivity(intent)
            closeSessionAndFinish()
        }
        btnErrorCopyLog.setOnClickListener {
            val cb = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cb.setPrimaryClip(ClipData.newPlainText("xCloud Error Log", lastErrorLog))
            Toast.makeText(this, "Log diagnostik disalin", Toast.LENGTH_SHORT).show()
        }
        btnToggleRawError.setOnClickListener {
            val show = errorRawDetailText.visibility != View.VISIBLE
            errorRawDetailText.visibility = if (show) View.VISIBLE else View.GONE
            btnToggleRawError.text = if (show) "▾ Sembunyikan detail teknis server" else "▸ Lihat detail teknis server"
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun setupQuickControlPanel() {
        var downX = 0f
        edgeHandleTab.setOnTouchListener { _, ev ->
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downX = ev.rawX; true }
                MotionEvent.ACTION_UP -> {
                    if (ev.rawX - downX > 18f || kotlin.math.abs(ev.rawX - downX) <= 18f) {
                        setPanelExpanded(true)
                    }
                    true
                }
                else -> false
            }
        }
        btnCollapsePanel.setOnClickListener { setPanelExpanded(false) }
        panelScrim.setOnClickListener { setPanelExpanded(false) }

        tileHome.setOnClickListener {
            if (sessionActive) {
                AlertDialog.Builder(this)
                    .setTitle("Kembali ke Beranda?")
                    .setMessage("Sesi cloud saat ini akan ditutup agar antrean tidak tersangkut di server Xbox.")
                    .setPositiveButton("Ya, Tutup Sesi") { _, _ -> closeSessionAndFinish() }
                    .setNegativeButton("Lanjut Main", null)
                    .show()
            } else {
                closeSessionAndFinish()
            }
        }

        tileCodec.setOnClickListener {
            // Cycle cepat profil warna / bitrate / resolusi
            val nextProfile = when (colorProfile) {
                "auto" -> "clarity"
                "clarity" -> "bright"
                "bright" -> "vivid"
                "vivid" -> "normal"
                else -> "auto"
            }
            colorProfile = nextProfile
            applyColorProfile(nextProfile)
            val label = when (nextProfile) {
                "clarity" -> "Clarity"
                "bright" -> "Terang Malam"
                "vivid" -> "Vivid"
                "normal" -> "Normal"
                else -> "Auto"
            }
            tileCodec.text = "HD\n$targetResolution · $label"
            Toast.makeText(this, "Profil Warna: $label", Toast.LENGTH_SHORT).show()
        }

        tileController.setOnClickListener {
            quickSubOptions.visibility = if (quickSubOptions.visibility == View.VISIBLE) View.GONE else View.VISIBLE
            val nextVis = virtualController.visibility != View.VISIBLE
            virtualController.visibility = if (nextVis) View.VISIBLE else View.GONE
            tileController.text = if (nextVis) "🎮\nPad: ON" else "🎮\nPad: OFF"
        }

        btnSubEditPad.setOnClickListener {
            virtualController.visibility = View.VISIBLE
            virtualController.editMode = !virtualController.editMode
            btnSubEditPad.text = if (virtualController.editMode) "Selesai Edit" else "Edit Posisi"
            if (virtualController.editMode) setPanelExpanded(false)
        }

        btnSubKbm.setOnClickListener {
            kbmEnabled = !kbmEnabled
            btnSubKbm.text = "KB+M: ${if (kbmEnabled) "ON" else "OFF"}"
            Toast.makeText(this, "Mode KB+M ${if (kbmEnabled) "Aktif" else "Nonaktif"}", Toast.LENGTH_SHORT).show()
        }

        tileHud.setOnClickListener {
            showHud = !showHud
            statsHudBar.visibility = if (showHud) View.VISIBLE else View.GONE
            tileHud.text = if (showHud) "📊\nHUD: ON" else "📊\nHUD: OFF"
        }

        tileSettings.setOnClickListener {
            // Tampilkan quick summary settings dialog tanpa menghentikan stream
            val options = arrayOf(
                "Aspect Ratio: ${if (videoFit == "cover") "Cover (Penuh)" else "Contain (Fit)"}",
                "Mode Edit Posisi Tombol: ${if (virtualController.editMode) "ON" else "OFF"}",
                "Codec Prioritas: ${preferredCodec.uppercase()} ($targetResolution / ${maxBitrateMbps}M)",
                "Tutup & Buka Pengaturan Lengkap"
            )
            AlertDialog.Builder(this)
                .setTitle("Pengaturan Cepat Stream")
                .setItems(options) { _, which ->
                    when (which) {
                        0 -> {
                            videoFit = if (videoFit == "cover") "contain" else "cover"
                            webRtcClient.applyVideoFit(videoFit)
                        }
                        1 -> {
                            virtualController.editMode = !virtualController.editMode
                            setPanelExpanded(false)
                        }
                        3 -> closeSessionAndFinish()
                    }
                }
                .setNegativeButton("Tutup", null)
                .show()
        }

        tileCloseSession.setOnClickListener { closeSessionAndFinish() }

        // Volume Audio slider
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val curVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
        sliderVolume.progress = ((curVol * 100f) / maxVol).toInt().coerceIn(0, 100)
        labelVolumeVal.text = "${sliderVolume.progress}%"
        sliderVolume.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                labelVolumeVal.text = "$progress%"
                webRtcClient.setAudioVolume(progress / 100f)
                if (fromUser) {
                    val target = ((progress / 100f) * maxVol).toInt().coerceIn(0, maxVol)
                    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
                }
            }
            override fun onStartTrackingTouch(sb: SeekBar?) {}
            override fun onStopTrackingTouch(sb: SeekBar?) {}
        })

        // Kecerahan Layar slider
        sliderBrightness.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                val safe = progress.coerceIn(10, 100)
                labelBrightnessVal.text = "$safe%"
                val lp = window.attributes
                lp.screenBrightness = safe / 100f
                window.attributes = lp
            }
            override fun onStartTrackingTouch(sb: SeekBar?) {}
            override fun onStopTrackingTouch(sb: SeekBar?) {}
        })
    }

    private fun setPanelExpanded(expanded: Boolean) {
        panelExpanded = expanded
        if (expanded) {
            edgeHandleTab.visibility = View.GONE
            panelScrim.visibility = View.VISIBLE
            quickControlPanel.visibility = View.VISIBLE
            quickControlPanel.translationX = -60f
            quickControlPanel.alpha = 0f
            quickControlPanel.animate().translationX(0f).alpha(1f).setDuration(180).start()
        } else {
            quickControlPanel.animate().translationX(-60f).alpha(0f).setDuration(140).withEndAction {
                quickControlPanel.visibility = View.GONE
                panelScrim.visibility = View.GONE
                edgeHandleTab.visibility = View.VISIBLE
            }.start()
        }
    }

    private fun applyColorProfile(profile: String) {
        val color = when (profile) {
            "bright" -> Color.argb(26, 255, 250, 230)
            "vivid" -> Color.argb(18, 40, 180, 255)
            "clarity" -> Color.argb(12, 220, 245, 255)
            else -> Color.TRANSPARENT
        }
        colorFilterOverlay.setBackgroundColor(color)
    }

    private fun startDirectStreamingFlow() {
        loadingOverlay.visibility = View.VISIBLE
        errorOverlay.visibility = View.GONE
        loadingStatusText.text = "Mengautentikasi token xCloud..."

        lifecycleScope.launch {
            val bypass = DnrRuleInterceptor.resolveBypassConfig(this@DirectStreamActivity)
            if (titleId.isBlank()) {
                showError(
                    message = "titleId game tidak valid. Silakan pilih game lain dari tab Jelajahi atau Pustaka.",
                    offering = if (isF2P) "xgpuwebf2p" else "xgpuweb",
                    bypassIp = bypass.effectiveIp
                )
                return@launch
            }

            // 1) Pertukaran token berurutan XBL -> XSTS GSSV -> gsToken
            val authRes = authClient.ensureGsSession(isF2P = isF2P, preferredRegionKey = regionPreset)
            if (!authRes.ok || authRes.data == null) {
                val rawBuf = buildString {
                    append("Bypass: ").append(authRes.bypassIp.ifEmpty { "OFF" })
                    append(" | Preset: ").append(bypass.regionPreset)
                    append(" | UA: ").append(authRes.uaLabel.ifEmpty { bypass.uaProfile.label }).append("\n")
                    if (authRes.attempts.isNotEmpty()) {
                        authRes.attempts.forEach { a ->
                            append("[${a.offeringId}] HTTP ${a.httpCode} bypass=${a.bypassIp.ifEmpty { "OFF" }} :: ${a.detail}\n")
                        }
                    } else if (authRes.rawDetail.isNotEmpty()) {
                        append(authRes.rawDetail)
                    } else {
                        append(authRes.errorMessage)
                    }
                }.trim()
                val friendly = when {
                    authRes.httpCode == 403 && !isF2P ->
                        "Server Xbox menolak akses offering (${authRes.offeringId.ifEmpty { "xgpuweb" }}). Periksa Region Bypass atau pastikan akun memiliki langganan Game Pass Ultimate (game F2P seperti Fortnite dapat dimainkan gratis via xgpuwebf2p)."
                    authRes.httpCode == 403 ->
                        "Server Xbox menolak akses offering (${authRes.offeringId.ifEmpty { "xgpuwebf2p" }}). Coba ganti wilayah server atau aktifkan Bypass Region (X-Forwarded-For)."
                    else -> authRes.errorMessage
                }
                showError(
                    message = friendly,
                    offering = authRes.offeringId.ifEmpty { if (isF2P) "xgpuwebf2p" else "xgpuweb" },
                    httpCode = authRes.httpCode,
                    bypassIp = authRes.bypassIp.ifEmpty { bypass.effectiveIp },
                    rawDetail = rawBuf
                )
                return@launch
            }

            val gs = authRes.data
            sessionManager = XCloudSessionManager(gs.baseUrl, gs.gsToken, bypass)

            // 2) Inisiasi sesi play REST API
            loadingStatusText.text = "Menghubungi server (${gs.offeringId})..."
            val startRes = sessionManager!!.startPlaySession(
                titleId = titleId,
                targetResolution = targetResolution,
                osProfile = bypass.uaProfile.osName
            )
            if (startRes.isFailure) {
                showError(
                    message = startRes.exceptionOrNull()?.message ?: "Gagal memulai sesi cloud.",
                    offering = gs.offeringId,
                    bypassIp = bypass.effectiveIp
                )
                return@launch
            }

            sessionActive = true

            // 3) Polling status antrean / provisioning
            val readyRes = sessionManager!!.pollUntilReady(maxWaitSec = 180) { update ->
                runOnUiThread {
                    loadingStatusText.text = update.message
                }
            }
            if (readyRes.isFailure) {
                showError(
                    message = readyRes.exceptionOrNull()?.message ?: "Gagal menyiapkan mesin cloud.",
                    offering = gs.offeringId,
                    bypassIp = bypass.effectiveIp
                )
                return@launch
            }

            // 4) Negosiasi WebRTC native (Offer/Answer + ICE + DataChannels)
            webRtcClient.connect(
                sessionManager = sessionManager!!,
                preferredCodec = preferredCodec,
                maxBitrateMbps = maxBitrateMbps
            )
        }
    }

    private fun showError(
        message: String,
        offering: String = if (isF2P) "xgpuwebf2p" else "xgpuweb",
        httpCode: Int = 0,
        bypassIp: String = "",
        rawDetail: String = ""
    ) {
        val effBypass = bypassIp.ifEmpty { "OFF" }
        val effHttp = if (httpCode > 0) httpCode.toString() else "—"
        lastErrorLog = "Game: $gameTitle ($titleId)\nOffering: $offering\nHTTP: $effHttp\nBypass: $effBypass\nMessage: $message\nDetail:\n${rawDetail.ifEmpty { message }}"
        runOnUiThread {
            loadingOverlay.visibility = View.GONE
            errorOverlay.visibility = View.VISIBLE
            errorBadgeOffering.text = "Offering: $offering"
            errorBadgeHttp.text = "HTTP: $effHttp"
            errorBadgeBypass.text = "Bypass: $effBypass"
            errorDetailText.text = message
            errorRawDetailText.text = rawDetail.ifEmpty { message }
            errorRawDetailText.visibility = View.GONE
            btnToggleRawError.text = "▸ Lihat detail teknis server"
        }
    }

    private fun closeSessionAndFinish() {
        val sm = sessionManager
        sessionActive = false
        lifecycleScope.launch(Dispatchers.IO) {
            sm?.terminateSession()
        }
        webRtcClient.release()
        finish()
    }

    // ==================== XCloudWebRtcClient.Callbacks ====================

    override fun onStateChanged(state: String, message: String) {
        runOnUiThread {
            loadingStatusText.text = message
            if (state == "connected") {
                loadingOverlay.visibility = View.GONE
            }
        }
    }

    override fun onVideoReady() {
        runOnUiThread {
            loadingOverlay.visibility = View.GONE
            errorOverlay.visibility = View.GONE
        }
    }

    override fun onStatsUpdated(stats: XCloudWebRtcClient.StreamStats) {
        runOnUiThread {
            val resLabel = if (stats.height > 0) "${stats.height}p" else targetResolution
            val bitrateStr = String.format(Locale.US, "%.1f", stats.bitrateMbps)
            val lossStr = String.format(Locale.US, "%.1f", stats.packetLossPct)
            val jitterStr = String.format(Locale.US, "%.1f", stats.jitterMs)
            val decStr = String.format(Locale.US, "%.1f", stats.decodeTimeMs)

            statsHudText.text = "$resLabel · ${stats.fps} FPS · ${bitrateStr} Mbps · Ping ${stats.rttMs}ms · Loss ${lossStr}% · Jitter ${jitterStr}ms · Dec ${decStr}ms"
            panelResFpsLabel.text = "$resLabel ${stats.fps}FPS · ${stats.codec}"

            // Color-coded status pill
            val pill = GradientDrawable().apply {
                cornerRadius = 999f
                setStroke((1f * resources.displayMetrics.density).toInt(), when {
                    stats.rttMs >= 110 || stats.packetLossPct >= 3.0 -> Color.parseColor("#88F87171")
                    stats.rttMs >= 50 || stats.packetLossPct >= 1.0 -> Color.parseColor("#88FBBF24")
                    else -> Color.parseColor("#6634D399")
                })
                setColor(when {
                    stats.rttMs >= 110 || stats.packetLossPct >= 3.0 -> Color.parseColor("#33EF4444")
                    stats.rttMs >= 50 || stats.packetLossPct >= 1.0 -> Color.parseColor("#33F59E0B")
                    else -> Color.parseColor("#2610B981")
                })
            }
            panelStatusPill.background = pill
            when {
                stats.rttMs >= 110 || stats.packetLossPct >= 3.0 -> {
                    panelStatusPill.text = "Koneksi Buruk / Packet Loss ${lossStr}% • Ping ${stats.rttMs}ms"
                    panelStatusPill.setTextColor(Color.parseColor("#FECACA"))
                }
                stats.rttMs >= 50 || stats.packetLossPct >= 1.0 -> {
                    panelStatusPill.text = "Koneksi Sedang • Latensi: ${stats.rttMs}ms"
                    panelStatusPill.setTextColor(Color.parseColor("#FDE68A"))
                }
                else -> {
                    panelStatusPill.text = "Streaming Lancar • Latensi: ${stats.rttMs}ms"
                    panelStatusPill.setTextColor(Color.parseColor("#A7F3D0"))
                }
            }
        }
    }

    override fun onError(message: String) {
        showError(message)
    }

    // ==================== Hardware Gamepad & KB+M Input ====================

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (inputChannel.handleHardwareKeyEvent(keyCode, pressed = true, kbmEnabled = kbmEnabled)) {
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean {
        if (inputChannel.handleHardwareKeyEvent(keyCode, pressed = false, kbmEnabled = kbmEnabled)) {
            return true
        }
        return super.onKeyUp(keyCode, event)
    }

    override fun onGenericMotionEvent(event: MotionEvent?): Boolean {
        if (event != null && inputChannel.handleGenericMotionEvent(event)) {
            return true
        }
        return super.onGenericMotionEvent(event)
    }

    private fun setupBackHandler() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (panelExpanded) {
                    setPanelExpanded(false)
                } else {
                    setPanelExpanded(true)
                }
            }
        })
    }

    private fun applyImmersiveFullscreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.insetsController?.let { c ->
                c.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                c.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_FULLSCREEN
                )
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersiveFullscreen()
    }

    override fun onDestroy() {
        val sm = sessionManager
        if (sessionActive && sm != null) {
            sessionActive = false
            Thread {
                try {
                    kotlinx.coroutines.runBlocking { sm.terminateSession() }
                } catch (_: Exception) {}
            }.start()
        }
        webRtcClient.release()
        super.onDestroy()
    }
}
