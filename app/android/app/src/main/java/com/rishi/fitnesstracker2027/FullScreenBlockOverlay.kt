package com.rishi.fitnesstracker2027

import android.app.ActivityOptions
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.util.Calendar

/**
 * Un-bypassable, 100% Solid Opaque Native Full-Screen Block Shield rendered via WindowManager
 * (TYPE_APPLICATION_OVERLAY + PixelFormat.OPAQUE + FLAG_DIM_BEHIND).
 * Launches Cadence & Home BEFORE hiding the overlay using Android 14+ BAL-exempt PendingIntents
 * so button taps ALWAYS return cleanly to Cadence or Home.
 */
class FullScreenBlockOverlay(private val context: Context) {

  private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
  private val mainHandler = Handler(Looper.getMainLooper())

  private var rootView: View? = null
  private var countdownTextView: TextView? = null
  private var showingForPkg: String? = null
  private var showingReason: String = ""
  private var showingStrict: Boolean = false
  private var pendingHideRunnable: Runnable? = null

  private fun dp(value: Float): Int {
    return TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value,
      context.resources.displayMetrics
    ).toInt()
  }

  private fun canDraw(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      Settings.canDrawOverlays(context)
    } else {
      true
    }
  }

  fun isShowing(): Boolean = rootView != null

  fun isShowingFor(pkg: String): Boolean = rootView != null && showingForPkg == pkg

  fun showOrUpdate(
    pkg: String,
    appLabel: String,
    reason: String,
    phrase: String,
    isStrict: Boolean,
    nightEndMin: Int,
    wakeLabel: String,
    onUserDismissed: (() -> Unit)? = null
  ): Boolean {
    if (!canDraw() || windowManager == null) return false

    cancelPendingHide()
    val countdownText = buildCountdownLine(reason, isStrict, nightEndMin, wakeLabel)
    if (rootView != null && showingForPkg == pkg && showingReason == reason && showingStrict == isStrict) {
      countdownTextView?.text = countdownText
      return true
    }

    // Replace existing overlay cleanly if switching blocked app or reason
    hide()

    val lowerReason = reason.lowercase()
    val isNight = lowerReason.contains("night lockdown")
    val isStudy = lowerReason.contains("study lock")
    val isMorningOverdue = lowerReason.contains("morning overdue")
    val isEveningOverdue = lowerReason.contains("evening overdue")
    val isTasksOverdue = lowerReason.contains("tasks unfinished")
    val isPenalty = lowerReason.contains("penalty lock")

    val eyebrowText = when {
      isStudy -> "STUDY LOCK · NO BYPASS"
      isNight -> "NIGHT LOCKDOWN · NO BYPASS"
      isPenalty -> "PENALTY LOCK · 3 STRIKES"
      isMorningOverdue -> "MORNING OVERDUE · LOCKED"
      isEveningOverdue -> "EVENING OVERDUE · LOCKED"
      isTasksOverdue -> "TASKS UNFINISHED · LOCKED"
      isStrict -> "HARD LOCK · NO UNDO · NO EXTENSION"
      else -> reason.uppercase()
    }

    val primaryActionTarget = when {
      isMorningOverdue -> if (lowerReason.contains("launchpad")) "home" else "morning"
      isEveningOverdue -> "evening"
      isTasksOverdue -> "goals"
      else -> "home"
    }

    val primaryActionLabel = when {
      isMorningOverdue -> if (lowerReason.contains("launchpad")) "FINISH MORNING LAUNCHPAD" else "COMPLETE MORNING CHECK-IN"
      isEveningOverdue -> "COMPLETE EVENING WRAP-UP"
      isTasksOverdue -> "OPEN PENDING TASKS"
      else -> "BACK TO CADENCE"
    }

    val footnoteText = when {
      isStudy -> "Strict study timer is active. No 5-minute bypass — finish the clock to unlock."
      isNight -> "Night Lockdown is active until $wakeLabel. Zero 5-minute bypass — opens automatically at $wakeLabel with your fresh daily limit."
      isPenalty -> "Daily Strike limit reached by dismissing accountability pings. Wait out the 60-minute penalty."
      isMorningOverdue || isEveningOverdue || isTasksOverdue -> "Overdue lockdown active with zero bypass. Complete the overdue step in Cadence to unlock immediately."
      isStrict -> "Daily limit reached. No 5-minute bypass is available — resets automatically at 12:00 AM."
      else -> "Paused by Cadence Shield. Return to Cadence to finish your step or request a 5-minute cooldown unlock."
    }

    val container = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(dp(26f), dp(52f), dp(26f), dp(42f))
      isClickable = true
      isFocusable = true
      isFocusableInTouchMode = true
      // 100% solid opaque gradient (#FF alpha — zero bleed-through of blocked app underneath!)
      background = GradientDrawable(
        GradientDrawable.Orientation.TOP_BOTTOM,
        if (isStrict) {
          intArrayOf(
            Color.parseColor("#FF140608"),
            Color.parseColor("#FF210A0E"),
            Color.parseColor("#FF0B090A")
          )
        } else {
          intArrayOf(
            Color.parseColor("#FF281A12"),
            Color.parseColor("#FF1B120C"),
            Color.parseColor("#FF110B08")
          )
        }
      )
      setOnKeyListener { _, keyCode, event ->
        if (keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP) {
          onUserDismissed?.invoke()
          goHomeThenHide()
          true
        } else {
          false
        }
      }
    }

    // Lock emblem badge
    val emblem = TextView(context).apply {
      text = if (isStrict) "LOCKED" else "PAUSED"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
      typeface = Typeface.DEFAULT_BOLD
      letterSpacing = 0.14f
      setTextColor(if (isStrict) Color.parseColor("#FCA5A5") else Color.parseColor("#FFE7BD"))
      gravity = Gravity.CENTER
      setPadding(dp(14f), dp(7f), dp(14f), dp(7f))
      background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(4f).toFloat()
        setColor(if (isStrict) Color.parseColor("#33F87171") else Color.parseColor("#2E889063"))
        setStroke(dp(1f), if (isStrict) Color.parseColor("#77F87171") else Color.parseColor("#77889063"))
      }
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      ).apply { bottomMargin = dp(18f) }
    }
    container.addView(emblem)

    // Eyebrow
    val eyebrowView = TextView(context).apply {
      text = eyebrowText
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
      typeface = Typeface.DEFAULT_BOLD
      letterSpacing = 0.12f
      setTextColor(if (isStrict) Color.parseColor("#F87171") else Color.parseColor("#889063"))
      gravity = Gravity.CENTER
    }
    container.addView(eyebrowView)

    // Title
    val titleView = TextView(context).apply {
      text = if (isStrict) "$appLabel is shut down" else "$appLabel is paused"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f)
      typeface = Typeface.DEFAULT_BOLD
      setTextColor(Color.parseColor("#FFE7BD"))
      gravity = Gravity.CENTER
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      ).apply { topMargin = dp(6f) }
    }
    container.addView(titleView)

    // Countdown pill
    val countdownPill = TextView(context).apply {
      text = countdownText
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
      typeface = Typeface.DEFAULT_BOLD
      setTextColor(if (isStrict) Color.parseColor("#FECACA") else Color.parseColor("#FFE7BD"))
      gravity = Gravity.CENTER
      setPadding(dp(14f), dp(8f), dp(14f), dp(8f))
      background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(4f).toFloat()
        setColor(if (isStrict) Color.parseColor("#2CF87171") else Color.parseColor("#22FFE7BD"))
        setStroke(dp(1f), if (isStrict) Color.parseColor("#5CF87171") else Color.parseColor("#44FFE7BD"))
      }
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      ).apply { topMargin = dp(14f) }
    }
    countdownTextView = countdownPill
    container.addView(countdownPill)

    // Phrase Bank quote card (scrollable if long)
    val quoteScroll = ScrollView(context).apply {
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(22f)
        bottomMargin = dp(24f)
      }
      isFillViewport = false
    }
    val quoteCard = TextView(context).apply {
      val cleanPhrase = phrase.trim().ifEmpty {
        "You have a hard life and nobody is coming to save you from it. Put the phone down and go fix it."
      }
      text = "“$cleanPhrase”"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      setLineSpacing(dp(4f).toFloat(), 1f)
      setTextColor(Color.parseColor("#FFF4DF"))
      gravity = Gravity.CENTER
      setPadding(dp(18f), dp(18f), dp(18f), dp(18f))
      background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(8f).toFloat()
        setColor(Color.parseColor("#FF2A1818"))
        setStroke(dp(1f), if (isStrict) Color.parseColor("#55F87171") else Color.parseColor("#55889063"))
      }
    }
    quoteScroll.addView(quoteCard)
    container.addView(quoteScroll)

    // Primary button -> Open Cadence / Execute Overdue Action (launches BEFORE hiding for BAL exemption!)
    val primaryBtn = TextView(context).apply {
      text = primaryActionLabel
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = Typeface.DEFAULT_BOLD
      letterSpacing = 0.05f
      setTextColor(Color.parseColor("#1A120C"))
      gravity = Gravity.CENTER
      setPadding(dp(16f), dp(15f), dp(16f), dp(15f))
      background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(6f).toFloat()
        setColor(Color.parseColor("#FFE7BD"))
      }
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      )
      setOnClickListener {
        onUserDismissed?.invoke()
        openCadenceTargetThenHide(primaryActionTarget)
      }
    }
    container.addView(primaryBtn)

    // Secondary button -> Go Home
    val homeBtn = TextView(context).apply {
      text = "Go to Home Screen"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      typeface = Typeface.DEFAULT_BOLD
      setTextColor(Color.parseColor("#E6FFE7BD"))
      gravity = Gravity.CENTER
      setPadding(dp(14f), dp(12f), dp(14f), dp(12f))
      background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(6f).toFloat()
        setColor(Color.parseColor("#24FFFFFF"))
        setStroke(dp(1f), Color.parseColor("#44FFFFFF"))
      }
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      ).apply { topMargin = dp(10f) }
      setOnClickListener {
        onUserDismissed?.invoke()
        goHomeThenHide()
      }
    }
    container.addView(homeBtn)

    // Non-strict ONLY: open Cadence shield for 15s-cooldown emergency 5-min unlock
    if (!isStrict) {
      val emergencyLink = TextView(context).apply {
        text = "Emergency 5-min unlock (15s pause in Cadence)"
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
        setTextColor(Color.parseColor("#C8FFE7BD"))
        gravity = Gravity.CENTER
        setPadding(dp(12f), dp(12f), dp(12f), dp(6f))
        layoutParams = LinearLayout.LayoutParams(
          LinearLayout.LayoutParams.WRAP_CONTENT,
          LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(6f) }
        setOnClickListener {
          onUserDismissed?.invoke()
          openCadenceEmergencyShieldThenHide(pkg, appLabel, reason, phrase)
        }
      }
      container.addView(emergencyLink)
    }

    // Footnote
    val footView = TextView(context).apply {
      text = footnoteText
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
      setTextColor(Color.parseColor("#B3FECACA"))
      gravity = Gravity.CENTER
      setLineSpacing(dp(2f).toFloat(), 1f)
      layoutParams = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
      ).apply { topMargin = dp(14f) }
    }
    container.addView(footView)

    val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }

    // Solid OPAQUE edge-to-edge focusable shield (100% blocks underlying app visibility, touches & back key)
    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.MATCH_PARENT,
      overlayType,
      WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
        WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS or
        WindowManager.LayoutParams.FLAG_DIM_BEHIND,
      PixelFormat.OPAQUE
    ).apply {
      gravity = Gravity.CENTER
      alpha = 1.0f
      dimAmount = 1.0f
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        layoutInDisplayCutoutMode =
          WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
      }
    }

    return try {
      windowManager.addView(container, params)
      container.requestFocus()
      rootView = container
      showingForPkg = pkg
      showingReason = reason
      showingStrict = isStrict
      true
    } catch (_: Exception) {
      rootView = null
      countdownTextView = null
      showingForPkg = null
      false
    }
  }

  private fun cancelPendingHide() {
    pendingHideRunnable?.let { mainHandler.removeCallbacks(it) }
    pendingHideRunnable = null
  }

  private fun scheduleHide(delayMs: Long = 240L) {
    cancelPendingHide()
    val r = Runnable { hide() }
    pendingHideRunnable = r
    mainHandler.postDelayed(r, delayMs)
  }

  fun hide() {
    cancelPendingHide()
    val v = rootView ?: return
    try {
      windowManager?.removeViewImmediate(v)
    } catch (_: Exception) {
      try {
        windowManager?.removeView(v)
      } catch (_: Exception) {}
    }
    rootView = null
    countdownTextView = null
    showingForPkg = null
    showingReason = ""
    showingStrict = false
  }

  private fun buildCountdownLine(
    reason: String,
    isStrict: Boolean,
    nightEndMin: Int,
    wakeLabel: String
  ): String {
    val lower = reason.lowercase()
    return when {
      lower.contains("study lock") -> "Unlocks when Study Timer hits 00:00"
      lower.contains("night lockdown") -> {
        val left = formatCountdownToMinOfDay(nightEndMin)
        "Unlocks at $wakeLabel · $left left"
      }
      lower.contains("penalty lock") -> reason
      lower.contains("morning overdue") -> "Unlocks once Morning Check-In & Launchpad are done"
      lower.contains("evening overdue") -> "Unlocks once Evening Wrap-Up is logged"
      lower.contains("tasks unfinished") -> "Unlocks once Must-Do tasks are done or Study Timer starts"
      isStrict -> {
        val left = formatCountdownToMinOfDay(0)
        "Unlocks at 12:00 AM · $left left"
      }
      else -> reason
    }
  }

  private fun formatCountdownToMinOfDay(targetMinOfDay: Int): String {
    val now = Calendar.getInstance()
    val nowMin = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
    val diffMin = if (targetMinOfDay > nowMin) {
      targetMinOfDay - nowMin
    } else {
      (24 * 60 - nowMin) + targetMinOfDay
    }.coerceAtLeast(1)
    val h = diffMin / 60
    val m = diffMin % 60
    return if (h > 0) "${h}h ${m}m" else "${m}m"
  }

  /**
   * Launches an Activity while our SYSTEM_ALERT_WINDOW is STILL visible on screen (official BAL exemption),
   * using Android 14+ PendingIntent MODE_BACKGROUND_ACTIVITY_START_ALLOWED + direct fallback.
   */
  private fun launchIntentReliable(intent: Intent, requestCode: Int) {
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
        (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
      val pi = PendingIntent.getActivity(context, requestCode, intent, piFlags)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        val opts = ActivityOptions.makeBasic()
          .setPendingIntentBackgroundActivityStartMode(
            ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
          )
        pi.send(context, 0, null, null, null, null, opts.toBundle())
      } else {
        pi.send()
      }
      return
    } catch (_: Exception) {
      // Fallback to direct startActivity while overlay is still visible
    }
    try {
      context.startActivity(intent)
    } catch (_: Exception) {}
  }

  private fun goHomeThenHide() {
    if (AppBlockerAccessibilityService.isConnected && AppBlockerAccessibilityService.kickToHome()) {
      scheduleHide(140L)
      return
    }
    val home = Intent(Intent.ACTION_MAIN).apply {
      addCategory(Intent.CATEGORY_HOME)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    launchIntentReliable(home, 63101)
    scheduleHide(220L)
  }

  private fun openCadenceTargetThenHide(target: String) {
    AppBlockerModule.setPendingEnforcerAction(target)
    val launch = Intent(context, MainActivity::class.java).apply {
      addFlags(
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_SINGLE_TOP or
          Intent.FLAG_ACTIVITY_CLEAR_TOP or
          Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
      )
      putExtra(AppBlockerModule.EXTRA_ENFORCER_ACTION, target)
    }
    launchIntentReliable(launch, 63102)
    scheduleHide(260L)
  }

  private fun openCadenceEmergencyShieldThenHide(
    pkg: String,
    label: String,
    reason: String,
    phrase: String
  ) {
    val launch = Intent(context, MainActivity::class.java).apply {
      addFlags(
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_SINGLE_TOP or
          Intent.FLAG_ACTIVITY_CLEAR_TOP or
          Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
      )
      putExtra(AppBlockerModule.EXTRA_BLOCKED_PKG, pkg)
      putExtra(AppBlockerModule.EXTRA_BLOCKED_LABEL, label)
      putExtra(AppBlockerModule.EXTRA_BLOCKED_REASON, reason)
      putExtra(AppBlockerModule.EXTRA_BLOCKED_PHRASE, phrase)
      putExtra(AppBlockerModule.EXTRA_IS_STRICT, false)
    }
    launchIntentReliable(launch, 63103)
    scheduleHide(260L)
  }
}
