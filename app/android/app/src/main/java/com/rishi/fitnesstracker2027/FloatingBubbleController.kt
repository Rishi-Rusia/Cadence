package com.rishi.fitnesstracker2027

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.Toast
import java.util.Locale
import kotlin.math.abs
import kotlin.math.hypot

/**
 * Minimal translucent circular floating timer ("Ghost Orb").
 * - True 54dp smoked-glass circle with hairline rim and thin rounded progress ring
 * - Idle opacity ~44% (non-annoying), brightens smoothly on interaction then fades back
 * - Displays ONLY clean time (Today Total by default; single-tap toggles Today <-> This Session)
 * - Double-tap opens Cadence
 * - Drag snaps smoothly to left/right edge; drag to bottom X target hides for 10 min
 */
class FloatingBubbleController(private val context: Context) {

  companion object {
    private const val PREF_BUBBLE_Y = "floating_orb_y_v2"
    private const val PREF_BUBBLE_RIGHT = "floating_orb_right_v2"
    private const val SNOOZE_DURATION_MS = 10L * 60L * 1000L
    private const val DOUBLE_TAP_WINDOW_MS = 260L
    private const val IDLE_FADE_DELAY_MS = 2200L
    private const val IDLE_ALPHA = 0.44f
    private const val URGENT_IDLE_ALPHA = 0.78f
    private const val ACTIVE_ALPHA = 0.94f
  }

  private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
  private val handler = Handler(Looper.getMainLooper())

  private var orbView: GhostOrbView? = null
  private var orbParams: WindowManager.LayoutParams? = null
  private var dismissView: DismissTargetView? = null
  private var dismissParams: WindowManager.LayoutParams? = null

  private var attached = false
  private var dismissAttached = false
  private var snappedRight = true
  private var draggingNow = false
  private var overDismissZone = false
  private var snoozeUntilMs = 0L

  // Display state
  private var showSessionMode = false
  private var currentTodayMs = 0L
  private var currentSessionMs = 0L
  private var currentCapMinutes = 0
  private var currentUrgent = false
  private var lastTapAt = 0L
  private var snapAnimator: ValueAnimator? = null

  private val pendingSingleTapRunnable = Runnable {
    showSessionMode = !showSessionMode
    refreshOrbVisuals(brighten = true)
  }

  private val idleFadeRunnable = Runnable {
    val v = orbView ?: return@Runnable
    if (!attached || draggingNow) return@Runnable
    val targetAlpha = if (currentUrgent) URGENT_IDLE_ALPHA else IDLE_ALPHA
    v.animate().cancel()
    v.animate().alpha(targetAlpha).setDuration(350L).start()
  }

