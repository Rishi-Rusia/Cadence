package com.rishi.fitnesstracker2027

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import java.lang.ref.WeakReference

/**
 * Minimal-capability AccessibilityService for 0ms instant app detection and GLOBAL_ACTION_HOME kick-out.
 * Strictly declares canRetrieveWindowContent=false and canPerformGestures=false (cannot read screen
 * content, PINs, or tap UI). Recommended alongside Android Private Space / Samsung Secure Folder for Google Pay.
 */
class AppBlockerAccessibilityService : AccessibilityService() {

  companion object {
    @Volatile
    var isConnected: Boolean = false
      private set

    @Volatile
    private var instanceRef: WeakReference<AppBlockerAccessibilityService>? = null

    fun kickToHome(): Boolean {
      val svc = instanceRef?.get() ?: return false
      return try {
        svc.performGlobalAction(GLOBAL_ACTION_HOME)
      } catch (_: Exception) {
        false
      }
    }
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    isConnected = true
    instanceRef = WeakReference(this)
    AppBlockerMonitorService.syncServiceState(applicationContext)
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event == null || event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val pkg = event.packageName?.toString() ?: return
    if (pkg.isBlank() || pkg == "android" || pkg == "com.android.systemui") return
    val lower = pkg.lowercase()
    if (lower.contains("inputmethod") || lower.contains("keyboard")) return

    AppBlockerMonitorService.onInstantForegroundPackage(applicationContext, pkg)
  }

  override fun onInterrupt() {
    // No speech/feedback to interrupt
  }

  override fun onDestroy() {
    isConnected = false
    if (instanceRef?.get() === this) {
      instanceRef = null
    }
    super.onDestroy()
  }
}
