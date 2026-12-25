package com.xcloudsuite.app.streaming

import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import org.webrtc.DataChannel
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.abs

/**
 * Serializer binary xCloud untuk DataChannel `input` (60 Hz) serta penggabungan
 * state dari Virtual Touch Controller, Gamepad fisik Android, dan Keyboard + Mouse.
 */
class XCloudInputChannel {

    data class GamepadState(
        var a: Boolean = false,
        var b: Boolean = false,
        var x: Boolean = false,
        var y: Boolean = false,
        var lb: Boolean = false,
        var rb: Boolean = false,
        var lt: Float = 0f,
        var rt: Float = 0f,
        var view: Boolean = false,
        var menu: Boolean = false,
        var guide: Boolean = false,
        var l3: Boolean = false,
        var r3: Boolean = false,
        var dpadUp: Boolean = false,
        var dpadDown: Boolean = false,
        var dpadLeft: Boolean = false,
        var dpadRight: Boolean = false,
        var lsX: Float = 0f,
        var lsY: Float = 0f,
        var rsX: Float = 0f,
        var rsY: Float = 0f
    ) {
        fun buttonsMask(): Int {
            var m = 0
            if (guide) m = m or 0x0001
            if (menu) m = m or 0x0004
            if (view) m = m or 0x0008
            if (a) m = m or 0x0010
            if (b) m = m or 0x0020
            if (x) m = m or 0x0040
            if (y) m = m or 0x0080
            if (dpadUp) m = m or 0x0100
            if (dpadDown) m = m or 0x0200
            if (dpadLeft) m = m or 0x0400
            if (dpadRight) m = m or 0x0800
            if (lb) m = m or 0x1000
            if (rb) m = m or 0x2000
            if (l3) m = m or 0x4000
            if (r3) m = m or 0x8000
            return m
        }
    }

    private val virtualState = GamepadState()
    private val hardwareState = GamepadState()
    private val kbmState = GamepadState()

    private val seq = AtomicInteger(0)
    private var metadataSent = false
    private var lastSentMs = 0L

    @Volatile
    var dataChannel: DataChannel? = null

    @Volatile
    var deadzone: Float = 0.08f

    @Volatile
    var sensitivity: Float = 1.0f

    fun updateVirtual(block: (GamepadState) -> Unit) {
        synchronized(virtualState) { block(virtualState) }
    }

    fun sendMetadataHandshakeIfNeeded() {
        val dc = dataChannel ?: return
        if (dc.state() != DataChannel.State.OPEN || metadataSent) return
        metadataSent = true
        // Metadata Report (reportType = 0x08): memberi tahu xCloud maxTouchPoints & 1 controller aktif
        val buf = ByteBuffer.allocate(16).order(ByteOrder.LITTLE_ENDIAN)
        buf.put(0x08.toByte()) // Report type: Metadata
        buf.putInt(0)          // sequence
        buf.put(1.toByte())    // gamepad count = 1
        buf.put(10.toByte())   // maxTouchPoints
        buf.put(0.toByte())    // flags
        buf.flip()
        dc.send(DataChannel.Buffer(buf, true))
    }

    fun resetHandshake() {
        metadataSent = false
    }

    fun sendGamepadFrame(force: Boolean = false) {
        val dc = dataChannel ?: return
        if (dc.state() != DataChannel.State.OPEN) return

        val now = System.currentTimeMillis()
        if (!force && (now - lastSentMs) < 15L) return // ~60 Hz throttle
        lastSentMs = now

        sendMetadataHandshakeIfNeeded()

        val merged = mergeStates()
        val buf = ByteBuffer.allocate(34).order(ByteOrder.LITTLE_ENDIAN)
        buf.put(0x02.toByte())                        // Report type: Gamepad
        buf.putInt(seq.incrementAndGet())             // Sequence ID
        buf.putLong(now)                              // Timestamp ms
        buf.put(0x01.toByte())                        // Gamepad index bitmask (slot 0)
        buf.putShort(merged.buttonsMask().toShort())  // Button bitmask (UInt16)
        buf.putShort(toAxisInt16(merged.lsX))         // Left Stick X
        buf.putShort(toAxisInt16(-merged.lsY))        // Left Stick Y (invert screen Y)
        buf.putShort(toAxisInt16(merged.rsX))         // Right Stick X
        buf.putShort(toAxisInt16(-merged.rsY))        // Right Stick Y
        buf.putShort(toTriggerUInt16(merged.lt))      // Left Trigger
        buf.putShort(toTriggerUInt16(merged.rt))      // Right Trigger
        buf.putInt(0)                                 // Physicality / reserved
        buf.flip()

        try {
            dc.send(DataChannel.Buffer(buf, true))
        } catch (_: Exception) {}
    }

