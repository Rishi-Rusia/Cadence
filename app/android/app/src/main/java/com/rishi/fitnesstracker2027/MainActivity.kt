package com.rishi.fitnesstracker2027

import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import java.lang.ref.WeakReference

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {

  companion object {
    @Volatile
    private var currentInstance: WeakReference<MainActivity>? = null

    fun setLockScreenBypassFromAnyThread(enabled: Boolean) {
      val activity = currentInstance?.get() ?: return
      activity.runOnUiThread {
        activity.applyLockScreenBypass(enabled)
      }
    }
  }

  private fun applyLockScreenBypass(enabled: Boolean) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        setShowWhenLocked(enabled)
        setTurnScreenOn(enabled)
      } else {
        @Suppress("DEPRECATION")
        val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
          WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        if (enabled) {
          window.addFlags(flags)
        } else {
          window.clearFlags(flags)
        }
      }
    } catch (_: Exception) {
      // Ignore window flag errors during teardown
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    setTheme(R.style.AppTheme)
    super.onCreate(null)
    currentInstance = WeakReference(this)
    // Always start with normal lock-screen behavior; only an active ringing alarm enables bypass
    applyLockScreenBypass(false)
    handleIncomingCallIntent(intent)
    handleBlockedAppIntent(intent)
    handleEnforcerActionIntent(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    // Reset to normal lock-screen behavior on every non-alarm launch
    if (intent.getStringExtra(CheckInCallReceiver.EXTRA_MODE) == null) {
      applyLockScreenBypass(false)
    }
    handleIncomingCallIntent(intent)
    handleBlockedAppIntent(intent)
    handleEnforcerActionIntent(intent)
  }

  override fun onResume() {
    super.onResume()
    // Keep the UsageStats app-guard monitor running whenever blocker/study lock is enabled
    AppBlockerMonitorService.syncServiceState(this)
  }

  override fun onStop() {
    super.onStop()
    // When user locks the phone or leaves the app normally, ensure Android lock screen ALWAYS covers it
    if (!CheckInCallModule.isAlarmCurrentlyRunning()) {
      applyLockScreenBypass(false)
    }
  }

  override fun onDestroy() {
    if (currentInstance?.get() === this) {
      currentInstance = null
    }
    super.onDestroy()
  }

  private fun handleBlockedAppIntent(incoming: Intent?) {
    val pkg = incoming?.getStringExtra(AppBlockerModule.EXTRA_BLOCKED_PKG) ?: return
    val label = incoming.getStringExtra(AppBlockerModule.EXTRA_BLOCKED_LABEL) ?: pkg
    val reason = incoming.getStringExtra(AppBlockerModule.EXTRA_BLOCKED_REASON) ?: "Shield Active"
    val phrase = incoming.getStringExtra(AppBlockerModule.EXTRA_BLOCKED_PHRASE) ?: ""
    val isStrict = incoming.getBooleanExtra(AppBlockerModule.EXTRA_IS_STRICT, false)
    incoming.removeExtra(AppBlockerModule.EXTRA_BLOCKED_PKG)
    incoming.removeExtra(AppBlockerModule.EXTRA_IS_STRICT)
    AppBlockerModule.setPendingBlockedEvent(pkg, label, reason, phrase, isStrict)
  }

  private fun handleEnforcerActionIntent(incoming: Intent?) {
    val target = incoming?.getStringExtra(AppBlockerModule.EXTRA_ENFORCER_ACTION) ?: return
    incoming.removeExtra(AppBlockerModule.EXTRA_ENFORCER_ACTION)
    AppBlockerModule.setPendingEnforcerAction(target)
  }

  private fun handleIncomingCallIntent(incoming: Intent?) {
    val mode = incoming?.getStringExtra(CheckInCallReceiver.EXTRA_MODE) ?: return
    val callerName = incoming.getStringExtra(CheckInCallReceiver.EXTRA_CALLER_NAME) ?: "Sam"
    val autoAnswer = incoming.getBooleanExtra(CheckInCallReceiver.EXTRA_AUTO_ANSWER, false)

    // Consume extras immediately so a stale alarm intent never replays on resume/recreate
    incoming.removeExtra(CheckInCallReceiver.EXTRA_MODE)
    incoming.removeExtra(CheckInCallReceiver.EXTRA_CALLER_NAME)
    incoming.removeExtra(CheckInCallReceiver.EXTRA_AUTO_ANSWER)

    if (autoAnswer) {
      // User picked up the call -> clear lock-screen bypass & ask Android to unlock normally
      applyLockScreenBypass(false)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (km?.isKeyguardLocked == true) {
          km.requestDismissKeyguard(this, null)
        }
      }
      CheckInCallModule.stopAlarm()
    } else {
      // Actively ringing incoming check-in alarm -> allow displaying over the lock screen
      applyLockScreenBypass(true)
    }

    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
    nm?.cancel(CheckInCallReceiver.notificationIdForMode(mode))
    CheckInCallModule.setPendingCall(mode, callerName, autoAnswer)
  }

  override fun getMainComponentName(): String = "main"

  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
      this,
      BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
      object : DefaultReactActivityDelegate(
        this,
        mainComponentName,
        fabricEnabled
      ) {}
    )
  }

  override fun invokeDefaultOnBackPressed() {
    if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
      if (!moveTaskToBack(false)) {
        super.invokeDefaultOnBackPressed()
      }
      return
    }
    super.invokeDefaultOnBackPressed()
  }
}
