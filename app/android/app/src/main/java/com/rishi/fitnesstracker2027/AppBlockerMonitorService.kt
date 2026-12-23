package com.rishi.fitnesstracker2027

import android.app.AppOpsManager
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.provider.Settings
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Banking-safe App Blocker Foreground Monitor Service.
 * Uses Android UsageStatsManager (Usage Access) instead of AccessibilityService,
 * so Google Pay and UPI/banking apps never flag Cadence with Accessibility warnings.
 */
class AppBlockerMonitorService : Service() {

  companion object {
    private const val CHANNEL_ID = "cadence_blocker_monitor"
    private const val NOTIF_ID = 42091
    private const val POLL_INTERVAL_MS = 450L
    private const val PREF_ELAPSED_DATE = "bubble_elapsed_date_v2"
    private const val PREF_ELAPSED_MAP = "bubble_elapsed_map_v2"

    @Volatile
    var isRunning: Boolean = false
      private set

    @Volatile
    private var activeInstance: AppBlockerMonitorService? = null

    fun onInstantForegroundPackage(context: Context, pkg: String) {
      val inst = activeInstance
      if (inst != null) {
        inst.handleInstantPackageFromAccessibility(pkg)
      } else {
        syncServiceState(context)
      }
    }

    fun shouldRun(context: Context): Boolean {
      val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
      if (prefs.getBoolean(AppBlockerModule.KEY_FOCUS_LOCK_ACTIVE, false)) return true
      if (prefs.getBoolean(AppBlockerModule.KEY_ENABLED, false)) return true
      val bubbleMode = prefs.getString(AppBlockerModule.KEY_BUBBLE_MODE, "all") ?: "all"
      val canOverlay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Settings.canDrawOverlays(context)
      } else {
        true
      }
      if (bubbleMode != "off" && canOverlay) return true
      // Keep running if any strict lock is latched for today
      val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
      val savedVersion = prefs.getInt(AppBlockerModule.KEY_STRICT_LATCH_VERSION, 0)
      val savedDate = prefs.getString(AppBlockerModule.KEY_STRICT_LATCH_DATE, "") ?: ""
      if (savedVersion == AppBlockerModule.CURRENT_STRICT_LATCH_VERSION && savedDate == today) {
        val raw = prefs.getString(AppBlockerModule.KEY_STRICT_LATCHED, "[]") ?: "[]"
        if (raw.length > 2) return true
      }
      return false
    }

