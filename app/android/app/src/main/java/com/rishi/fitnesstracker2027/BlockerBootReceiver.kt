package com.rishi.fitnesstracker2027

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Restarts the lightweight UsageStats app-guard monitor after phone reboot or app update.
 */
class BlockerBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val action = intent?.action ?: return
    if (
      action == Intent.ACTION_BOOT_COMPLETED ||
      action == Intent.ACTION_MY_PACKAGE_REPLACED ||
      action == "android.intent.action.QUICKBOOT_POWERON"
    ) {
      AppBlockerMonitorService.syncServiceState(context)
      CheckInCallReceiver.rearmOverdueCallsIfNeeded(context)
    }
  }
}
