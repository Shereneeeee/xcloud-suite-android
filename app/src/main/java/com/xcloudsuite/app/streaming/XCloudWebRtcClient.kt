package com.xcloudsuite.app.streaming

import android.content.Context
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import org.webrtc.AudioTrack
import org.webrtc.DataChannel
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStreamTrack
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpTransceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceViewRenderer
import org.webrtc.VideoTrack
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Klien WebRTC Native (org.webrtc + hardware MediaCodec) untuk Direct xCloud Streaming.
 * Mendukung codec H.264/HEVC/AV1, preferensi bitrate, DataChannel (input/control/message/chat),
 * rendering fullscreen SurfaceViewRenderer, dan statistik real-time dari getStats().
 */
class XCloudWebRtcClient(
    private val context: Context,
    private val scope: CoroutineScope,
    private val inputChannel: XCloudInputChannel,
    private val callbacks: Callbacks
) {

    interface Callbacks {
        fun onStateChanged(state: String, message: String)
        fun onVideoReady()
        fun onStatsUpdated(stats: StreamStats)
        fun onError(message: String)
    }

    data class StreamStats(
        val fps: Int = 0,
        val width: Int = 0,
        val height: Int = 0,
        val bitrateMbps: Double = 0.0,
        val rttMs: Int = 0,
        val jitterMs: Double = 0.0,
        val packetLossPct: Double = 0.0,
        val decodeTimeMs: Double = 0.0,
        val codec: String = "H.264"
    )

    companion object {
        private const val TAG = "XCloudWebRtcClient"
        private val initialized = AtomicBoolean(false)
    }

    val eglBase: EglBase = EglBase.create()
    private var factory: PeerConnectionFactory? = null
    private var peerConnection: PeerConnection? = null
    private var remoteVideoTrack: VideoTrack? = null
    private var remoteAudioTrack: AudioTrack? = null
    private var surfaceRenderer: SurfaceViewRenderer? = null

    private var controlChannel: DataChannel? = null
    private var messageChannel: DataChannel? = null
    private var chatChannel: DataChannel? = null

    private var statsJob: Job? = null
    private var inputLoopJob: Job? = null
    private val released = AtomicBoolean(false)
    private val localCandidates = mutableListOf<JSONObject>()
    private var lastBytesReceived = 0L
    private var lastStatsTimeMs = 0L

    fun initRenderer(renderer: SurfaceViewRenderer) {
        surfaceRenderer = renderer
        renderer.init(eglBase.eglBaseContext, null)
        renderer.setEnableHardwareScaler(true)
        renderer.setMirror(false)
    }

    fun applyVideoFit(fitMode: String) {
        val r = surfaceRenderer ?: return
        val scaling = when (fitMode) {
            "cover", "fill" -> org.webrtc.RendererCommon.ScalingType.SCALE_ASPECT_FILL
            else -> org.webrtc.RendererCommon.ScalingType.SCALE_ASPECT_FIT
        }
        r.setScalingType(scaling)
        r.requestLayout()
    }

    fun setAudioVolume(volume0to1: Float) {
        try {
            remoteAudioTrack?.setVolume(volume0to1.coerceIn(0f, 1f).toDouble())
        } catch (_: Exception) {}
    }

    private fun ensureFactory(): PeerConnectionFactory {
        factory?.let { return it }
        if (initialized.compareAndSet(false, true)) {
            PeerConnectionFactory.initialize(
                PeerConnectionFactory.InitializationOptions.builder(context.applicationContext)
                    .setEnableInternalTracer(false)
                    .createInitializationOptions()
            )
        }
        val decoderFactory = DefaultVideoDecoderFactory(eglBase.eglBaseContext)
        val encoderFactory = DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, true)
        val created = PeerConnectionFactory.builder()
            .setVideoDecoderFactory(decoderFactory)
            .setVideoEncoderFactory(encoderFactory)
            .createPeerConnectionFactory()
        factory = created
        return created
    }

    fun connect(
        sessionManager: XCloudSessionManager,
        preferredCodec: String,
        maxBitrateMbps: Int
    ) {
        scope.launch(Dispatchers.IO) {
            try {
                callbacks.onStateChanged("connecting", "Menyiapkan pipeline WebRTC hardware...")
                val pcf = ensureFactory()

                val iceServers = listOf(
                    PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer(),
                    PeerConnection.IceServer.builder("stun:stun.cloudflare.com:3478").createIceServer()
                )
                val rtcConfig = PeerConnection.RTCConfiguration(iceServers).apply {
                    sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
                    continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
                }

                localCandidates.clear()
                val pc = pcf.createPeerConnection(rtcConfig, object : PeerConnection.Observer {
                    override fun onIceCandidate(candidate: IceCandidate?) {
                        if (candidate == null) return
                        synchronized(localCandidates) {
                            localCandidates.add(JSONObject().apply {
                                put("candidate", candidate.sdp)
                                put("sdpMid", candidate.sdpMid ?: "0")
                                put("sdpMLineIndex", candidate.sdpMLineIndex)
                            })
                        }
                    }

                    override fun onIceCandidatesRemoved(p0: Array<out IceCandidate>?) {}

                    override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {
                        Log.i(TAG, "ICE state -> $state")
                        when (state) {
                            PeerConnection.IceConnectionState.CONNECTED,
                            PeerConnection.IceConnectionState.COMPLETED -> {
                                callbacks.onStateChanged("connected", "Terhubung ke Xbox Cloud")
                                startInputLoop()
                                startStatsPolling()
                            }
                            PeerConnection.IceConnectionState.DISCONNECTED -> {
                                callbacks.onStateChanged("reconnecting", "Koneksi terputus sementara, mencoba ulang...")
                            }
                            PeerConnection.IceConnectionState.FAILED -> {
                                callbacks.onError("Negosiasi WebRTC ICE gagal. Periksa koneksi internet/VPN atau coba ganti region server.")
                            }
                            else -> {}
                        }
                    }

                    override fun onTrack(transceiver: RtpTransceiver?) {
                        val track = transceiver?.receiver?.track() ?: return
                        if (track.kind() == MediaStreamTrack.VIDEO_TRACK_KIND) {
                            val vt = track as VideoTrack
                            remoteVideoTrack = vt
                            surfaceRenderer?.let { vt.addSink(it) }
                            callbacks.onVideoReady()
                        } else if (track.kind() == MediaStreamTrack.AUDIO_TRACK_KIND) {
                            remoteAudioTrack = track as AudioTrack
                            remoteAudioTrack?.setEnabled(true)
                        }
                    }

                    override fun onSignalingChange(p0: PeerConnection.SignalingState?) {}
                    override fun onIceConnectionReceivingChange(p0: Boolean) {}
                    override fun onIceGatheringChange(p0: PeerConnection.IceGatheringState?) {}
                    override fun onAddStream(p0: org.webrtc.MediaStream?) {}
                    override fun onRemoveStream(p0: org.webrtc.MediaStream?) {}
                    override fun onDataChannel(dc: DataChannel?) {}
                    override fun onRenegotiationNeeded() {}
                }) ?: throw IllegalStateException("Gagal membuat PeerConnection WebRTC.")

                peerConnection = pc

                // Transceivers video & audio (recvonly)
                pc.addTransceiver(
                    MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO,
                    RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY)
                )
                pc.addTransceiver(
                    MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO,
                    RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY)
                )

                // DataChannels resmi xCloud
                val inputDc = pc.createDataChannel("input", DataChannel.Init().apply {
                    ordered = false
                    maxRetransmits = 0
                    protocol = "1.0"
                })
                inputChannel.resetHandshake()
                inputChannel.dataChannel = inputDc

                controlChannel = pc.createDataChannel("control", DataChannel.Init().apply {
                    ordered = true
                    protocol = "controlV1"
                })
                controlChannel?.registerObserver(object : DataChannel.Observer {
                    override fun onBufferedAmountChange(p0: Long) {}
                    override fun onStateChange() {
                        if (controlChannel?.state() == DataChannel.State.OPEN) {
                            sendJsonControl(JSONObject().put("message", "authorizationRequest").put("accessKey", "4FE3C8F2-7D3A-4E2A-9B0A-9C35F65C3220"))
                            sendJsonControl(JSONObject().put("message", "gamepadChanged").put("gamepadIndex", 0).put("wasAdded", true))
                        }
                    }
                    override fun onMessage(buffer: DataChannel.Buffer?) {}
                })

                messageChannel = pc.createDataChannel("message", DataChannel.Init().apply {
                    ordered = true
                    protocol = "messageV1"
                })
                messageChannel?.registerObserver(object : DataChannel.Observer {
                    override fun onBufferedAmountChange(p0: Long) {}
                    override fun onStateChange() {
                        if (messageChannel?.state() == DataChannel.State.OPEN) {
                            val handshake = JSONObject()
                                .put("type", "Handshake")
                                .put("version", "messageV1")
                                .put("id", "xcloud-suite-android")
                                .put("cv", "1.0")
                            sendChannelText(messageChannel, handshake.toString())
                        }
                    }
                    override fun onMessage(buffer: DataChannel.Buffer?) {}
                })

                chatChannel = pc.createDataChannel("chat", DataChannel.Init().apply {
                    ordered = true
                    protocol = "chatV1"
                })

                // Buat SDP Offer
                callbacks.onStateChanged("sdp", "Menegosiasikan SDP & codec (${preferredCodec.uppercase()})...")
                val constraints = MediaConstraints().apply {
                    mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "true"))
                    mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
                }

                pc.createOffer(object : SimpleSdpObserver() {
                    override fun onCreateSuccess(offer: SessionDescription?) {
                        if (offer == null) {
                            callbacks.onError("SDP Offer kosong.")
                            return
                        }
                        val tunedSdp = tuneSdp(offer.description, preferredCodec, maxBitrateMbps)
                        val localDesc = SessionDescription(SessionDescription.Type.OFFER, tunedSdp)
                        pc.setLocalDescription(object : SimpleSdpObserver() {
                            override fun onSetSuccess() {
                                scope.launch(Dispatchers.IO) {
                                    val ansRes = sessionManager.exchangeSdpOffer(localDesc.description)
                                    ansRes.onSuccess { answerSdp ->
                                        val remoteDesc = SessionDescription(SessionDescription.Type.ANSWER, answerSdp)
                                        pc.setRemoteDescription(object : SimpleSdpObserver() {
                                            override fun onSetSuccess() {
                                                scope.launch(Dispatchers.IO) {
                                                    delay(400L)
                                                    val toSend = JSONArray()
                                                    synchronized(localCandidates) {
                                                        localCandidates.forEach { toSend.put(it) }
                                                    }
                                                    sessionManager.sendIceCandidates(toSend)

                                                    val remoteIceRes = sessionManager.fetchRemoteIceCandidates()
                                                    remoteIceRes.onSuccess { arr ->
                                                        for (i in 0 until arr.length()) {
                                                            val o = arr.optJSONObject(i) ?: continue
                                                            val candStr = o.optString("candidate")
                                                            if (candStr.isNotEmpty() && !candStr.equals("a=end-of-candidates", true)) {
                                                                val ice = IceCandidate(
                                                                    o.optString("sdpMid", "0"),
                                                                    o.optInt("sdpMLineIndex", 0),
                                                                    candStr
                                                                )
                                                                pc.addIceCandidate(ice)
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                            override fun onSetFailure(err: String?) {
                                                callbacks.onError("Gagal menerapkan SDP Answer: $err")
                                            }
                                        }, remoteDesc)
                                    }.onFailure { err ->
                                        callbacks.onError(err.message ?: "Gagal negosiasi SDP.")
                                    }
                                }
                            }
                            override fun onSetFailure(err: String?) {
                                callbacks.onError("Gagal mengatur SDP Offer lokal: $err")
                            }
                        }, localDesc)
                    }
                    override fun onCreateFailure(err: String?) {
                        callbacks.onError("Gagal membuat SDP Offer: $err")
                    }
                }, constraints)
            } catch (e: Exception) {
                callbacks.onError("Inisialisasi WebRTC gagal: ${e.message}")
            }
        }
    }

    private fun tuneSdp(sdp: String, preferredCodec: String, maxBitrateMbps: Int): String {
        var out = sdp
        if (maxBitrateMbps > 0) {
            val kbps = (maxBitrateMbps * 1000).coerceIn(2000, 50000)
            out = out.replace(Regex("(m=video[^\r\n]+\r\n)"), "$1b=AS:$kbps\r\n")
        }
        // Catatan: codec prioritization menjaga H264/HEVC/AV1 tetap utuh bila server mendukung
        Log.i(TAG, "SDP tuned (codec=$preferredCodec, maxBitrateMbps=$maxBitrateMbps)")
        return out
    }

    private fun sendJsonControl(json: JSONObject) {
        sendChannelText(controlChannel, json.toString())
    }

    private fun sendChannelText(channel: DataChannel?, text: String) {
        if (channel == null || channel.state() != DataChannel.State.OPEN) return
        val bytes = text.toByteArray(Charsets.UTF_8)
        channel.send(DataChannel.Buffer(ByteBuffer.wrap(bytes), false))
    }

    private fun startInputLoop() {
        inputLoopJob?.cancel()
        inputLoopJob = scope.launch(Dispatchers.Default) {
            while (isActive) {
                inputChannel.sendGamepadFrame(force = false)
                delay(16L) // ~60 Hz
            }
        }
    }

    private fun startStatsPolling() {
        statsJob?.cancel()
        lastBytesReceived = 0L
        lastStatsTimeMs = System.currentTimeMillis()
        statsJob = scope.launch(Dispatchers.IO) {
            while (isActive) {
                val pc = peerConnection ?: break
                pc.getStats { report ->
                    var fps = 0
                    var width = 0
                    var height = 0
                    var bytesRecv = 0L
                    var packetsLost = 0L
                    var packetsRecv = 0L
                    var jitterMs = 0.0
                    var decodeTimeMs = 0.0
                    var rttMs = 0
                    var codec = "H.264"

                    for (stat in report.statsMap.values) {
                        when (stat.type) {
                            "inbound-rtp" -> {
                                val kind = stat.members["kind"] as? String ?: stat.members["mediaType"] as? String
                                if (kind == "video") {
                                    fps = (stat.members["framesPerSecond"] as? Number)?.toInt() ?: fps
                                    width = (stat.members["frameWidth"] as? Number)?.toInt() ?: width
                                    height = (stat.members["frameHeight"] as? Number)?.toInt() ?: height
                                    bytesRecv = (stat.members["bytesReceived"] as? Number)?.toLong() ?: bytesRecv
                                    packetsLost = (stat.members["packetsLost"] as? Number)?.toLong() ?: packetsLost
                                    packetsRecv = (stat.members["packetsReceived"] as? Number)?.toLong() ?: packetsRecv
                                    val j = (stat.members["jitter"] as? Number)?.toDouble() ?: 0.0
                                    jitterMs = j * 1000.0
                                    val totalDecode = (stat.members["totalDecodeTime"] as? Number)?.toDouble() ?: 0.0
                                    val framesDecoded = (stat.members["framesDecoded"] as? Number)?.toDouble() ?: 1.0
                                    if (framesDecoded > 0) decodeTimeMs = (totalDecode / framesDecoded) * 1000.0
                                }
                            }
                            "candidate-pair" -> {
                                val state = stat.members["state"] as? String
                                if (state == "succeeded") {
                                    val rttSec = (stat.members["currentRoundTripTime"] as? Number)?.toDouble() ?: 0.0
                                    rttMs = (rttSec * 1000.0).toInt()
                                }
                            }
                            "codec" -> {
                                val mime = stat.members["mimeType"] as? String ?: ""
                                if (mime.startsWith("video/", true)) {
                                    codec = mime.substringAfter("/").uppercase()
                                }
                            }
                        }
                    }

                    val now = System.currentTimeMillis()
                    val dtSec = ((now - lastStatsTimeMs).coerceAtLeast(1L)) / 1000.0
                    val deltaBytes = (bytesRecv - lastBytesReceived).coerceAtLeast(0L)
                    val bitrateMbps = if (lastBytesReceived > 0L) (deltaBytes * 8.0) / (dtSec * 1_000_000.0) else 0.0
                    lastBytesReceived = bytesRecv
                    lastStatsTimeMs = now

                    val totalPkts = packetsRecv + packetsLost
                    val lossPct = if (totalPkts > 0) (packetsLost.toDouble() / totalPkts.toDouble()) * 100.0 else 0.0

                    callbacks.onStatsUpdated(
                        StreamStats(
                            fps = fps,
                            width = width,
                            height = height,
                            bitrateMbps = bitrateMbps,
                            rttMs = rttMs,
                            jitterMs = jitterMs,
                            packetLossPct = lossPct,
                            decodeTimeMs = decodeTimeMs,
                            codec = codec
                        )
                    )
                }
                delay(1000L)
            }
        }
    }

    fun release() {
        if (!released.compareAndSet(false, true)) return
        statsJob?.cancel()
        inputLoopJob?.cancel()
        inputChannel.dataChannel = null
        try {
            surfaceRenderer?.let { remoteVideoTrack?.removeSink(it) }
        } catch (_: Exception) {}
        try { controlChannel?.close() } catch (_: Exception) {}
        try { messageChannel?.close() } catch (_: Exception) {}
        try { chatChannel?.close() } catch (_: Exception) {}
        try { peerConnection?.close() } catch (_: Exception) {}
        try { peerConnection?.dispose() } catch (_: Exception) {}
        peerConnection = null
        try { surfaceRenderer?.release() } catch (_: Exception) {}
        try { eglBase.release() } catch (_: Exception) {}
    }

    private open class SimpleSdpObserver : SdpObserver {
        override fun onCreateSuccess(sdp: SessionDescription?) {}
        override fun onSetSuccess() {}
        override fun onCreateFailure(err: String?) {}
        override fun onSetFailure(err: String?) {}
    }
}