    fun handleHardwareKeyEvent(keyCode: Int, pressed: Boolean, kbmEnabled: Boolean): Boolean {
        var handled = false
        synchronized(hardwareState) {
            when (keyCode) {
                KeyEvent.KEYCODE_BUTTON_A -> { hardwareState.a = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_B -> { hardwareState.b = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_X -> { hardwareState.x = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_Y -> { hardwareState.y = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_L1 -> { hardwareState.lb = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_R1 -> { hardwareState.rb = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_L2 -> { hardwareState.lt = if (pressed) 1f else 0f; handled = true }
                KeyEvent.KEYCODE_BUTTON_R2 -> { hardwareState.rt = if (pressed) 1f else 0f; handled = true }
                KeyEvent.KEYCODE_BUTTON_THUMBL -> { hardwareState.l3 = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_THUMBR -> { hardwareState.r3 = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_START -> { hardwareState.menu = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_SELECT -> { hardwareState.view = pressed; handled = true }
                KeyEvent.KEYCODE_BUTTON_MODE -> { hardwareState.guide = pressed; handled = true }
                KeyEvent.KEYCODE_DPAD_UP -> { hardwareState.dpadUp = pressed; handled = true }
                KeyEvent.KEYCODE_DPAD_DOWN -> { hardwareState.dpadDown = pressed; handled = true }
                KeyEvent.KEYCODE_DPAD_LEFT -> { hardwareState.dpadLeft = pressed; handled = true }
                KeyEvent.KEYCODE_DPAD_RIGHT -> { hardwareState.dpadRight = pressed; handled = true }
            }
        }
        if (!handled && kbmEnabled) {
            synchronized(kbmState) {
                when (keyCode) {
                    KeyEvent.KEYCODE_W -> { kbmState.lsY = if (pressed) -1f else 0f; handled = true }
                    KeyEvent.KEYCODE_S -> { kbmState.lsY = if (pressed) 1f else 0f; handled = true }
                    KeyEvent.KEYCODE_A -> { kbmState.lsX = if (pressed) -1f else 0f; handled = true }
                    KeyEvent.KEYCODE_D -> { kbmState.lsX = if (pressed) 1f else 0f; handled = true }
                    KeyEvent.KEYCODE_SPACE -> { kbmState.a = pressed; handled = true }
                    KeyEvent.KEYCODE_C -> { kbmState.b = pressed; handled = true }
                    KeyEvent.KEYCODE_R -> { kbmState.x = pressed; handled = true }
                    KeyEvent.KEYCODE_F -> { kbmState.y = pressed; handled = true }
                    KeyEvent.KEYCODE_Q -> { kbmState.lb = pressed; handled = true }
                    KeyEvent.KEYCODE_E -> { kbmState.rb = pressed; handled = true }
                    KeyEvent.KEYCODE_SHIFT_LEFT -> { kbmState.l3 = pressed; handled = true }
                    KeyEvent.KEYCODE_TAB -> { kbmState.view = pressed; handled = true }
                    KeyEvent.KEYCODE_ENTER -> { kbmState.menu = pressed; handled = true }
                    KeyEvent.KEYCODE_G -> { kbmState.guide = pressed; handled = true }
                }
            }
        }
        if (handled) sendGamepadFrame(force = true)
        return handled
    }

    fun handleGenericMotionEvent(event: MotionEvent): Boolean {
        val isJoystick = (event.source and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK ||
            (event.source and InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
        if (!isJoystick || event.action != MotionEvent.ACTION_MOVE) return false

        synchronized(hardwareState) {
            hardwareState.lsX = applyDeadzone(event.getAxisValue(MotionEvent.AXIS_X))
            hardwareState.lsY = applyDeadzone(event.getAxisValue(MotionEvent.AXIS_Y))
            hardwareState.rsX = applyDeadzone(event.getAxisValue(MotionEvent.AXIS_Z))
            hardwareState.rsY = applyDeadzone(event.getAxisValue(MotionEvent.AXIS_RZ))
            val hatX = event.getAxisValue(MotionEvent.AXIS_HAT_X)
            val hatY = event.getAxisValue(MotionEvent.AXIS_HAT_Y)
            hardwareState.dpadLeft = hatX < -0.5f
            hardwareState.dpadRight = hatX > 0.5f
            hardwareState.dpadUp = hatY < -0.5f
            hardwareState.dpadDown = hatY > 0.5f
            val lTrig = maxOf(event.getAxisValue(MotionEvent.AXIS_LTRIGGER), event.getAxisValue(MotionEvent.AXIS_BRAKE))
            val rTrig = maxOf(event.getAxisValue(MotionEvent.AXIS_RTRIGGER), event.getAxisValue(MotionEvent.AXIS_GAS))
            hardwareState.lt = lTrig.coerceIn(0f, 1f)
            hardwareState.rt = rTrig.coerceIn(0f, 1f)
        }
        sendGamepadFrame(force = false)
        return true
    }

    private fun mergeStates(): GamepadState {
        val out = GamepadState()
        val states = listOf(virtualState, hardwareState, kbmState)
        for (s in states) {
            synchronized(s) {
                out.a = out.a || s.a
                out.b = out.b || s.b
                out.x = out.x || s.x
                out.y = out.y || s.y
                out.lb = out.lb || s.lb
                out.rb = out.rb || s.rb
                out.lt = maxOf(out.lt, s.lt)
                out.rt = maxOf(out.rt, s.rt)
                out.view = out.view || s.view
                out.menu = out.menu || s.menu
                out.guide = out.guide || s.guide
                out.l3 = out.l3 || s.l3
                out.r3 = out.r3 || s.r3
                out.dpadUp = out.dpadUp || s.dpadUp
                out.dpadDown = out.dpadDown || s.dpadDown
                out.dpadLeft = out.dpadLeft || s.dpadLeft
                out.dpadRight = out.dpadRight || s.dpadRight
                if (abs(s.lsX) > abs(out.lsX)) out.lsX = s.lsX
                if (abs(s.lsY) > abs(out.lsY)) out.lsY = s.lsY
                if (abs(s.rsX) > abs(out.rsX)) out.rsX = s.rsX
                if (abs(s.rsY) > abs(out.rsY)) out.rsY = s.rsY
            }
        }
        return out
    }

    private fun applyDeadzone(v: Float): Float {
        return if (abs(v) < deadzone) 0f else (v * sensitivity).coerceIn(-1f, 1f)
    }

    private fun toAxisInt16(v: Float): Short {
        return (v.coerceIn(-1f, 1f) * 32767f).toInt().coerceIn(-32768, 32767).toShort()
    }

    private fun toTriggerUInt16(v: Float): Short {
        return (v.coerceIn(0f, 1f) * 65535f).toInt().coerceIn(0, 65535).toShort()
    }
}