    fun hasUsageAccess(context: Context): Boolean {
      return try {
        val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          appOps.unsafeCheckOpNoThrow(
            AppOpsManager.OPSTR_GET_USAGE_STATS,
            Process.myUid(),
            context.packageName
          )
        } else {
          @Suppress("DEPRECATION")
          appOps.checkOpNoThrow(
            AppOpsManager.OPSTR_GET_USAGE_STATS,
            Process.myUid(),
            context.packageName
          )
        }
        mode == AppOpsManager.MODE_ALLOWED
      } catch (_: Exception) {
        false
      }
    }

    fun syncServiceState(context: Context) {
      val appCtx = context.applicationContext
      val wantRun = shouldRun(appCtx) && (hasUsageAccess(appCtx) || AppBlockerAccessibilityService.isConnected)
      val intent = Intent(appCtx, AppBlockerMonitorService::class.java)
      try {
        if (wantRun) {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            appCtx.startForegroundService(intent)
          } else {
            appCtx.startService(intent)
          }
        } else if (isRunning) {
          appCtx.stopService(intent)
        }
      } catch (_: Exception) {
        // Android 12+/15+ background FGS restriction if called from background; will retry on next foreground open
      }
    }
  }

  private val handler = Handler(Looper.getMainLooper())
  private var pollingActive = false
  private var currentFgPkg: String? = null
  private var lastEventScanTs: Long = 0L
  private var lastInstantFgTs: Long = 0L
  private var stickyShieldUntilMs: Long = 0L
  private var lastInterceptPkg: String? = null
  private var lastInterceptAt: Long = 0L
  private var usageCacheDate: String = ""
  private val usageCheckCacheAt = HashMap<String, Long>()
  private val usageCheckCacheMs = HashMap<String, Long>()
  private var homePackages: Set<String> = emptySet()

  // Live persistent per-app daily stopwatch
  private var activeBubblePkg: String? = null
  private var activeBubbleDate: String = ""
  private var activeBubbleCountFromMin: Int = 0
  private var activeTodayMs: Long = 0L
  private var activeSessionMs: Long = 0L
  private var activeLastTickTs: Long = 0L
  private var activeLastUsageSyncTs: Long = 0L
  private var elapsedStoreDate: String = ""
  private val elapsedStoreMs = HashMap<String, Long>()
  private var lastElapsedPersistTs: Long = 0L

  private var lastNotifText: String = ""
  private var lastKnownBubbleMode: String = ""
  private lateinit var bubbleController: FloatingBubbleController
  private lateinit var blockOverlay: FullScreenBlockOverlay

  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      when (intent?.action) {
        Intent.ACTION_SCREEN_OFF -> {
          currentFgPkg = null
          pauseActiveStopwatch(persist = true)
          if (::bubbleController.isInitialized) bubbleController.hide()
          if (::blockOverlay.isInitialized) blockOverlay.hide()
          pausePolling()
        }
        Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> {
          lastEventScanTs = 0L
          resumePolling()
        }
      }
    }
  }

  private val pollRunnable = object : Runnable {
    override fun run() {
      if (!pollingActive) return
      try {
        if (!shouldRun(this@AppBlockerMonitorService) ||
          (!hasUsageAccess(this@AppBlockerMonitorService) && !AppBlockerAccessibilityService.isConnected)
        ) {
          stopSelf()
          return
        }
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (pm != null && !pm.isInteractive) {
          currentFgPkg = null
          pauseActiveStopwatch(persist = true)
          if (::bubbleController.isInitialized) bubbleController.hide()
          if (::blockOverlay.isInitialized) blockOverlay.hide()
          pausePolling()
          return
        }
        pollForegroundApp()
      } catch (_: Exception) {
        // Never crash the foreground monitor
      }
      if (pollingActive) {
        handler.postDelayed(this, POLL_INTERVAL_MS)
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    isRunning = true
    activeInstance = this
    homePackages = resolveHomePackages()
    loadElapsedStoreForToday(todayKey())
    bubbleController = FloatingBubbleController(this)
    blockOverlay = FullScreenBlockOverlay(this)
    createSilentChannel()
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_OFF)
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_USER_PRESENT)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      @Suppress("UnspecifiedRegisterReceiverFlag")
      registerReceiver(screenReceiver, filter)
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!shouldRun(this) || (!hasUsageAccess(this) && !AppBlockerAccessibilityService.isConnected)) {
      stopSelf()
      return START_NOT_STICKY
    }
    val notif = buildNotification()
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
      } else {
        startForeground(NOTIF_ID, notif)
      }
    } catch (_: Exception) {
      stopSelf()
      return START_NOT_STICKY
    }
    val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
    if (pm == null || pm.isInteractive) {
      resumePolling()
    }
    return START_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    if (activeInstance === this) {
      activeInstance = null
    }
    pausePolling()
    pauseActiveStopwatch(persist = true)
    if (::bubbleController.isInitialized) {
      bubbleController.hide()
    }
    if (::blockOverlay.isInitialized) {
      blockOverlay.hide()
    }
    isRunning = false
    try {
      unregisterReceiver(screenReceiver)
    } catch (_: Exception) {
      // Already unregistered
    }
    super.onDestroy()
  }

  private fun resumePolling() {
    if (pollingActive) return
    pollingActive = true
    handler.removeCallbacks(pollRunnable)
    handler.post(pollRunnable)
  }

  private fun pausePolling() {
    pollingActive = false
    handler.removeCallbacks(pollRunnable)
  }

  private fun createSilentChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      val ch = NotificationChannel(
        CHANNEL_ID,
        "App Guard Monitor",
        NotificationManager.IMPORTANCE_MIN
      ).apply {
        description = "Quiet background monitor for Cadence app limits and study lock"
        setShowBadge(false)
        enableLights(false)
        enableVibration(false)
        setSound(null, null)
      }
      nm.createNotificationChannel(ch)
    }
  }

  private fun isFocusLockActiveNow(prefs: SharedPreferences, now: Long): Boolean {
    if (!prefs.getBoolean(AppBlockerModule.KEY_FOCUS_LOCK_ACTIVE, false)) return false
    val paused = prefs.getBoolean(AppBlockerModule.KEY_FOCUS_LOCK_PAUSED, false)
    val endAtMs = prefs.getLong(AppBlockerModule.KEY_FOCUS_LOCK_END_AT, 0L)
    if (!paused && endAtMs > 0L && now >= endAtMs) {
      // Auto-lift Study Lock natively at exact 00:00 even if Cadence is in background / screen off
      prefs.edit()
        .putBoolean(AppBlockerModule.KEY_FOCUS_LOCK_ACTIVE, false)
        .putLong(AppBlockerModule.KEY_FOCUS_LOCK_END_AT, 0L)
        .putBoolean(AppBlockerModule.KEY_FOCUS_LOCK_PAUSED, false)
        .apply()
      return false
    }
    return true
  }

  private fun buildNotification(): Notification {
    val prefs = getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
    val isFocus = isFocusLockActiveNow(prefs, System.currentTimeMillis())
    val text = if (isFocus) {
      prefs.getString(AppBlockerModule.KEY_FOCUS_LOCK_LABEL, "Study Lock active") ?: "Study Lock active"
    } else if (AppBlockerAccessibilityService.isConnected) {
      "App guard active · 0ms instant lock"
    } else {
      "App guard active · Usage guard"
    }
    lastNotifText = text

    val launchIntent = Intent(this, MainActivity::class.java).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
      (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
    val pi = PendingIntent.getActivity(this, 0, launchIntent, piFlags)

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle("Cadence")
      .setContentText(text)
      .setOngoing(true)
      .setSilent(true)
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setContentIntent(pi)
      .build()
  }

  private fun maybeUpdateNotification() {
    val prefs = getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
    val isFocus = isFocusLockActiveNow(prefs, System.currentTimeMillis())
    val nextText = if (isFocus) {
      prefs.getString(AppBlockerModule.KEY_FOCUS_LOCK_LABEL, "Study Lock active") ?: "Study Lock active"
    } else if (AppBlockerAccessibilityService.isConnected) {
      "App guard active · 0ms instant lock"
    } else {
      "App guard active · Usage guard"
    }
    if (nextText != lastNotifText) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      nm?.notify(NOTIF_ID, buildNotification())
    }
  }

  private fun resolveHomePackages(): Set<String> {
    val out = HashSet<String>()
    try {
      val homeIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
      val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        packageManager.queryIntentActivities(
          homeIntent,
          PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong())
        )
      } else {
        @Suppress("DEPRECATION")
        packageManager.queryIntentActivities(homeIntent, PackageManager.MATCH_ALL)
      }
      for (ri in list) {
        val pkg = ri.activityInfo?.packageName
        if (!pkg.isNullOrBlank()) out.add(pkg)
      }
    } catch (_: Exception) {
      // Fallback heuristic in isHomeLauncher() still covers standard launchers
    }
    return out
  }

  private fun isHomeLauncher(pkg: String): Boolean {
    if (pkg in homePackages) return true
    val lower = pkg.lowercase()
    return lower.contains("launcher") ||
      lower == "com.miui.home" ||
      lower == "com.sec.android.app.launcher" ||
      lower == "com.oneplus.launcher" ||
      lower == "com.oppo.launcher" ||
      lower == "com.nothing.launcher" ||
      lower.endsWith(".home")
  }

  private fun isTransientUiPkg(pkg: String): Boolean {
    if (pkg == "android" || pkg == "com.android.systemui") return true
    val lower = pkg.lowercase()
    return lower.contains("inputmethod") || lower.contains("keyboard")
  }

  private fun loadElapsedStoreForToday(today: String) {
    if (elapsedStoreDate == today) return
    elapsedStoreDate = today
    elapsedStoreMs.clear()
    try {
      val prefs = getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
      val savedDate = prefs.getString(PREF_ELAPSED_DATE, "") ?: ""
      if (savedDate == today) {
        val obj = JSONObject(prefs.getString(PREF_ELAPSED_MAP, "{}") ?: "{}")
        val keys = obj.keys()
        while (keys.hasNext()) {
          val k = keys.next()
          val v = obj.optLong(k, 0L)
          if (v > 0L) elapsedStoreMs[k] = v
        }
      }
    } catch (_: Exception) {
      // Start fresh on malformed JSON
    }
  }

  private fun persistElapsedStore(now: Long = System.currentTimeMillis()) {
    if (elapsedStoreDate.isBlank()) return
    lastElapsedPersistTs = now
    try {
      val obj = JSONObject()
      for ((k, v) in elapsedStoreMs) {
        obj.put(k, v)
      }
      val prefs = getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
      prefs.edit()
        .putString(PREF_ELAPSED_DATE, elapsedStoreDate)
        .putString(PREF_ELAPSED_MAP, obj.toString())
        .apply()
    } catch (_: Exception) {
      // Ignore
    }
  }

  private fun pauseActiveStopwatch(persist: Boolean) {
    val hadActive = activeBubblePkg != null
    activeBubblePkg = null
    activeLastTickTs = 0L
    if (persist && hadActive) {
      persistElapsedStore()
    }
  }

  private fun handleInstantPackageFromAccessibility(pkg: String) {
    handler.post {
      try {
        val now = System.currentTimeMillis()
        currentFgPkg = pkg
        lastInstantFgTs = now
        processActivePackage(pkg, now)
      } catch (_: Exception) {
        // Never crash from accessibility callback
      }
    }
  }

  private fun processActivePackage(pkg: String?, now: Long) {
    val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
    if (km != null && km.isKeyguardLocked) {
      pauseActiveStopwatch(persist = true)
      bubbleController.hide()
      blockOverlay.hide()
      return
    }

    if (pkg.isNullOrBlank()) {
      pauseActiveStopwatch(persist = true)
      bubbleController.hide()
      if (now > stickyShieldUntilMs) {
        blockOverlay.hide()
      }
      return
    }
    if (isSafeSystemApp(pkg)) {
      pauseActiveStopwatch(persist = true)
      bubbleController.hide()
      // If we just kicked a blocked app to Home via GLOBAL_ACTION_HOME, keep the full-screen shield
      // visible until user taps Back to Cadence / Go to Home Screen (or sticky window passes)
      if (!isHomeLauncher(pkg) || now > stickyShieldUntilMs) {
        blockOverlay.hide()
      }
      return
    }
    val blockedNow = evaluateAndBlockIfNeeded(pkg, now)
    if (blockedNow) {
      pauseActiveStopwatch(persist = true)
      bubbleController.hide()
    } else {
      blockOverlay.hide()
      updateFloatingBubble(pkg, now)
    }
  }

  private fun pollForegroundApp() {
    val now = System.currentTimeMillis()
    val hasRecentInstant = AppBlockerAccessibilityService.isConnected &&
      currentFgPkg != null &&
      (now - lastInstantFgTs) < 2_500L

    if (!hasRecentInstant && hasUsageAccess(this)) {
      val usm = getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
      if (usm != null) {
        val scanFrom = if (currentFgPkg == null || lastEventScanTs <= 0L) {
          // Cold start / screen wake: look back 15 min so an already-open app is detected immediately
          now - 15L * 60_000L
        } else if ((now - lastEventScanTs) > 60_000L) {
          now - 60_000L
        } else {
          // 1.5s overlap guarantees slightly delayed UsageEvents are never skipped
          (lastEventScanTs - 1_500L).coerceAtLeast(now - 60_000L)
        }
        val events = usm.queryEvents(scanFrom, now)
        val ev = UsageEvents.Event()
        val resumedType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          UsageEvents.Event.ACTIVITY_RESUMED
        } else {
          @Suppress("DEPRECATION")
          UsageEvents.Event.MOVE_TO_FOREGROUND
        }
        val keyguardShownType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          UsageEvents.Event.KEYGUARD_SHOWN
        } else {
          17
        }
        val shutdownType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          UsageEvents.Event.DEVICE_SHUTDOWN
        } else {
          26
        }

        var latestTs = lastEventScanTs
        var sawForegroundEvent = false
        while (events.hasNextEvent()) {
          events.getNextEvent(ev)
          if (ev.timeStamp > latestTs) latestTs = ev.timeStamp
          when (ev.eventType) {
            resumedType -> {
              val pkg = ev.packageName
              if (!pkg.isNullOrBlank() && !isTransientUiPkg(pkg)) {
                currentFgPkg = pkg
                sawForegroundEvent = true
              }
            }
            UsageEvents.Event.SCREEN_NON_INTERACTIVE, keyguardShownType, shutdownType -> {
              currentFgPkg = null
              sawForegroundEvent = true
            }
          }
        }
        if (latestTs > lastEventScanTs) {
          lastEventScanTs = latestTs
        }

        // Fallback for multi-activity / batched-event apps (like Reddit) when Accessibility is OFF
        if (!sawForegroundEvent && !AppBlockerAccessibilityService.isConnected) {
          try {
            val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, now - 45_000L, now)
            if (!stats.isNullOrEmpty()) {
              var bestPkg: String? = null
              var bestLastUsed = 0L
              for (s in stats) {
                val sp = s.packageName ?: continue
                if (isTransientUiPkg(sp)) continue
                val lastUsed = s.lastTimeUsed
                if (lastUsed > bestLastUsed && (now - lastUsed) <= 15_000L) {
                  bestLastUsed = lastUsed
                  bestPkg = sp
                }
              }
              if (bestPkg != null && bestLastUsed > (latestTs - 500L)) {
                currentFgPkg = bestPkg
              }
            }
          } catch (_: Exception) {
            // Ignore UsageStats fallback errors
          }
        }
      }
    }

    maybeUpdateNotification()
    processActivePackage(currentFgPkg, now)
  }

  private fun isSensitiveBankingOrSystemApp(pkg: String): Boolean {
    if (pkg.isBlank()) return true
    if (pkg == packageName) return true
    if (pkg == "android" || pkg == "com.android.systemui" || pkg == "com.android.settings") return true
    val lower = pkg.lowercase()
    return lower.contains("paisa") ||
      lower.contains("wallet") ||
      lower.contains("phonepe") ||
      lower.contains("paytm") ||
      lower.contains("net.one97") ||
      lower.contains("upi") ||
      lower.contains("bhim") ||
      lower.contains("npci") ||
      lower.contains("cred") ||
      lower.contains("dreamplug") ||
      lower.contains("bank") ||
      lower.contains("hdfc") ||
      lower.contains("icici") ||
      lower.contains("sbi") ||
      lower.contains("yono") ||
      lower.contains("axis") ||
      lower.contains("kotak") ||
      lower.contains("idfc") ||
      lower.contains("indusind") ||
      lower.contains("canara") ||
      lower.contains("pnb") ||
      lower.contains("razorpay") ||
      lower.contains("paypal") ||
      lower.contains("groww") ||
      lower.contains("zerodha") ||
      lower.contains("kite") ||
      lower.contains("upstox") ||
      lower.contains("angelbroking") ||
      lower.contains("authenticator") ||
      lower.contains("keepass") ||
      lower.contains("bitwarden") ||
      lower.contains("1password") ||
      lower.contains("lastpass") ||
      lower.contains("dashlane") ||
      lower.contains("autofill") ||
      lower.contains("biometric") ||
      lower.contains("keyguard") ||
      lower.contains("permissioncontroller") ||
      lower.contains("packageinstaller") ||
      lower.contains("incallui") ||
      lower.contains("dialer") ||
      lower.contains("telecom") ||
      lower.contains("emergency") ||
      lower.contains("camera") ||
      lower.contains("inputmethod") ||
      lower.contains("keyboard")
  }

  private fun getDaytimeCountStartMin(prefs: SharedPreferences, now: Long): Int {
    if (!prefs.getBoolean(AppBlockerModule.KEY_NIGHT_LOCK_ENABLED, false)) return 0
    val bedMin = prefs.getInt(AppBlockerModule.KEY_NIGHT_START_MIN, -1)
    val wakeMin = prefs.getInt(AppBlockerModule.KEY_NIGHT_END_MIN, -1)
    if (bedMin < 0 || wakeMin <= 0 || bedMin >= wakeMin) return 0
    val cal = Calendar.getInstance().apply { timeInMillis = now }
    val nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
    // For night windows like 12:00 AM (0) -> 9:00 AM (540), count daytime allowance strictly from 9:00 AM onward
    return if (nowMin >= wakeMin) wakeMin else 0
  }

  private fun updateFloatingBubble(pkg: String, now: Long) {
    if (!::bubbleController.isInitialized) return
    val prefs = getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
    val bubbleMode = prefs.getString(AppBlockerModule.KEY_BUBBLE_MODE, "all") ?: "all"
    if (bubbleMode != lastKnownBubbleMode) {
      lastKnownBubbleMode = bubbleMode
      bubbleController.clearSnooze()
    }
    if (bubbleMode == "off") {
      pauseActiveStopwatch(persist = true)
      bubbleController.hide()
      return
    }
    // Never render over lock screen
    val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
    if (km != null && km.isKeyguardLocked) {
      pauseActiveStopwatch(persist = true)
      bubbleController.hide()
      return
    }
    // Never show on Home Screen, Cadence itself, Google Pay, UPI, banking, password managers, permissions, settings, camera
    if (isHomeLauncher(pkg) || isSensitiveBankingOrSystemApp(pkg)) {
      pauseActiveStopwatch(persist = true)
      bubbleController.hide()
      return
    }

    val today = todayKey(now)
    loadElapsedStoreForToday(today)

    val limitsRaw = prefs.getString(AppBlockerModule.KEY_APP_LIMITS, "{}") ?: "{}"
    var cappedLimit = 0
    try {
      val limits = JSONObject(limitsRaw)
      if (limits.has(pkg)) {
        cappedLimit = limits.optInt(pkg, 0)
      }
    } catch (_: Exception) {
      // Ignore
    }

    if (cappedLimit <= 0 && bubbleMode != "all") {
      pauseActiveStopwatch(persist = true)
      bubbleController.hide()
      return
    }

    val countFromMin = if (cappedLimit > 0) getDaytimeCountStartMin(prefs, now) else 0
    val storeKey = "$pkg@$countFromMin"

    val switchedAppOrDay = activeBubblePkg != pkg ||
      activeBubbleDate != today ||
      activeBubbleCountFromMin != countFromMin

    if (switchedAppOrDay) {
      if (activeBubblePkg != null) {
        persistElapsedStore(now)
      }
      val queriedMs = getTodayUsageMs(pkg, now, today, countFromMin, 0L)
      val savedMs = elapsedStoreMs[storeKey] ?: 0L
      activeBubblePkg = pkg
      activeBubbleDate = today
      activeBubbleCountFromMin = countFromMin
      activeTodayMs = maxOf(queriedMs, savedMs)
      activeSessionMs = 0L
      activeLastTickTs = now
      activeLastUsageSyncTs = now
      elapsedStoreMs[storeKey] = activeTodayMs
      bubbleController.resetSessionToggle()
    } else {
      val delta = if (activeLastTickTs > 0L) {
        (now - activeLastTickTs).coerceIn(0L, 4_000L)
      } else {
        0L
      }
      activeTodayMs += delta
      activeSessionMs += delta
      activeLastTickTs = now

      // Periodically reconcile upward with UsageStatsManager (every 30s) without ever jumping backwards
      if ((now - activeLastUsageSyncTs) >= 30_000L) {
        val queriedMs = getTodayUsageMs(pkg, now, today, countFromMin, 0L)
        if (queriedMs > activeTodayMs) {
          activeTodayMs = queriedMs
        }
        activeLastUsageSyncTs = now
      }
      elapsedStoreMs[storeKey] = activeTodayMs
      if ((now - lastElapsedPersistTs) >= 10_000L) {
        persistElapsedStore(now)
      }
    }

    bubbleController.updateTimer(
      todayMs = activeTodayMs,
      sessionMs = activeSessionMs,
      capMinutes = cappedLimit,
      now = now
    )
  }

  private fun todayKey(now: Long = System.currentTimeMillis()): String {
    return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(now))
  }

  private fun isSafeSystemApp(pkg: String): Boolean {
    if (pkg.isBlank()) return true
    if (pkg == packageName) return true
    if (pkg == "android" || pkg == "com.android.systemui" || pkg == "com.android.settings") return true
    if (isHomeLauncher(pkg)) return true
    val lower = pkg.lowercase()
    return lower.contains("dialer") ||
      lower.contains("telecom") ||
      lower.contains("incallui") ||
      lower.contains("deskclock") ||
      lower.contains("clock") ||
      lower.contains("inputmethod") ||
      lower.contains("keyboard") ||
      lower.contains("permissioncontroller")
  }

  private fun resolveAppLabel(pkg: String): String {
    return try {
      val pm = packageManager
      val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getApplicationInfo(pkg, PackageManager.ApplicationInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getApplicationInfo(pkg, 0)
      }
      pm.getApplicationLabel(info)?.toString()?.trim()?.ifEmpty { pkg } ?: pkg
    } catch (_: Exception) {
      pkg.substringAfterLast('.').replaceFirstChar { it.uppercase() }
    }
  }

  private fun jsonArrayContains(raw: String?, target: String): Boolean {
    if (raw.isNullOrBlank()) return false
    return try {
      val arr = JSONArray(raw)
      for (i in 0 until arr.length()) {
        if (arr.optString(i) == target) return true
      }
      false
    } catch (_: Exception) {
      false
    }
  }

  private fun isInNightWindowNow(prefs: SharedPreferences, now: Long): Boolean {
    if (!prefs.getBoolean(AppBlockerModule.KEY_NIGHT_LOCK_ENABLED, false)) return false
    val bedMin = prefs.getInt(AppBlockerModule.KEY_NIGHT_START_MIN, -1)
    val wakeMin = prefs.getInt(AppBlockerModule.KEY_NIGHT_END_MIN, -1)
    if (bedMin < 0 || wakeMin < 0 || bedMin == wakeMin) return false
    val cal = Calendar.getInstance().apply { timeInMillis = now }
    val nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
    return if (bedMin < wakeMin) {
      nowMin in bedMin until wakeMin
    } else {
      nowMin >= bedMin || nowMin < wakeMin
    }
  }

  private fun getTodayUsageMinutes(
    pkg: String,
    now: Long,
    today: String,
    countFromMinOfDay: Int = 0,
    cacheTtlMs: Long = 12_000L
  ): Int {
    return (getTodayUsageMs(pkg, now, today, countFromMinOfDay, cacheTtlMs) / 60_000L).toInt()
  }

  private fun getTodayUsageMs(
    pkg: String,
    now: Long,
    today: String,
    countFromMinOfDay: Int = 0,
    cacheTtlMs: Long = 12_000L
  ): Long {
    val cacheKey = "$pkg@$countFromMinOfDay"
    if (usageCacheDate != today) {
      usageCacheDate = today
      usageCheckCacheAt.clear()
      usageCheckCacheMs.clear()
    }
    val cachedAt = usageCheckCacheAt[cacheKey] ?: 0L
    if (cacheTtlMs > 0L && (now - cachedAt) < cacheTtlMs) {
      return usageCheckCacheMs[cacheKey] ?: 0L
    }
    return try {
      val usm = getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return 0L
      val startHour = (countFromMinOfDay / 60).coerceIn(0, 23)
      val startMinute = (countFromMinOfDay % 60).coerceIn(0, 59)
      val cal = Calendar.getInstance().apply {
        timeInMillis = now
        set(Calendar.HOUR_OF_DAY, startHour)
        set(Calendar.MINUTE, startMinute)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
      }
      val start = cal.timeInMillis.coerceAtMost(now)
      val events = usm.queryEvents(start, now)
      val ev = UsageEvents.Event()
      val resumedType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        UsageEvents.Event.ACTIVITY_RESUMED
      } else {
        @Suppress("DEPRECATION")
        UsageEvents.Event.MOVE_TO_FOREGROUND
      }
      val pausedType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        UsageEvents.Event.ACTIVITY_PAUSED
      } else {
        @Suppress("DEPRECATION")
        UsageEvents.Event.MOVE_TO_BACKGROUND
      }
      val keyguardShownType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        UsageEvents.Event.KEYGUARD_SHOWN
      } else {
        17
      }
      val shutdownType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        UsageEvents.Event.DEVICE_SHUTDOWN
      } else {
        26
      }

      // Component-aware session tracking so multi-activity / splash apps (like Reddit:
      // SplashActivity -> MainActivity -> SplashActivity STOPPED) never prematurely close active sessions!
      val activeComponents = HashSet<String>()
      var trackedFgPkg: String? = null
      var trackedFgStart = 0L
      var totalMs = 0L

      fun closeIfTarget(endTs: Long) {
        if (trackedFgPkg == pkg && trackedFgStart > 0L) {
          val delta = (endTs - trackedFgStart).coerceAtLeast(0L)
          if (delta < 6L * 60L * 60L * 1000L) {
            totalMs += delta
          }
        }
        trackedFgPkg = null
        trackedFgStart = 0L
        activeComponents.clear()
      }

      while (events.hasNextEvent()) {
        events.getNextEvent(ev)
        val evPkg = ev.packageName ?: ""
        val evCls = ev.className ?: ""
        val compKey = "$evPkg/$evCls"
        val ts = ev.timeStamp
        when (ev.eventType) {
          UsageEvents.Event.SCREEN_NON_INTERACTIVE, keyguardShownType, shutdownType -> {
            closeIfTarget(ts)
          }
          resumedType -> {
            if (isTransientUiPkg(evPkg)) continue
            if (trackedFgPkg != null && trackedFgPkg != evPkg) {
              closeIfTarget(ts)
            }
            activeComponents.add(compKey)
            if (trackedFgPkg != evPkg || trackedFgStart == 0L) {
              trackedFgPkg = evPkg
              trackedFgStart = ts
            }
          }
          pausedType, UsageEvents.Event.ACTIVITY_STOPPED -> {
            if (trackedFgPkg == evPkg) {
              activeComponents.remove(compKey)
              // Only close the session when NO resumed activities remain for this package
              val stillActiveForPkg = activeComponents.any { it.startsWith("$evPkg/") }
              if (!stillActiveForPkg) {
                closeIfTarget(ts)
              }
            }
          }
        }
      }

      val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
      val screenAwake = pm == null || pm.isInteractive
      if (screenAwake && trackedFgPkg == pkg && trackedFgStart in start..now) {
        val delta = (now - trackedFgStart).coerceAtLeast(0L)
        if (delta < 6L * 60L * 60L * 1000L) {
          totalMs += delta
        }
      }

      usageCheckCacheAt[cacheKey] = now
      usageCheckCacheMs[cacheKey] = totalMs
      totalMs
    } catch (_: Exception) {
      0L
    }
  }

  private fun isLatchedStrictToday(prefs: SharedPreferences, pkg: String, today: String): Boolean {
    val savedVersion = prefs.getInt(AppBlockerModule.KEY_STRICT_LATCH_VERSION, 0)
    if (savedVersion != AppBlockerModule.CURRENT_STRICT_LATCH_VERSION) return false
    val savedDate = prefs.getString(AppBlockerModule.KEY_STRICT_LATCH_DATE, "") ?: ""
    if (savedDate != today) return false
    return jsonArrayContains(prefs.getString(AppBlockerModule.KEY_STRICT_LATCHED, "[]"), pkg)
  }

  private fun latchStrictToday(prefs: SharedPreferences, pkg: String, today: String) {
    val savedVersion = prefs.getInt(AppBlockerModule.KEY_STRICT_LATCH_VERSION, 0)
    val savedDate = prefs.getString(AppBlockerModule.KEY_STRICT_LATCH_DATE, "") ?: ""
    val arr = if (savedVersion == AppBlockerModule.CURRENT_STRICT_LATCH_VERSION && savedDate == today) {
      try {
        JSONArray(prefs.getString(AppBlockerModule.KEY_STRICT_LATCHED, "[]") ?: "[]")
      } catch (_: Exception) {
        JSONArray()
      }
    } else {
      JSONArray()
    }
    var exists = false
    for (i in 0 until arr.length()) {
      if (arr.optString(i) == pkg) {
        exists = true
        break
      }
    }
    if (!exists) arr.put(pkg)
    prefs.edit()
      .putInt(AppBlockerModule.KEY_STRICT_LATCH_VERSION, AppBlockerModule.CURRENT_STRICT_LATCH_VERSION)
      .putString(AppBlockerModule.KEY_STRICT_LATCH_DATE, today)
      .putString(AppBlockerModule.KEY_STRICT_LATCHED, arr.toString())
      .apply()
  }

  private fun isEssentialWhitelistedApp(pkg: String): Boolean {
    if (isSafeSystemApp(pkg) || isSensitiveBankingOrSystemApp(pkg)) return true
    val lower = pkg.lowercase()
    return lower.contains("messaging") ||
      lower.contains("mms") ||
      lower.contains("sms") ||
      lower == "com.google.android.apps.maps" ||
      lower.contains("waze") ||
      lower.contains("contacts") ||
      lower.contains("calculator")
  }

  private fun evaluateAndBlockIfNeeded(pkg: String, now: Long): Boolean {
    val prefs = getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
    val today = todayKey(now)
    val rulesDate = prefs.getString(AppBlockerModule.KEY_RULES_DATE, "") ?: ""
    val blockerEnabled = prefs.getBoolean(AppBlockerModule.KEY_ENABLED, false)
    val nightPackagesRaw = prefs.getString(AppBlockerModule.KEY_NIGHT_PACKAGES, "[]") ?: "[]"
    val isConfiguredDistraction = jsonArrayContains(nightPackagesRaw, pkg)

    // 0. Active Strict Study Timer Lock — blocks non-essential apps until exact 00:00 (auto-lifts natively)
    val isFocusLock = isFocusLockActiveNow(prefs, now)
    if (isFocusLock && !isSensitiveBankingOrSystemApp(pkg)) {
      val focusReason = prefs.getString(AppBlockerModule.KEY_FOCUS_LOCK_LABEL, "Study Lock · Active") ?: "Study Lock · Active"
      val focusPhrase = prefs.getString(
        AppBlockerModule.KEY_FOCUS_LOCK_PHRASE,
        "Study timer is running. Finish the clock before touching anything else."
      ) ?: "Study timer is running. Finish the clock before touching anything else."
      launchShield(pkg, resolveAppLabel(pkg), focusReason, focusPhrase, true, prefs)
      return true
    }

    var isStrict = false
    var isBlocked = false
    var overrideReason: String? = null

    // 0b. 3-Strikes Penalty Lockdown (60-min hard lock after hitting surrender threshold)
    val penaltyUntil = prefs.getLong(AppBlockerModule.KEY_PENALTY_LOCK_UNTIL, 0L)
    if (penaltyUntil > now && isConfiguredDistraction) {
      val remMin = (((penaltyUntil - now) + 59_999L) / 60_000L).toInt().coerceAtLeast(1)
      isBlocked = true
      isStrict = true
      overrideReason = "Penalty Lock · ${remMin}m left"
    }

    // 1. Live Night Lockdown check (e.g. 12:00 AM – 9:00 AM) — evaluated natively in real time
    val inNightWindow = blockerEnabled && isInNightWindowNow(prefs, now)
    val inNightNow = inNightWindow && isConfiguredDistraction

    if (!isBlocked && inNightNow) {
      isBlocked = true
      val wakeLabel = prefs.getString(AppBlockerModule.KEY_NIGHT_WAKE_LABEL, "9:00 AM") ?: "9:00 AM"
      overrideReason = "Night Lockdown · Opens $wakeLabel"
      // Hard-locked apps (e.g. Discord) get ZERO 5-minute bypass during 12 AM - 9 AM,
      // without latching strict_latched_today so they open cleanly at 9:00 AM!
      if (jsonArrayContains(prefs.getString(AppBlockerModule.KEY_STRICT_CONFIG_PACKAGES, "[]"), pkg)) {
        isStrict = true
      }
    }

    // 1b. Native Zero-Open Overdue Lockdown (works even if Cadence was NEVER opened today!)
    val overdueEnabled = prefs.getBoolean(AppBlockerModule.KEY_OVERDUE_LOCK_ENABLED, true)
    if (!isBlocked && blockerEnabled && overdueEnabled && !inNightWindow) {
      val cal = Calendar.getInstance().apply { timeInMillis = now }
      val nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
      val scope = prefs.getString(AppBlockerModule.KEY_OVERDUE_LOCK_SCOPE, "blocked") ?: "blocked"
      val appliesToPkg = if (scope == "total_phone") {
        !isEssentialWhitelistedApp(pkg)
      } else {
        isConfiguredDistraction
      }

      if (appliesToPkg) {
        val morningDeadline = prefs.getInt(AppBlockerModule.KEY_MORNING_DEADLINE_MIN, 9 * 60 + 20)
        val eveningDeadline = prefs.getInt(AppBlockerModule.KEY_EVENING_DEADLINE_MIN, 21 * 60 + 50)
        val morningDone = prefs.getString(AppBlockerModule.KEY_MORNING_DONE_DATE, "") == today
        val launchpadDone = prefs.getString(AppBlockerModule.KEY_LAUNCHPAD_DONE_DATE, "") == today
        val eveningDone = prefs.getString(AppBlockerModule.KEY_EVENING_DONE_DATE, "") == today

        if (nowMin >= morningDeadline && (!morningDone || !launchpadDone)) {
          isBlocked = true
          isStrict = true
          overrideReason = if (!morningDone) {
            "Morning Overdue · Log Check-In Now"
          } else {
            "Morning Overdue · Finish Launchpad"
          }
        } else if (nowMin >= eveningDeadline && !eveningDone) {
          isBlocked = true
          isStrict = true
          overrideReason = "Evening Overdue · Log Wrap-Up Now"
        }
      }

      // 1c. Unfinished Must-Do Tasks / Active-Sprint Zero-Study Escalation Lock (e.g. after 6:00 PM)
      // NEVER locks once Evening Wrap-Up is already complete, and NEVER locks for 0m studied if no Sprint is set up!
      val taskLockEnabled = prefs.getBoolean(AppBlockerModule.KEY_TASK_LOCK_ENABLED, true)
      val eveningDoneForTasks = prefs.getString(AppBlockerModule.KEY_EVENING_DONE_DATE, "") == today
      if (!isBlocked && taskLockEnabled && !eveningDoneForTasks && isConfiguredDistraction) {
        val taskLockHour = prefs.getInt(AppBlockerModule.KEY_TASK_LOCK_HOUR, 18)
        val eveningDeadline = prefs.getInt(AppBlockerModule.KEY_EVENING_DEADLINE_MIN, 21 * 60 + 50)
        val pendingCount = if (prefs.getString(AppBlockerModule.KEY_PENDING_MUST_DATE, "") == today) {
          prefs.getInt(AppBlockerModule.KEY_PENDING_MUST_COUNT, 0)
        } else {
          0
        }
        val studyMins = if (prefs.getString(AppBlockerModule.KEY_TODAY_STUDY_DATE, "") == today) {
          prefs.getInt(AppBlockerModule.KEY_TODAY_STUDY_MINS, 0)
        } else {
          0
        }
        val hasActiveSprint = prefs.getBoolean(AppBlockerModule.KEY_HAS_ACTIVE_SPRINT, false)
        val missingSprintStudy = hasActiveSprint && studyMins == 0
        if (nowMin >= taskLockHour * 60 && nowMin < eveningDeadline && (pendingCount > 0 || missingSprintStudy)) {
          isBlocked = true
          isStrict = true
          overrideReason = if (pendingCount > 0) {
            "Tasks Unfinished · $pendingCount Must-Do Left"
          } else {
            "Tasks Unfinished · 0m Studied Today"
          }
        }
      }
    }

    // 2. Check already-latched strict daily-cap locks (only outside Night Lockdown)
    if (!isBlocked) {
      isStrict = isLatchedStrictToday(prefs, pkg, today) ||
        (rulesDate == today &&
          prefs.getInt(AppBlockerModule.KEY_STRICT_LATCH_VERSION, 0) == AppBlockerModule.CURRENT_STRICT_LATCH_VERSION &&
          jsonArrayContains(prefs.getString(AppBlockerModule.KEY_STRICT_PACKAGES, "[]"), pkg))
      if (isStrict) {
        isBlocked = true
      }
    }

    // 3. Check configured per-app daily limits directly via UsageStats (only outside Night Lockdown)
    if (!isBlocked && blockerEnabled) {
      val limitsRaw = prefs.getString(AppBlockerModule.KEY_APP_LIMITS, "{}") ?: "{}"
      try {
        val limits = JSONObject(limitsRaw)
        if (limits.has(pkg)) {
          val limitMin = limits.optInt(pkg, 0)
          if (limitMin > 0) {
            val countFromMin = getDaytimeCountStartMin(prefs, now)
            val usedMin = getTodayUsageMinutes(pkg, now, today, countFromMin)
            if (usedMin >= limitMin) {
              isBlocked = true
              val isStrictCfg = jsonArrayContains(
                prefs.getString(AppBlockerModule.KEY_STRICT_CONFIG_PACKAGES, "[]"),
                pkg
              )
              if (isStrictCfg) {
                isStrict = true
                latchStrictToday(prefs, pkg, today)
              }
            }
          }
        }
      } catch (_: Exception) {
        // Ignore malformed limits JSON
      }
    }

    // 4. Check standard Morning Gate / Daily Total Cap list (ONLY if synced for today)
    if (!isBlocked && blockerEnabled && rulesDate == today) {
      isBlocked = jsonArrayContains(prefs.getString(AppBlockerModule.KEY_BLOCKED_PACKAGES, "[]"), pkg)
    }

    if (!isBlocked) return false

    // 5. Emergency 5-min unlocks ONLY apply to non-strict locks — NEVER to Hard Lock or strict Night Lockdown!
    if (!isStrict) {
      val unlockRaw = prefs.getString(AppBlockerModule.KEY_UNLOCK_MAP, "{}") ?: "{}"
      try {
        val unlockMap = JSONObject(unlockRaw)
        val until = unlockMap.optLong(pkg, 0L)
        if (until > now) return false
      } catch (_: Exception) {
        // Ignore malformed unlock map
      }
    }

    val reason = when {
      overrideReason != null -> overrideReason
      isStrict -> "Hard Lock · Until 12:00 AM"
      else -> prefs.getString(AppBlockerModule.KEY_REASON, "Shield Active") ?: "Shield Active"
    }
    val phrase = if (isStrict) {
      prefs.getString(
        AppBlockerModule.KEY_STRICT_PHRASE,
        "You have a hard life and nobody is coming to save you from it. Put the phone down and go fix it."
      ) ?: ""
    } else {
      prefs.getString(
        AppBlockerModule.KEY_PHRASE,
        "Stay sharp. Finish the step right in front of you."
      ) ?: ""
    }
    launchShield(pkg, resolveAppLabel(pkg), reason, phrase, isStrict, prefs)
    return true
  }

  private fun launchShield(
    pkg: String,
    label: String,
    reason: String,
    phrase: String,
    isStrict: Boolean,
    prefs: SharedPreferences
  ) {
    // Dual-Lock interception:
    // 1. Draw solid full-screen WindowManager overlay shield directly over the blocked app (Android 14/15 BAL-proof)
    // 2. If 0ms Accessibility Guard is enabled, ALSO kick the blocked app straight out via GLOBAL_ACTION_HOME!
    val nightEndMin = prefs.getInt(AppBlockerModule.KEY_NIGHT_END_MIN, 9 * 60)
    val wakeLabel = prefs.getString(AppBlockerModule.KEY_NIGHT_WAKE_LABEL, "9:00 AM") ?: "9:00 AM"
    if (::blockOverlay.isInitialized) {
      val shown = blockOverlay.showOrUpdate(
        pkg = pkg,
        appLabel = label,
        reason = reason,
        phrase = phrase,
        isStrict = isStrict,
        nightEndMin = nightEndMin,
        wakeLabel = wakeLabel,
        onUserDismissed = {
          stickyShieldUntilMs = 0L
        }
      )
      if (shown) {
        if (AppBlockerAccessibilityService.isConnected) {
          stickyShieldUntilMs = System.currentTimeMillis() + 2_500L
          AppBlockerAccessibilityService.kickToHome()
        }
        return
      }
    }
    if (AppBlockerAccessibilityService.isConnected) {
      AppBlockerAccessibilityService.kickToHome()
    }

    // Fallback if Display Over Other Apps is not granted yet
    val now = System.currentTimeMillis()
    if (pkg == lastInterceptPkg && (now - lastInterceptAt) < 1500L) return
    lastInterceptPkg = pkg
    lastInterceptAt = now
    try {
      val shieldIntent = Intent(this, MainActivity::class.java).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        putExtra(AppBlockerModule.EXTRA_BLOCKED_PKG, pkg)
        putExtra(AppBlockerModule.EXTRA_BLOCKED_LABEL, label)
        putExtra(AppBlockerModule.EXTRA_BLOCKED_REASON, reason)
        putExtra(AppBlockerModule.EXTRA_BLOCKED_PHRASE, phrase)
        putExtra(AppBlockerModule.EXTRA_IS_STRICT, isStrict)
      }
      startActivity(shieldIntent)
    } catch (_: Exception) {
      // Requires Display Over Other Apps permission on Android 10+
    }
  }
}