  private fun dp(value: Float): Int {
    return TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value,
      context.resources.displayMetrics
    ).toInt()
  }

  private fun dpF(value: Float): Float {
    return TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value,
      context.resources.displayMetrics
    )
  }

  private fun canDraw(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      Settings.canDrawOverlays(context)
    } else {
      true
    }
  }

  fun clearSnooze() {
    snoozeUntilMs = 0L
  }

  fun isSnoozed(now: Long = System.currentTimeMillis()): Boolean {
    return snoozeUntilMs > now
  }

  fun resetSessionToggle() {
    showSessionMode = false
  }

  fun updateTimer(
    todayMs: Long,
    sessionMs: Long,
    capMinutes: Int,
    now: Long = System.currentTimeMillis()
  ) {
    if (!canDraw() || windowManager == null || isSnoozed(now)) {
      hide()
      return
    }
    currentTodayMs = todayMs.coerceAtLeast(0L)
    currentSessionMs = sessionMs.coerceAtLeast(0L)
    currentCapMinutes = capMinutes.coerceAtLeast(0)

    val remainingMs = if (currentCapMinutes > 0) {
      (currentCapMinutes * 60_000L - currentTodayMs).coerceAtLeast(0L)
    } else {
      Long.MAX_VALUE
    }
    val wasUrgent = currentUrgent
    currentUrgent = currentCapMinutes > 0 && remainingMs <= 10L * 60_000L

    if (!attached) {
      attachOrb()
    }
    refreshOrbVisuals(brighten = currentUrgent && !wasUrgent)
  }

  fun hide() {
    handler.removeCallbacks(pendingSingleTapRunnable)
    handler.removeCallbacks(idleFadeRunnable)
    snapAnimator?.cancel()
    snapAnimator = null
    hideDismissZone()
    if (!attached) return
    try {
      orbView?.animate()?.cancel()
      orbView?.let { windowManager?.removeViewImmediate(it) }
    } catch (_: Exception) {
      try {
        orbView?.let { windowManager?.removeView(it) }
      } catch (_: Exception) {
        // Already detached
      }
    }
    attached = false
    draggingNow = false
    overDismissZone = false
    orbView = null
    orbParams = null
  }

  private fun scheduleIdleFade() {
    handler.removeCallbacks(idleFadeRunnable)
    handler.postDelayed(idleFadeRunnable, IDLE_FADE_DELAY_MS)
  }

  private fun brightenOrb() {
    val v = orbView ?: return
    if (!attached) return
    v.animate().cancel()
    v.animate().alpha(ACTIVE_ALPHA).setDuration(140L).start()
    scheduleIdleFade()
  }

  private fun refreshOrbVisuals(brighten: Boolean = false) {
    val v = orbView ?: return
    val displayMs = if (showSessionMode) currentSessionMs else currentTodayMs
    val totalSec = (displayMs / 1000L).coerceAtLeast(0L)
    val hours = totalSec / 3600L
    val mins = (totalSec % 3600L) / 60L
    val secs = totalSec % 60L

    val primaryText: String
    val subText: String
    if (hours > 0L) {
      primaryText = String.format(Locale.US, "%dh %02d", hours, mins)
      subText = if (showSessionMode) "NOW" else String.format(Locale.US, ":%02d", secs)
    } else {
      primaryText = String.format(Locale.US, "%02d:%02d", mins, secs)
      subText = if (showSessionMode) "NOW" else ""
    }

    val progress: Float
    val ringColor: Int
    if (currentCapMinutes > 0 && !showSessionMode) {
      val capMs = currentCapMinutes * 60_000f
      progress = (currentTodayMs / capMs).coerceIn(0f, 1f)
      ringColor = when {
        currentUrgent -> Color.parseColor("#F87171") // Soft crimson (<= 10m left)
        progress >= 0.75f -> Color.parseColor("#F59E0B") // Warm amber
        else -> Color.parseColor("#B5C18E") // Muted sage-cream
      }
    } else if (showSessionMode) {
      // Gentle 60-second sweep for active session view
      progress = ((displayMs % 60_000L) / 60_000f).coerceIn(0f, 1f)
      ringColor = Color.parseColor("#FFE7BD")
    } else {
      // Uncapped app: subtle 60-second sweep
      progress = ((displayMs % 60_000L) / 60_000f).coerceIn(0f, 1f)
      ringColor = Color.parseColor("#D9FFE7BD")
    }

    v.updateContent(
      primary = primaryText,
      sub = subText,
      ringProgress = progress,
      ringAccentColor = ringColor,
      urgent = currentUrgent
    )

    if (brighten) {
      brightenOrb()
    }
  }

  private fun overlayWindowType(): Int {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }
  }

  @SuppressLint("ClickableViewAccessibility")
  private fun attachOrb() {
    val wm = windowManager ?: return
    val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
    val metrics = context.resources.displayMetrics
    val screenW = metrics.widthPixels
    val screenH = metrics.heightPixels
    val orbSize = dp(54f)
    val edgeMargin = dp(6f)
    val minY = dp(48f)
    val maxY = (screenH - orbSize - dp(92f)).coerceAtLeast(minY + dp(40f))
    val savedY = prefs.getInt(PREF_BUBBLE_Y, (screenH * 0.26f).toInt()).coerceIn(minY, maxY)
    val snapRight = prefs.getBoolean(PREF_BUBBLE_RIGHT, true)
    snappedRight = snapRight
    draggingNow = false
    overDismissZone = false

    val view = GhostOrbView(context).apply {
      alpha = if (currentUrgent) URGENT_IDLE_ALPHA else IDLE_ALPHA
    }

    val params = WindowManager.LayoutParams(
      orbSize,
      orbSize,
      overlayWindowType(),
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
        WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = if (snapRight) (screenW - orbSize - edgeMargin).coerceAtLeast(edgeMargin) else edgeMargin
      y = savedY
    }

    var downRawX = 0f
    var downRawY = 0f
    var startX = 0
    var startY = 0
    var downAt = 0L
    var isDragging = false
    val dragSlop = dp(9f)

    view.setOnTouchListener { v, event ->
      val lp = orbParams ?: return@setOnTouchListener false
      val curMetrics = context.resources.displayMetrics
      val curW = curMetrics.widthPixels
      val curH = curMetrics.heightPixels
      val topBound = dp(40f)
      val bottomBound = (curH - orbSize - dp(24f)).coerceAtLeast(topBound + dp(40f))

      when (event.action) {
        MotionEvent.ACTION_DOWN -> {
          snapAnimator?.cancel()
          downRawX = event.rawX
          downRawY = event.rawY
          startX = lp.x
          startY = lp.y
          downAt = System.currentTimeMillis()
          isDragging = false
          draggingNow = false
          overDismissZone = false
          v.animate().cancel()
          v.animate().alpha(ACTIVE_ALPHA).scaleX(1.04f).scaleY(1.04f).setDuration(120L).start()
          handler.removeCallbacks(idleFadeRunnable)
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = (event.rawX - downRawX).toInt()
          val dy = (event.rawY - downRawY).toInt()
          if (!isDragging && (abs(dx) > dragSlop || abs(dy) > dragSlop)) {
            isDragging = true
            draggingNow = true
            handler.removeCallbacks(pendingSingleTapRunnable)
            showDismissZone()
          }
          if (isDragging) {
            lp.x = (startX + dx).coerceIn(0, (curW - orbSize).coerceAtLeast(0))
            lp.y = (startY + dy).coerceIn(topBound, bottomBound)
            try {
              wm.updateViewLayout(v, lp)
            } catch (_: Exception) {
              // Ignore
            }
            val orbCenterX = lp.x + orbSize / 2f
            val orbCenterY = lp.y + orbSize / 2f
            val targetX = curW / 2f
            val targetY = curH - dp(86f)
            val dist = hypot((orbCenterX - targetX).toDouble(), (orbCenterY - targetY).toDouble())
            val inside = dist <= dp(64f)
            if (inside != overDismissZone) {
              overDismissZone = inside
              dismissView?.setHighlighted(inside)
            }
          }
          true
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          v.animate().scaleX(1f).scaleY(1f).setDuration(140L).start()
          val wasDragging = isDragging
          val wasOverDismiss = overDismissZone
          draggingNow = false
          overDismissZone = false
          hideDismissZone()

          if (wasDragging && wasOverDismiss && event.action == MotionEvent.ACTION_UP) {
            snoozeUntilMs = System.currentTimeMillis() + SNOOZE_DURATION_MS
            hide()
            try {
              Toast.makeText(context, "Timer hidden for 10 min", Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
              // Ignore
            }
            return@setOnTouchListener true
          }

          val nowMs = System.currentTimeMillis()
          if (!wasDragging && event.action == MotionEvent.ACTION_UP && (nowMs - downAt) < 420L) {
            // Distinguish single tap (toggle Today <-> Session) vs double tap (open Cadence)
            if (nowMs - lastTapAt <= DOUBLE_TAP_WINDOW_MS) {
              handler.removeCallbacks(pendingSingleTapRunnable)
              lastTapAt = 0L
              openCadenceApp()
            } else {
              lastTapAt = nowMs
              handler.removeCallbacks(pendingSingleTapRunnable)
              handler.postDelayed(pendingSingleTapRunnable, DOUBLE_TAP_WINDOW_MS)
            }
            scheduleIdleFade()
          } else {
            val centerX = lp.x + orbSize / 2
            val rightSide = centerX >= curW / 2
            snappedRight = rightSide
            val targetX = if (rightSide) (curW - orbSize - edgeMargin).coerceAtLeast(edgeMargin) else edgeMargin
            val clampedY = lp.y.coerceIn(minY, maxY)
            lp.y = clampedY
            prefs.edit()
              .putInt(PREF_BUBBLE_Y, clampedY)
              .putBoolean(PREF_BUBBLE_RIGHT, rightSide)
              .apply()
            animateHorizontalSnap(v, lp, lp.x, targetX)
            scheduleIdleFade()
          }
          true
        }
        else -> false
      }
    }

    orbView = view
    orbParams = params
    try {
      wm.addView(view, params)
      attached = true
      scheduleIdleFade()
    } catch (_: Exception) {
      attached = false
      orbView = null
      orbParams = null
    }
  }

  private fun animateHorizontalSnap(
    view: View,
    lp: WindowManager.LayoutParams,
    fromX: Int,
    toX: Int
  ) {
    val wm = windowManager ?: return
    snapAnimator?.cancel()
    if (fromX == toX) {
      try {
        wm.updateViewLayout(view, lp)
      } catch (_: Exception) {}
      return
    }
    snapAnimator = ValueAnimator.ofInt(fromX, toX).apply {
      duration = 200L
      interpolator = DecelerateInterpolator()
      addUpdateListener { anim ->
        if (!attached) {
          cancel()
          return@addUpdateListener
        }
        lp.x = anim.animatedValue as Int
        try {
          wm.updateViewLayout(view, lp)
        } catch (_: Exception) {
          cancel()
        }
      }
      start()
    }
  }

  private fun showDismissZone() {
    if (dismissAttached || windowManager == null) return
    val size = dp(58f)
    val dv = DismissTargetView(context).apply {
      alpha = 0f
      scaleX = 0.8f
      scaleY = 0.8f
    }
    val params = WindowManager.LayoutParams(
      size,
      size,
      overlayWindowType(),
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
        WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
      y = dp(56f)
    }
    try {
      windowManager.addView(dv, params)
      dismissView = dv
      dismissParams = params
      dismissAttached = true
      dv.animate().alpha(0.92f).scaleX(1f).scaleY(1f).setDuration(160L).start()
    } catch (_: Exception) {
      dismissAttached = false
      dismissView = null
      dismissParams = null
    }
  }

  private fun hideDismissZone() {
    if (!dismissAttached) return
    try {
      dismissView?.animate()?.cancel()
      dismissView?.let { windowManager?.removeViewImmediate(it) }
    } catch (_: Exception) {
      try {
        dismissView?.let { windowManager?.removeView(it) }
      } catch (_: Exception) {}
    }
    dismissAttached = false
    dismissView = null
    dismissParams = null
  }

  private fun openCadenceApp() {
    try {
      val launch = Intent(context, MainActivity::class.java).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      }
      context.startActivity(launch)
    } catch (_: Exception) {
      // Ignore
    }
  }

  /**
   * Anti-aliased smoked-glass circular timer orb with rounded progress ring.
   */
  private inner class GhostOrbView(ctx: Context) : View(ctx) {
    private var primaryText = "00:00"
    private var subText = ""
    private var ringProgress = 0f
    private var ringColor = Color.parseColor("#D9FFE7BD")
    private var isUrgent = false

    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
    }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(1f)
    }
    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(2.3f)
      color = Color.parseColor("#2AFFFFFF")
    }
    private val arcPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(2.3f)
      strokeCap = Paint.Cap.ROUND
    }
    private val primaryTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#FFF8EC")
      textAlign = Paint.Align.CENTER
      typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
      textSize = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_SP,
        12.5f,
        resources.displayMetrics
      )
      setShadowLayer(dpF(2f), 0f, dpF(0.8f), Color.parseColor("#BB000000"))
    }
    private val subTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.parseColor("#CCFFE7BD")
      textAlign = Paint.Align.CENTER
      typeface = Typeface.create("sans-serif", Typeface.BOLD)
      textSize = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_SP,
        7.5f,
        resources.displayMetrics
      )
      letterSpacing = 0.08f
      setShadowLayer(dpF(1.5f), 0f, dpF(0.5f), Color.parseColor("#AA000000"))
    }
    private val arcRect = RectF()
    private var cachedSize = 0

    fun updateContent(
      primary: String,
      sub: String,
      ringProgress: Float,
      ringAccentColor: Int,
      urgent: Boolean
    ) {
      if (
        primary == primaryText &&
        sub == subText &&
        abs(ringProgress - this.ringProgress) < 0.002f &&
        ringAccentColor == ringColor &&
        urgent == isUrgent
      ) {
        return
      }
      primaryText = primary
      subText = sub
      this.ringProgress = ringProgress
      ringColor = ringAccentColor
      isUrgent = urgent
      cachedSize = 0 // Refresh fill gradient if urgency changed
      invalidate()
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val w = width
      val h = height
      if (w <= 0 || h <= 0) return
      val size = minOf(w, h)
      val cx = w / 2f
      val cy = h / 2f
      val outerPad = dpF(1.5f)
      val radius = size / 2f - outerPad

      if (cachedSize != size) {
        cachedSize = size
        val topColor = if (isUrgent) Color.parseColor("#D4260C10") else Color.parseColor("#C21A1613")
        val botColor = if (isUrgent) Color.parseColor("#E0140608") else Color.parseColor("#D40D0B0A")
        bgPaint.shader = LinearGradient(
          0f, outerPad, 0f, size - outerPad,
          topColor, botColor, Shader.TileMode.CLAMP
        )
        rimPaint.shader = LinearGradient(
          0f, outerPad, size.toFloat(), size - outerPad,
          Color.parseColor("#52FFFFFF"),
          Color.parseColor("#14FFFFFF"),
          Shader.TileMode.CLAMP
        )
      }

      // 1. Smoked glass fill
      canvas.drawCircle(cx, cy, radius, bgPaint)

      // 2. Hairline frosted glass bevel rim
      canvas.drawCircle(cx, cy, radius - dpF(0.5f), rimPaint)

      // 3. Thin circular progress track + active rounded arc
      val ringInset = outerPad + dpF(3.2f)
      arcRect.set(ringInset, ringInset, w - ringInset, h - ringInset)
      canvas.drawOval(arcRect, trackPaint)

      arcPaint.color = ringColor
      val sweep = (ringProgress * 360f).coerceIn(0f, 360f)
      if (sweep > 0.5f) {
        canvas.drawArc(arcRect, -90f, sweep, false, arcPaint)
      }

      // 4. Centered tabular time
      primaryTextPaint.color = if (isUrgent) Color.parseColor("#FECACA") else Color.parseColor("#FFF8EC")
      val fm = primaryTextPaint.fontMetrics
      val primaryHeight = fm.descent - fm.ascent

      if (subText.isEmpty()) {
        val baseY = cy - (fm.ascent + fm.descent) / 2f
        canvas.drawText(primaryText, cx, baseY, primaryTextPaint)
      } else {
        val primaryY = cy - dpF(1f)
        canvas.drawText(primaryText, cx, primaryY, primaryTextPaint)
        val subFm = subTextPaint.fontMetrics
        val subY = primaryY + dpF(2.5f) - subFm.ascent
        if (subY < cy + radius - dpF(4f)) {
          canvas.drawText(subText, cx, subY, subTextPaint)
        }
      }
      @Suppress("UNUSED_VARIABLE")
      val unused = primaryHeight
    }
  }

  /**
   * Bottom-center frosted circular X target shown while dragging the orb.
   */
  private inner class DismissTargetView(ctx: Context) : View(ctx) {
    private var highlighted = false

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
    }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(1.4f)
    }
    private val xPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(2.2f)
      strokeCap = Paint.Cap.ROUND
      color = Color.WHITE
    }

    fun setHighlighted(active: Boolean) {
      if (highlighted == active) return
      highlighted = active
      animate().scaleX(if (active) 1.15f else 1f).scaleY(if (active) 1.15f else 1f).setDuration(120L).start()
      invalidate()
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val cx = width / 2f
      val cy = height / 2f
      val r = minOf(width, height) / 2f - dpF(2f)

      fillPaint.color = if (highlighted) Color.parseColor("#E8DC2626") else Color.parseColor("#CC1A120C")
      borderPaint.color = if (highlighted) Color.parseColor("#FFFCA5A5") else Color.parseColor("#66FFFFFF")
      canvas.drawCircle(cx, cy, r, fillPaint)
      canvas.drawCircle(cx, cy, r, borderPaint)

      val arm = dpF(7.5f)
      canvas.drawLine(cx - arm, cy - arm, cx + arm, cy + arm, xPaint)
      canvas.drawLine(cx + arm, cy - arm, cx - arm, cy + arm, xPaint)
    }
  }
}
