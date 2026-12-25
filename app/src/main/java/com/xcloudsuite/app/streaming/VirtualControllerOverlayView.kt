package com.xcloudsuite.app.streaming

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.View
import kotlin.math.hypot
import kotlin.math.min

/**
 * Virtual Xbox Controller Overlay native (tanpa dot/tombol bulat terpisah!).
 * Mendukung mode split/classic, analog sticks kiri/kanan, D-Pad, ABXY, LB/RB/LT/RT,
 * View/Menu/Guide, mode edit posisi tombol, skala/opasitas global, dan haptic feedback.
 * Area kiri-atas dijaga bersih agar tidak pernah bertumpuk dengan Quick Control Panel.
 */
class VirtualControllerOverlayView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    enum class ControlId(val label: String) {
        LT("LT"), LB("LB"), RT("RT"), RB("RB"),
        LSTICK("L"), RSTICK("R"), DPAD("DPAD"),
        BTN_A("A"), BTN_B("B"), BTN_X("X"), BTN_Y("Y"),
        VIEW("VIEW"), GUIDE("XBOX"), MENU("MENU"),
        L3("L3"), R3("R3")
    }

    private data class ControlSlot(
        val id: ControlId,
        var cx: Float, // 0..1 normalized X
        var cy: Float, // 0..1 normalized Y
        var radiusDp: Float,
        var isRect: Boolean = false,
        var rectW: Float = 58f,
        var rectH: Float = 28f
    )

    var inputChannel: XCloudInputChannel? = null
    var editMode: Boolean = false
        set(value) {
            field = value
            invalidate()
        }
    var overlayAlpha: Float = 0.78f
        set(value) {
            field = value.coerceIn(0.15f, 1f)
            invalidate()
        }
    var globalScale: Float = 1.0f
        set(value) {
            field = value.coerceIn(0.6f, 1.4f)
            invalidate()
        }
    var hapticsEnabled: Boolean = true

    private var themeAccent: Int = Color.parseColor("#10B981")
    private var themeFill: Int = Color.parseColor("#550C141C")
    private var themeStroke: Int = Color.parseColor("#AAFFFFFF")

    private val density = resources.displayMetrics.density
    private val paintFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val paintStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 1.6f * density
    }
    private val paintText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }

    private val activePointers = mutableMapOf<Int, ControlId>()
    private val activePressed = mutableSetOf<ControlId>()
    private var leftStickVec = Pair(0f, 0f)
    private var rightStickVec = Pair(0f, 0f)
    private var dpadVec = Pair(0f, 0f)
    private var draggingSlot: ControlSlot? = null

    private val slots = mutableListOf(
        // Left shoulder (diberi ruang aman di bawah tab kiri atas Quick Control Panel)
        ControlSlot(ControlId.LT, 0.08f, 0.28f, 22f, isRect = true, rectW = 62f, rectH = 30f),
        ControlSlot(ControlId.LB, 0.08f, 0.39f, 22f, isRect = true, rectW = 62f, rectH = 28f),
        ControlSlot(ControlId.LSTICK, 0.11f, 0.67f, 44f),
        ControlSlot(ControlId.L3, 0.21f, 0.56f, 19f),
        ControlSlot(ControlId.DPAD, 0.23f, 0.78f, 36f),

        // Right shoulder & ABXY
        ControlSlot(ControlId.RT, 0.92f, 0.28f, 22f, isRect = true, rectW = 62f, rectH = 30f),
        ControlSlot(ControlId.RB, 0.92f, 0.39f, 22f, isRect = true, rectW = 62f, rectH = 28f),
        ControlSlot(ControlId.BTN_Y, 0.89f, 0.53f, 21f),
        ControlSlot(ControlId.BTN_X, 0.83f, 0.64f, 21f),
        ControlSlot(ControlId.BTN_B, 0.95f, 0.64f, 21f),
        ControlSlot(ControlId.BTN_A, 0.89f, 0.75f, 21f),
        ControlSlot(ControlId.R3, 0.79f, 0.56f, 19f),
        ControlSlot(ControlId.RSTICK, 0.76f, 0.77f, 42f),

        // Center bottom system buttons
        ControlSlot(ControlId.VIEW, 0.42f, 0.90f, 16f, isRect = true, rectW = 46f, rectH = 24f),
        ControlSlot(ControlId.GUIDE, 0.50f, 0.90f, 18f),
        ControlSlot(ControlId.MENU, 0.58f, 0.90f, 16f, isRect = true, rectW = 46f, rectH = 24f)
    )

    fun setTheme(theme: String) {
        when (theme) {
            "carbon" -> {
                themeAccent = Color.parseColor("#94A3B8")
                themeFill = Color.parseColor("#6618181B")
                themeStroke = Color.parseColor("#99CBD5E1")
            }
            "arctic" -> {
                themeAccent = Color.parseColor("#38BDF8")
                themeFill = Color.parseColor("#550F1D2B")
                themeStroke = Color.parseColor("#AAE0F2FE")
            }
            "cyber" -> {
                themeAccent = Color.parseColor("#EC4899")
                themeFill = Color.parseColor("#551E1B4B")
                themeStroke = Color.parseColor("#AAF472B6")
            }
            else -> {
                themeAccent = Color.parseColor("#10B981")
                themeFill = Color.parseColor("#550C141C")
                themeStroke = Color.parseColor("#AA34D399")
            }
        }
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        val alphaInt = (overlayAlpha * 255).toInt().coerceIn(30, 255)

        for (s in slots) {
            val px = s.cx * w
            val py = s.cy * h
            val r = s.radiusDp * density * globalScale
            val isPressed = s.id in activePressed

            paintFill.color = if (isPressed) themeAccent else themeFill
            paintFill.alpha = if (isPressed) 200 else alphaInt
            paintStroke.color = if (editMode) Color.parseColor("#38BDF8") else if (isPressed) Color.WHITE else themeStroke
            paintStroke.alpha = alphaInt

            if (s.isRect) {
                val rw = s.rectW * density * globalScale * 0.5f
                val rh = s.rectH * density * globalScale * 0.5f
                val rect = RectF(px - rw, py - rh, px + rw, py + rh)
                canvas.drawRoundRect(rect, 10f * density, 10f * density, paintFill)
                canvas.drawRoundRect(rect, 10f * density, 10f * density, paintStroke)
            } else {
                canvas.drawCircle(px, py, r, paintFill)
                canvas.drawCircle(px, py, r, paintStroke)
            }

            // Analog stick thumb knob
            if (s.id == ControlId.LSTICK || s.id == ControlId.RSTICK) {
                val vec = if (s.id == ControlId.LSTICK) leftStickVec else rightStickVec
                val knobX = px + vec.first * (r * 0.58f)
                val knobY = py + vec.second * (r * 0.58f)
                paintFill.color = if (isPressed) themeAccent else Color.parseColor("#CC1E293B")
                canvas.drawCircle(knobX, knobY, r * 0.44f, paintFill)
                canvas.drawCircle(knobX, knobY, r * 0.44f, paintStroke)
            } else {
                val labelColor = when (s.id) {
                    ControlId.BTN_A -> Color.parseColor("#4ADE80")
                    ControlId.BTN_B -> Color.parseColor("#F87171")
                    ControlId.BTN_X -> Color.parseColor("#38BDF8")
                    ControlId.BTN_Y -> Color.parseColor("#FBBF24")
                    else -> Color.WHITE
                }
                paintText.color = if (isPressed) Color.BLACK else labelColor
                paintText.textSize = (if (s.id == ControlId.DPAD) 11f else if (s.isRect) 11f else 13f) * density * globalScale
                val yOffset = (paintText.descent() + paintText.ascent()) * 0.5f
                canvas.drawText(if (s.id == ControlId.DPAD) "✚" else s.id.label, px, py - yOffset, paintText)
            }
        }

        if (editMode) {
            paintText.color = Color.parseColor("#38BDF8")
            paintText.textSize = 13f * density
            canvas.drawText("MODE EDIT: Geser tombol untuk mengatur posisi", w * 0.5f, 28f * density, paintText)
        }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (visibility != VISIBLE) return false
        val action = event.actionMasked
        val index = event.actionIndex
        val pointerId = event.getPointerId(index)
        val x = event.getX(index)
        val y = event.getY(index)

        if (editMode) {
            when (action) {
                MotionEvent.ACTION_DOWN -> draggingSlot = findNearestSlot(x, y)
                MotionEvent.ACTION_MOVE -> draggingSlot?.let { s ->
                    s.cx = (x / width.toFloat()).coerceIn(0.05f, 0.95f)
                    s.cy = (y / height.toFloat()).coerceIn(0.16f, 0.94f)
                    invalidate()
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> draggingSlot = null
            }
            return true
        }

        when (action) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
                val slot = findNearestSlot(x, y) ?: return false
                activePointers[pointerId] = slot.id
                activePressed.add(slot.id)
                triggerHaptic()
                applySlotInput(slot, x, y, pressed = true)
                invalidate()
                return true
            }
            MotionEvent.ACTION_MOVE -> {
                var updated = false
                for (i in 0 until event.pointerCount) {
                    val pid = event.getPointerId(i)
                    val id = activePointers[pid] ?: continue
                    val slot = slots.firstOrNull { it.id == id } ?: continue
                    if (id == ControlId.LSTICK || id == ControlId.RSTICK || id == ControlId.DPAD) {
                        applySlotInput(slot, event.getX(i), event.getY(i), pressed = true)
                        updated = true
                    }
                }
                if (updated) invalidate()
                return updated || activePointers.isNotEmpty()
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_CANCEL -> {
                val id = activePointers.remove(pointerId) ?: return false
                activePressed.remove(id)
                val slot = slots.firstOrNull { it.id == id }
                if (slot != null) applySlotInput(slot, x, y, pressed = false)
                invalidate()
                return true
            }
        }
        return super.onTouchEvent(event)
    }

    private fun findNearestSlot(x: Float, y: Float): ControlSlot? {
        val w = width.toFloat()
        val h = height.toFloat()
        for (s in slots) {
            val px = s.cx * w
            val py = s.cy * h
            val r = s.radiusDp * density * globalScale * 1.25f
            if (s.isRect) {
                val rw = s.rectW * density * globalScale * 0.65f
                val rh = s.rectH * density * globalScale * 0.72f
                if (x in (px - rw)..(px + rw) && y in (py - rh)..(py + rh)) return s
            } else {
                if (hypot((x - px).toDouble(), (y - py).toDouble()) <= r) return s
            }
        }
        return null
    }

    private fun applySlotInput(slot: ControlSlot, x: Float, y: Float, pressed: Boolean) {
        val ic = inputChannel ?: return
        val px = slot.cx * width
        val py = slot.cy * height
        val r = slot.radiusDp * density * globalScale

        when (slot.id) {
            ControlId.LSTICK -> {
                val vx = if (pressed) ((x - px) / r).coerceIn(-1f, 1f) else 0f
                val vy = if (pressed) ((y - py) / r).coerceIn(-1f, 1f) else 0f
                leftStickVec = Pair(vx, vy)
                ic.updateVirtual { it.lsX = vx; it.lsY = vy }
            }
            ControlId.RSTICK -> {
                val vx = if (pressed) ((x - px) / r).coerceIn(-1f, 1f) else 0f
                val vy = if (pressed) ((y - py) / r).coerceIn(-1f, 1f) else 0f
                rightStickVec = Pair(vx, vy)
                ic.updateVirtual { it.rsX = vx; it.rsY = vy }
            }
            ControlId.DPAD -> {
                val dx = if (pressed) ((x - px) / min(r, 40f * density)) else 0f
                val dy = if (pressed) ((y - py) / min(r, 40f * density)) else 0f
                dpadVec = Pair(dx, dy)
                ic.updateVirtual {
                    it.dpadLeft = pressed && dx < -0.35f
                    it.dpadRight = pressed && dx > 0.35f
                    it.dpadUp = pressed && dy < -0.35f
                    it.dpadDown = pressed && dy > 0.35f
                }
            }
            ControlId.BTN_A -> ic.updateVirtual { it.a = pressed }
            ControlId.BTN_B -> ic.updateVirtual { it.b = pressed }
            ControlId.BTN_X -> ic.updateVirtual { it.x = pressed }
            ControlId.BTN_Y -> ic.updateVirtual { it.y = pressed }
            ControlId.LB -> ic.updateVirtual { it.lb = pressed }
            ControlId.RB -> ic.updateVirtual { it.rb = pressed }
            ControlId.LT -> ic.updateVirtual { it.lt = if (pressed) 1f else 0f }
            ControlId.RT -> ic.updateVirtual { it.rt = if (pressed) 1f else 0f }
            ControlId.VIEW -> ic.updateVirtual { it.view = pressed }
            ControlId.GUIDE -> ic.updateVirtual { it.guide = pressed }
            ControlId.MENU -> ic.updateVirtual { it.menu = pressed }
            ControlId.L3 -> ic.updateVirtual { it.l3 = pressed }
            ControlId.R3 -> ic.updateVirtual { it.r3 = pressed }
        }
        ic.sendGamepadFrame(force = true)
    }

    private fun triggerHaptic() {
        if (!hapticsEnabled) return
        try {
            val vib = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
            vib.vibrate(VibrationEffect.createOneShot(18L, VibrationEffect.DEFAULT_AMPLITUDE))
        } catch (_: Exception) {}
    }
}
