package com.rishi.fitnesstracker2027

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import kotlin.math.round

class ScreenTimeModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "ScreenTimeModule"

  private fun checkUsagePermission(): Boolean {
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

  @ReactMethod
  fun hasUsageAccessPermission(promise: Promise) {
    try {
      promise.resolve(checkUsagePermission())
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun openUsageAccessSettings(promise: Promise) {
    try {
      val specificIntent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
        data = Uri.parse("package:${reactContext.packageName}")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      if (specificIntent.resolveActivity(reactContext.packageManager) != null) {
        reactContext.startActivity(specificIntent)
      } else {
        val fallbackIntent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallbackIntent)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      try {
        val fallbackIntent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallbackIntent)
        promise.resolve(true)
      } catch (inner: Exception) {
        promise.resolve(false)
      }
    }
  }

  private fun isIgnoredSystemPackage(pkg: String): Boolean {
    if (pkg.isBlank()) return true
    if (pkg == "android" || pkg == "com.android.systemui") return true
    val lower = pkg.lowercase()
    return lower.contains("launcher") ||
      lower.contains("nexuslauncher") ||
      lower.contains("trebuchet") ||
      lower.contains("miui.home") ||
      lower.contains("sec.android.app.launcher") ||
      lower.contains("oneplus.launcher") ||
      lower.contains("permissioncontroller") ||
      lower.contains("keyguard")
  }

  private fun resolveAppName(pm: PackageManager, pkg: String): String {
    return try {
      val appInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getApplicationInfo(pkg, PackageManager.ApplicationInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getApplicationInfo(pkg, 0)
      }
      val label = pm.getApplicationLabel(appInfo)?.toString()?.trim()
      if (!label.isNullOrEmpty()) label else fallbackAppName(pkg)
    } catch (e: Exception) {
      fallbackAppName(pkg)
    }
  }

  private fun fallbackAppName(pkg: String): String {
    val segments = pkg.split(".").filter { it.isNotBlank() && it != "com" && it != "android" && it != "app" }
    val raw = segments.lastOrNull() ?: pkg
    return raw.replaceFirstChar { it.uppercase() }
  }

  private fun formatDuration(totalMinutes: Int): String {
    if (totalMinutes <= 0) return "<1m"
    val hrs = totalMinutes / 60
    val mins = totalMinutes % 60
    return when {
      hrs > 0 && mins > 0 -> "${hrs}h ${mins}m"
      hrs > 0 -> "${hrs}h"
      else -> "${mins}m"
    }
  }

  /**
   * Computes accurate foreground screen time + per-app time & open counts for [startMillis, endMillis]
   * using UsageEvents (matches Android Digital Wellbeing closely).
   */
  @ReactMethod
  fun getScreenTimeForRange(startMillis: Double, endMillis: Double, promise: Promise) {
    try {
      if (!checkUsagePermission()) {
        val map = Arguments.createMap().apply {
          putBoolean("permissionGranted", false)
          putDouble("totalMillis", 0.0)
          putDouble("totalHours", 0.0)
          putInt("totalMinutes", 0)
          putInt("totalOpens", 0)
          putString("formatted", "0m")
          putArray("apps", Arguments.createArray())
        }
        promise.resolve(map)
        return
      }

      val usm = reactContext.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
      if (usm == null) {
        promise.reject("UNAVAILABLE", "UsageStatsManager unavailable on this device.")
        return
      }

      val start = startMillis.toLong()
      val end = endMillis.toLong()
      val usageEvents = usm.queryEvents(start, end)
      val event = UsageEvents.Event()

      val perAppMillis = HashMap<String, Long>()
      val perAppOpens = HashMap<String, Int>()
      var currentForegroundPkg: String? = null
      var currentForegroundStart: Long = 0L
      var lastCountedPkg: String? = null
      var lastCountedTs: Long = 0L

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

      while (usageEvents.hasNextEvent()) {
        usageEvents.getNextEvent(event)
        val pkg = event.packageName ?: continue
        val ts = event.timeStamp
        val type = event.eventType

        when (type) {
          resumedType -> {
            val prevPkg = currentForegroundPkg
            if (prevPkg != null && prevPkg != pkg && currentForegroundStart > 0L) {
              val delta = (ts - currentForegroundStart).coerceAtLeast(0L)
              if (!isIgnoredSystemPackage(prevPkg) && delta < 6L * 60L * 60L * 1000L) {
                perAppMillis[prevPkg] = (perAppMillis[prevPkg] ?: 0L) + delta
              }
            }

            // Count an "open" when entering a different app or re-entering after >3s gap
            if (!isIgnoredSystemPackage(pkg)) {
              if (pkg != lastCountedPkg || (ts - lastCountedTs) > 3000L) {
                perAppOpens[pkg] = (perAppOpens[pkg] ?: 0) + 1
              }
              lastCountedPkg = pkg
              lastCountedTs = ts
            }

            currentForegroundPkg = pkg
            currentForegroundStart = ts
          }
          pausedType,
          UsageEvents.Event.ACTIVITY_STOPPED,
          UsageEvents.Event.SCREEN_NON_INTERACTIVE,
          keyguardShownType,
          shutdownType -> {
            if (type == UsageEvents.Event.SCREEN_NON_INTERACTIVE || type == keyguardShownType || type == shutdownType) {
              val prevPkg = currentForegroundPkg
              if (prevPkg != null && currentForegroundStart > 0L) {
                val delta = (ts - currentForegroundStart).coerceAtLeast(0L)
                if (!isIgnoredSystemPackage(prevPkg) && delta < 6L * 60L * 60L * 1000L) {
                  perAppMillis[prevPkg] = (perAppMillis[prevPkg] ?: 0L) + delta
                }
              }
              currentForegroundPkg = null
              currentForegroundStart = 0L
              lastCountedPkg = null
            } else if (currentForegroundPkg == pkg && currentForegroundStart > 0L) {
              val delta = (ts - currentForegroundStart).coerceAtLeast(0L)
              if (!isIgnoredSystemPackage(pkg) && delta < 6L * 60L * 60L * 1000L) {
                perAppMillis[pkg] = (perAppMillis[pkg] ?: 0L) + delta
              }
              currentForegroundPkg = null
              currentForegroundStart = 0L
            }
          }
        }
      }

      // Close active foreground session still open at `end`
      val openPkg = currentForegroundPkg
      if (openPkg != null && currentForegroundStart in start..end) {
        val delta = (end - currentForegroundStart).coerceAtLeast(0L)
        if (!isIgnoredSystemPackage(openPkg) && delta < 6L * 60L * 60L * 1000L) {
          perAppMillis[openPkg] = (perAppMillis[openPkg] ?: 0L) + delta
        }
      }

      var totalMs = 0L
      for ((_, ms) in perAppMillis) {
        totalMs += ms
      }
      var totalOpens = 0
      for ((_, count) in perAppOpens) {
        totalOpens += count
      }

      val pm = reactContext.packageManager
      val allPkgs = (perAppMillis.keys + perAppOpens.keys).toSet()
      val sortedPkgs = allPkgs
        .filter { (perAppMillis[it] ?: 0L) >= 15000L || (perAppOpens[it] ?: 0) >= 1 }
        .sortedByDescending { perAppMillis[it] ?: 0L }
        .take(25)

      val appsArray = Arguments.createArray()
      for (pkg in sortedPkgs) {
        val ms = perAppMillis[pkg] ?: 0L
        val opens = perAppOpens[pkg] ?: 0
        val mins = (ms / 60000L).toInt()
        val hrs = round((ms.toDouble() / 3600000.0) * 100.0) / 100.0
        val share = if (totalMs > 0L) ((ms * 100.0) / totalMs.toDouble()).toInt().coerceIn(0, 100) else 0

        val appMap = Arguments.createMap().apply {
          putString("packageName", pkg)
          putString("appName", resolveAppName(pm, pkg))
          putDouble("totalMillis", ms.toDouble())
          putInt("minutes", mins)
          putDouble("hours", hrs)
          putString("formatted", formatDuration(mins))
          putInt("opens", opens)
          putInt("sharePercent", share)
        }
        appsArray.pushMap(appMap)
      }

      val totalMinutes = (totalMs / 60000L).toInt()
      val totalHours = round((totalMs.toDouble() / 3600000.0) * 10.0) / 10.0

      val result = Arguments.createMap().apply {
        putBoolean("permissionGranted", true)
        putDouble("totalMillis", totalMs.toDouble())
        putDouble("totalHours", totalHours)
        putInt("totalMinutes", totalMinutes)
        putInt("totalOpens", totalOpens)
        putString("formatted", if (totalMinutes == 0) "0m" else formatDuration(totalMinutes))
        putArray("apps", appsArray)
      }
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("SCREEN_TIME_ERROR", e.message ?: "Failed to read screen time", e)
    }
  }
}
