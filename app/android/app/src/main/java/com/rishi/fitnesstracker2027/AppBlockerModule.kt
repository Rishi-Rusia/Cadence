package com.rishi.fitnesstracker2027

import android.app.AlarmManager
import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class AppBlockerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val PREFS_NAME = "fitness2027_blocker_prefs"
    const val KEY_ENABLED = "enabled"
    const val KEY_BLOCKED_PACKAGES = "blocked_packages"
    const val KEY_STRICT_PACKAGES = "strict_packages"
    const val KEY_APP_LIMITS = "app_limits"
    const val KEY_STRICT_CONFIG_PACKAGES = "strict_config_packages"
    const val KEY_RULES_DATE = "rules_date"
    const val KEY_STRICT_LATCHED = "strict_latched_today"
    const val KEY_STRICT_LATCH_DATE = "strict_latched_date"
    const val KEY_STRICT_LATCH_VERSION = "strict_latch_version"
    const val CURRENT_STRICT_LATCH_VERSION = 2
    const val KEY_NIGHT_LOCK_ENABLED = "night_lock_enabled"
    const val KEY_NIGHT_START_MIN = "night_start_min"
    const val KEY_NIGHT_END_MIN = "night_end_min"
    const val KEY_NIGHT_WAKE_LABEL = "night_wake_label"
    const val KEY_NIGHT_PACKAGES = "night_packages"
    const val KEY_BUBBLE_MODE = "floating_bubble_mode"
    const val KEY_REASON = "reason_label"
    const val KEY_PHRASE = "phrase_text"
    const val KEY_STRICT_PHRASE = "strict_phrase_text"
    const val KEY_UNLOCK_MAP = "emergency_unlocks"
    const val KEY_FOCUS_LOCK_ACTIVE = "focus_lock_active"
    const val KEY_FOCUS_LOCK_LABEL = "focus_lock_label"
    const val KEY_FOCUS_LOCK_PHRASE = "focus_lock_phrase"
    const val KEY_FOCUS_LOCK_END_AT = "focus_lock_end_at_ms"
    const val KEY_FOCUS_LOCK_PAUSED = "focus_lock_paused"

    // Native Zero-Open Overdue Enforcement, Strikes & Penalty Lock
    const val KEY_OVERDUE_LOCK_ENABLED = "overdue_lock_enabled"
    const val KEY_OVERDUE_LOCK_SCOPE = "overdue_lock_scope" // "blocked" | "total_phone"
    const val KEY_MORNING_DEADLINE_MIN = "morning_deadline_min"
    const val KEY_EVENING_DEADLINE_MIN = "evening_deadline_min"
    const val KEY_MORNING_DONE_DATE = "morning_done_date"
    const val KEY_LAUNCHPAD_DONE_DATE = "launchpad_done_date"
    const val KEY_EVENING_DONE_DATE = "evening_done_date"
    const val KEY_TASK_LOCK_ENABLED = "task_lock_enabled"
    const val KEY_TASK_LOCK_HOUR = "task_lock_hour"
    const val KEY_PENDING_MUST_DATE = "pending_must_date"
    const val KEY_PENDING_MUST_COUNT = "pending_must_count"
    const val KEY_TODAY_STUDY_DATE = "today_study_date"
    const val KEY_TODAY_STUDY_MINS = "today_study_mins"
    const val KEY_HAS_ACTIVE_SPRINT = "has_active_sprint"
    const val KEY_REPEAT_CALL_INTERVAL_MIN = "repeat_call_interval_min"
    const val KEY_MAX_CALL_SNOOZES = "max_call_snoozes"
    const val KEY_STRIKE_PENALTY_THRESHOLD = "strike_penalty_threshold"
    const val KEY_STRIKES_DATE = "daily_strikes_date"
    const val KEY_STRIKES_COUNT = "daily_strikes_count"
    const val KEY_PENALTY_LOCK_UNTIL = "penalty_lock_until_ms"
    const val KEY_CALL_SNOOZES_DATE = "call_snoozes_date"
    const val KEY_CALL_SNOOZES_MORNING = "call_snoozes_morning"
    const val KEY_CALL_SNOOZES_EVENING = "call_snoozes_evening"
    const val KEY_CALLER_NAME = "enforcer_caller_name"
    const val KEY_USER_NAME = "enforcer_user_name"
    const val KEY_MISSED_CALL_ENABLED = "enforcer_missed_call_enabled"
    const val KEY_MORNING_REMINDER_ENABLED = "enforcer_morning_rem_enabled"
    const val KEY_EVENING_REMINDER_ENABLED = "enforcer_evening_rem_enabled"

    const val EXTRA_BLOCKED_PKG = "extra_blocked_pkg"
    const val EXTRA_BLOCKED_LABEL = "extra_blocked_label"
    const val EXTRA_BLOCKED_REASON = "extra_blocked_reason"
    const val EXTRA_BLOCKED_PHRASE = "extra_blocked_phrase"
    const val EXTRA_IS_STRICT = "extra_is_strict"
    const val EXTRA_ENFORCER_ACTION = "extra_enforcer_action"

    @Volatile
    private var activeReactContext: ReactApplicationContext? = null

    @Volatile
    private var pendingEvent: PendingBlockedEvent? = null

    @Volatile
    private var pendingEnforcerAction: String? = null

    data class PendingBlockedEvent(
      val packageName: String,
      val appLabel: String,
      val reason: String,
      val phrase: String,
      val isStrict: Boolean
    )

    fun setPendingBlockedEvent(
      pkg: String,
      label: String,
      reason: String,
      phrase: String,
      isStrict: Boolean = false
    ) {
      pendingEvent = PendingBlockedEvent(pkg, label, reason, phrase, isStrict)
      val ctx = activeReactContext
      if (ctx != null && ctx.hasActiveReactInstance()) {
        try {
          val map = Arguments.createMap().apply {
            putString("packageName", pkg)
            putString("appLabel", label)
            putString("reason", reason)
            putString("phrase", phrase)
            putBoolean("isStrict", isStrict)
          }
          ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("onBlockedAppIntercepted", map)
          // Clear after successful emit so consumePendingBlockedEvent won't fire a stale duplicate
          pendingEvent = null
        } catch (_: Exception) {
          // Will be consumed on mount via consumePendingBlockedEvent
        }
      }
    }

    fun setPendingEnforcerAction(target: String) {
      pendingEnforcerAction = target
      val ctx = activeReactContext
      if (ctx != null && ctx.hasActiveReactInstance()) {
        try {
          val map = Arguments.createMap().apply {
            putString("target", target)
          }
          ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("onEnforcerAction", map)
          pendingEnforcerAction = null
        } catch (_: Exception) {
          // Will be consumed on mount
        }
      }
    }
  }

  init {
    activeReactContext = reactContext
  }

  override fun getName(): String = "AppBlockerModule"

  private fun todayKey(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

  private fun hasUsagePermission(): Boolean {
    val appOps = reactContext.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager
      ?: return false
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      appOps.unsafeCheckOpNoThrow(
        AppOpsManager.OPSTR_GET_USAGE_STATS,
        Process.myUid(),
        reactContext.packageName
      )
    } else {
      @Suppress("DEPRECATION")
      appOps.checkOpNoThrow(
        AppOpsManager.OPSTR_GET_USAGE_STATS,
        Process.myUid(),
        reactContext.packageName
      )
    }
    return mode == AppOpsManager.MODE_ALLOWED
  }

  private fun isBatteryOptimizationIgnored(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
      pm?.isIgnoringBatteryOptimizations(reactContext.packageName) ?: false
    } else {
      true
    }
  }

  private fun canScheduleExactAlarms(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val am = reactContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
      am?.canScheduleExactAlarms() ?: false
    } else {
      true
    }
  }

  private fun isAccessibilityEnabled(): Boolean {
    if (AppBlockerAccessibilityService.isConnected) return true
    return try {
      val enabled = Settings.Secure.getString(
        reactContext.contentResolver,
        Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
      ) ?: return false
      enabled.contains("${reactContext.packageName}/", ignoreCase = true) ||
        enabled.contains("AppBlockerAccessibilityService", ignoreCase = true)
    } catch (_: Exception) {
      false
    }
  }

  @ReactMethod
  fun getPermissions(promise: Promise) {
    try {
      val overlay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Settings.canDrawOverlays(reactContext)
      } else {
        true
      }
      val map = Arguments.createMap().apply {
        putBoolean("overlayGranted", overlay)
        putBoolean("usageGranted", hasUsagePermission())
        putBoolean("accessibilityGranted", isAccessibilityEnabled())
        putBoolean("exactAlarmsGranted", canScheduleExactAlarms())
        putBoolean("batteryOptimizationIgnored", isBatteryOptimizationIgnored())
        putBoolean("monitorRunning", AppBlockerMonitorService.isRunning)
      }
      promise.resolve(map)
    } catch (_: Exception) {
      val map = Arguments.createMap().apply {
        putBoolean("overlayGranted", false)
        putBoolean("usageGranted", false)
        putBoolean("accessibilityGranted", false)
        putBoolean("exactAlarmsGranted", false)
        putBoolean("batteryOptimizationIgnored", false)
        putBoolean("monitorRunning", false)
      }
      promise.resolve(map)
    }
  }

  @ReactMethod
  fun openAccessibilitySettings(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openExactAlarmSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        Intent(
          Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
          Uri.parse("package:${reactContext.packageName}")
        )
      } else {
        Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.parse("package:${reactContext.packageName}")
        )
      }.apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      try {
        val fallback = Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.parse("package:${reactContext.packageName}")
        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        reactContext.startActivity(fallback)
        promise.resolve(true)
      } catch (_: Exception) {
        promise.resolve(false)
      }
    }

    fun setPendingEnforcerAction(target: String) {
      pendingEnforcerAction = target
      val ctx = activeReactContext
      if (ctx != null && ctx.hasActiveReactInstance()) {
        try {
          val map = Arguments.createMap().apply {
            putString("target", target)
          }
          ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("onEnforcerAction", map)
          pendingEnforcerAction = null
        } catch (_: Exception) {
          // Will be consumed on mount
        }
      }
    }
  }

  @ReactMethod
  fun setFocusLock(
    active: Boolean,
    label: String,
    phrase: String,
    endAtMs: Double,
    paused: Boolean,
    promise: Promise
  ) {
    try {
      val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      prefs.edit()
        .putBoolean(KEY_FOCUS_LOCK_ACTIVE, active)
        .putString(KEY_FOCUS_LOCK_LABEL, label)
        .putString(KEY_FOCUS_LOCK_PHRASE, phrase)
        .putLong(KEY_FOCUS_LOCK_END_AT, if (active && !paused) endAtMs.toLong().coerceAtLeast(0L) else 0L)
        .putBoolean(KEY_FOCUS_LOCK_PAUSED, active && paused)
        .apply()
      AppBlockerMonitorService.syncServiceState(reactContext)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun recordManualStrike(reason: String, promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val today = todayKey()
      val prevDate = prefs.getString(KEY_STRIKES_DATE, "") ?: ""
      val nextStrikes = (if (prevDate == today) prefs.getInt(KEY_STRIKES_COUNT, 0) else 0) + 1
      val threshold = prefs.getInt(KEY_STRIKE_PENALTY_THRESHOLD, 3).coerceIn(1, 10)
      var penaltyUntil = prefs.getLong(KEY_PENALTY_LOCK_UNTIL, 0L)
      val now = System.currentTimeMillis()
      if (nextStrikes >= threshold) {
        val candidate = now + 60L * 60_000L
        if (candidate > penaltyUntil) penaltyUntil = candidate
      }
      prefs.edit()
        .putString(KEY_STRIKES_DATE, today)
        .putInt(KEY_STRIKES_COUNT, nextStrikes)
        .putLong(KEY_PENALTY_LOCK_UNTIL, penaltyUntil)
        .apply()
      AppBlockerMonitorService.syncServiceState(reactContext)
      val map = Arguments.createMap().apply {
        putInt("strikes", nextStrikes)
        putDouble("penaltyLockUntil", penaltyUntil.toDouble())
      }
      promise.resolve(map)
    } catch (_: Exception) {
      val map = Arguments.createMap().apply {
        putInt("strikes", 0)
        putDouble("penaltyLockUntil", 0.0)
      }
      promise.resolve(map)
    }
  }

  @ReactMethod
  fun openOverlaySettings(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        val intent = Intent(
          Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
          Uri.parse("package:${reactContext.packageName}")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(intent)
      }
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openBatteryOptimizationSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Intent(
          Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
          Uri.parse("package:${reactContext.packageName}")
        )
      } else {
        Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.parse("package:${reactContext.packageName}")
        )
      }.apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      try {
        val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallback)
        promise.resolve(true)
      } catch (_: Exception) {
        promise.resolve(false)
      }
    }

    fun setPendingEnforcerAction(target: String) {
      pendingEnforcerAction = target
      val ctx = activeReactContext
      if (ctx != null && ctx.hasActiveReactInstance()) {
        try {
          val map = Arguments.createMap().apply {
            putString("target", target)
          }
          ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("onEnforcerAction", map)
          pendingEnforcerAction = null
        } catch (_: Exception) {
          // Will be consumed on mount
        }
      }
    }
  }

  @ReactMethod
  fun updateRules(
    enabled: Boolean,
    blockedPackagesJson: String,
    strictPackagesJson: String,
    appLimitsJson: String,
    strictConfigPackagesJson: String,
    todayDateKey: String,
    reasonLabel: String,
    phraseText: String,
    strictPhraseText: String,
    nightLockEnabled: Boolean,
    nightStartMin: Int,
    nightEndMin: Int,
    nightWakeLabel: String,
    nightPackagesJson: String,
    floatingBubbleMode: String,
    promise: Promise
  ) {
    try {
      val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      // Merge incoming strict packages into today's immutable native latch (only if written by v2 latch logic)
      val savedVersion = prefs.getInt(KEY_STRICT_LATCH_VERSION, 0)
      val savedLatchDate = prefs.getString(KEY_STRICT_LATCH_DATE, "") ?: ""
      val latchedSet = LinkedHashSet<String>()
      if (savedVersion == CURRENT_STRICT_LATCH_VERSION && savedLatchDate == todayDateKey) {
        try {
          val prev = JSONArray(prefs.getString(KEY_STRICT_LATCHED, "[]") ?: "[]")
          for (i in 0 until prev.length()) {
            val s = prev.optString(i)
            if (s.isNotBlank()) latchedSet.add(s)
          }
        } catch (_: Exception) {}
      }
      try {
        val incoming = JSONArray(strictPackagesJson)
        for (i in 0 until incoming.length()) {
          val s = incoming.optString(i)
          if (s.isNotBlank()) latchedSet.add(s)
        }
      } catch (_: Exception) {}
      val mergedLatch = JSONArray()
      for (s in latchedSet) mergedLatch.put(s)

      prefs.edit()
        .putBoolean(KEY_ENABLED, enabled)
        .putString(KEY_BLOCKED_PACKAGES, blockedPackagesJson)
        .putString(KEY_STRICT_PACKAGES, strictPackagesJson)
        .putString(KEY_APP_LIMITS, appLimitsJson)
        .putString(KEY_STRICT_CONFIG_PACKAGES, strictConfigPackagesJson)
        .putString(KEY_RULES_DATE, todayDateKey)
        .putInt(KEY_STRICT_LATCH_VERSION, CURRENT_STRICT_LATCH_VERSION)
        .putString(KEY_STRICT_LATCH_DATE, todayDateKey)
        .putString(KEY_STRICT_LATCHED, mergedLatch.toString())
        .putBoolean(KEY_NIGHT_LOCK_ENABLED, nightLockEnabled)
        .putInt(KEY_NIGHT_START_MIN, nightStartMin)
        .putInt(KEY_NIGHT_END_MIN, nightEndMin)
        .putString(KEY_NIGHT_WAKE_LABEL, nightWakeLabel)
        .putString(KEY_NIGHT_PACKAGES, nightPackagesJson)
        .putString(KEY_BUBBLE_MODE, floatingBubbleMode.ifBlank { "all" })
        .putString(KEY_REASON, reasonLabel)
        .putString(KEY_PHRASE, phraseText)
        .putString(KEY_STRICT_PHRASE, strictPhraseText)
        .apply()
      AppBlockerMonitorService.syncServiceState(reactContext)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun getNativeStrictLatched(todayDateKey: String, promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val savedVersion = prefs.getInt(KEY_STRICT_LATCH_VERSION, 0)
      val savedDate = prefs.getString(KEY_STRICT_LATCH_DATE, "") ?: ""
      val out = Arguments.createArray()
      if (savedVersion == CURRENT_STRICT_LATCH_VERSION && savedDate == todayDateKey) {
        val arr = JSONArray(prefs.getString(KEY_STRICT_LATCHED, "[]") ?: "[]")
        for (i in 0 until arr.length()) {
          val s = arr.optString(i)
          if (s.isNotBlank()) out.pushString(s)
        }
      }
      promise.resolve(out)
    } catch (_: Exception) {
      promise.resolve(Arguments.createArray())
    }
  }

  @ReactMethod
  fun grantEmergencyUnlock(packageName: String, minutes: Int, promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val today = todayKey()
      val savedVersion = prefs.getInt(KEY_STRICT_LATCH_VERSION, 0)
      val savedDate = prefs.getString(KEY_STRICT_LATCH_DATE, "") ?: ""
      if (savedVersion == CURRENT_STRICT_LATCH_VERSION && savedDate == today) {
        val latched = JSONArray(prefs.getString(KEY_STRICT_LATCHED, "[]") ?: "[]")
        for (i in 0 until latched.length()) {
          if (latched.optString(i) == packageName) {
            // Hard-locked until 12:00 AM — reject emergency unlock!
            promise.resolve(false)
            return
          }
        }
      }
      val raw = prefs.getString(KEY_UNLOCK_MAP, "{}") ?: "{}"
      val map = try { JSONObject(raw) } catch (_: Exception) { JSONObject() }
      val until = System.currentTimeMillis() + minutes.coerceIn(1, 30) * 60_000L
      map.put(packageName, until)
      prefs.edit().putString(KEY_UNLOCK_MAP, map.toString()).apply()
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun consumePendingBlockedEvent(promise: Promise) {
    val ev = pendingEvent
    pendingEvent = null
    if (ev == null) {
      promise.resolve(null)
      return
    }
    val map = Arguments.createMap().apply {
      putString("packageName", ev.packageName)
      putString("appLabel", ev.appLabel)
      putString("reason", ev.reason)
      putString("phrase", ev.phrase)
      putBoolean("isStrict", ev.isStrict)
    }
    promise.resolve(map)
  }

  @ReactMethod
  fun consumePendingEnforcerAction(promise: Promise) {
    val act = pendingEnforcerAction
    pendingEnforcerAction = null
    promise.resolve(act)
  }

  @ReactMethod
  fun syncEnforcementState(configJson: String, promise: Promise) {
    try {
      val obj = JSONObject(configJson)
      val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val ed = prefs.edit()
        .putBoolean(KEY_OVERDUE_LOCK_ENABLED, obj.optBoolean("overdueLockEnabled", true))
        .putString(KEY_OVERDUE_LOCK_SCOPE, obj.optString("overdueLockScope", "blocked"))
        .putInt(KEY_MORNING_DEADLINE_MIN, obj.optInt("morningDeadlineMin", 9 * 60 + 20))
        .putInt(KEY_EVENING_DEADLINE_MIN, obj.optInt("eveningDeadlineMin", 21 * 60 + 50))
        .putBoolean(KEY_TASK_LOCK_ENABLED, obj.optBoolean("taskLockEnabled", true))
        .putInt(KEY_TASK_LOCK_HOUR, obj.optInt("taskLockHour", 18))
        .putInt(KEY_REPEAT_CALL_INTERVAL_MIN, obj.optInt("repeatCallIntervalMin", 20).coerceIn(10, 60))
        .putInt(KEY_MAX_CALL_SNOOZES, obj.optInt("maxCallSnoozes", 2).coerceIn(0, 5))
        .putInt(KEY_STRIKE_PENALTY_THRESHOLD, obj.optInt("strikePenaltyThreshold", 3).coerceIn(1, 10))
        .putString(KEY_CALLER_NAME, obj.optString("callerName", "Sam"))
        .putString(KEY_USER_NAME, obj.optString("userName", "Rishi"))
        .putBoolean(KEY_MISSED_CALL_ENABLED, obj.optBoolean("missedCallEnabled", true))
        .putBoolean(KEY_MORNING_REMINDER_ENABLED, obj.optBoolean("morningReminderEnabled", true))
        .putBoolean(KEY_EVENING_REMINDER_ENABLED, obj.optBoolean("eveningReminderEnabled", true))

      val today = obj.optString("todayDateKey", todayKey())
      if (obj.optBoolean("morningDoneToday", false)) {
        ed.putString(KEY_MORNING_DONE_DATE, today)
      } else if (prefs.getString(KEY_MORNING_DONE_DATE, "") == today) {
        ed.putString(KEY_MORNING_DONE_DATE, "")
      }
      if (obj.optBoolean("launchpadDoneToday", false)) {
        ed.putString(KEY_LAUNCHPAD_DONE_DATE, today)
      } else if (prefs.getString(KEY_LAUNCHPAD_DONE_DATE, "") == today) {
        ed.putString(KEY_LAUNCHPAD_DONE_DATE, "")
      }
      if (obj.optBoolean("eveningDoneToday", false)) {
        ed.putString(KEY_EVENING_DONE_DATE, today)
      } else if (prefs.getString(KEY_EVENING_DONE_DATE, "") == today) {
        ed.putString(KEY_EVENING_DONE_DATE, "")
      }

      ed.putString(KEY_PENDING_MUST_DATE, today)
      ed.putInt(KEY_PENDING_MUST_COUNT, obj.optInt("pendingMustCount", 0).coerceAtLeast(0))
      ed.putString(KEY_TODAY_STUDY_DATE, today)
      ed.putInt(KEY_TODAY_STUDY_MINS, obj.optInt("todayStudyMins", 0).coerceAtLeast(0))
      ed.putBoolean(KEY_HAS_ACTIVE_SPRINT, obj.optBoolean("hasActiveSprint", false))
      ed.apply()

      AppBlockerMonitorService.syncServiceState(reactContext)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun getTodayEnforcementStatus(promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val today = todayKey()
      val strikesDate = prefs.getString(KEY_STRIKES_DATE, "") ?: ""
      val strikes = if (strikesDate == today) prefs.getInt(KEY_STRIKES_COUNT, 0) else 0
      val penaltyUntil = prefs.getLong(KEY_PENALTY_LOCK_UNTIL, 0L)
      val snoozeDate = prefs.getString(KEY_CALL_SNOOZES_DATE, "") ?: ""
      val morningSnoozes = if (snoozeDate == today) prefs.getInt(KEY_CALL_SNOOZES_MORNING, 0) else 0
      val eveningSnoozes = if (snoozeDate == today) prefs.getInt(KEY_CALL_SNOOZES_EVENING, 0) else 0
      val map = Arguments.createMap().apply {
        putInt("strikes", strikes)
        putDouble("penaltyLockUntil", penaltyUntil.toDouble())
        putInt("morningSnoozes", morningSnoozes)
        putInt("eveningSnoozes", eveningSnoozes)
      }
      promise.resolve(map)
    } catch (_: Exception) {
      val map = Arguments.createMap().apply {
        putInt("strikes", 0)
        putDouble("penaltyLockUntil", 0.0)
        putInt("morningSnoozes", 0)
        putInt("eveningSnoozes", 0)
      }
      promise.resolve(map)
    }
  }

  @ReactMethod
  fun scheduleEnforcerNotifications(itemsJson: String, promise: Promise) {
    try {
      EnforcerNotificationReceiver.cancelAllScheduled(reactContext)
      val arr = JSONArray(itemsJson)
      var count = 0
      for (i in 0 until arr.length()) {
        val item = arr.optJSONObject(i) ?: continue
        val slotId = item.optInt("slotId", 51000 + i)
        val triggerAt = item.optLong("triggerAtMs", 0L)
        val title = item.optString("title", "CADENCE · EXECUTE")
        val body = item.optString("body", "Execute your next step now.")
        val target = item.optString("target", "home")
        val shameLabel = item.optString("shameLabel", "I CHOOSE EXCUSES")
        val requireNotDone = item.optString("requireNotDone", "")
        if (triggerAt > System.currentTimeMillis() + 5_000L) {
          EnforcerNotificationReceiver.schedulePing(
            reactContext,
            slotId,
            triggerAt,
            title,
            body,
            target,
            shameLabel,
            requireNotDone
          )
          count++
        }
      }
      promise.resolve(count)
    } catch (_: Exception) {
      promise.resolve(0)
    }
  }

  @ReactMethod
  fun cancelAllEnforcerNotifications(promise: Promise) {
    try {
      EnforcerNotificationReceiver.cancelAllScheduled(reactContext)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun triggerTestEnforcerNotification(title: String, body: String, target: String, shameLabel: String, promise: Promise) {
    try {
      EnforcerNotificationReceiver.postEnforcerNotification(
        reactContext,
        59999,
        title.ifBlank { "REALITY CHECK · EXECUTE" },
        body.ifBlank { "Nothing changes until you move. Tap Execute or admit you're skipping." },
        target.ifBlank { "home" },
        shameLabel.ifBlank { "I CHOOSE EXCUSES" }
      )
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }
}
