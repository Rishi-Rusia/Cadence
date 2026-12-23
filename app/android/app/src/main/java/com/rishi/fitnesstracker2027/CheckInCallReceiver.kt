package com.rishi.fitnesstracker2027

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

class CheckInCallReceiver : BroadcastReceiver() {

  companion object {
    const val CHANNEL_ID = "checkin-incoming-call-v2"
    const val ACTION_SHOW_CALL = "com.rishi.fitnesstracker2027.ACTION_SHOW_CHECKIN_CALL"
    const val ACTION_SNOOZE_CALL = "com.rishi.fitnesstracker2027.ACTION_SNOOZE_CHECKIN_CALL"
    const val EXTRA_MODE = "incomingCallMode"
    const val EXTRA_CALLER_NAME = "callerName"
    const val EXTRA_AUTO_ANSWER = "autoAnswer"

    fun notificationIdForMode(mode: String): Int =
      if (mode == "morning") 44001 else 44002

    fun requestCodeForMode(mode: String): Int =
      if (mode == "morning") 45001 else 45002

    fun ensureCallChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (nm.getNotificationChannel(CHANNEL_ID) != null) return

      val ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
      val audioAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

      val channel = NotificationChannel(
        CHANNEL_ID,
        "Missed Check-In Calls",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Full-screen ringing reminders when a morning or evening check-in is missed"
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 900, 600, 900, 600, 900)
        setSound(ringtoneUri, audioAttrs)
        lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
        setBypassDnd(true)
      }
      nm.createNotificationChannel(channel)
    }

    fun scheduleAlarm(context: Context, mode: String, triggerAtMillis: Long, callerName: String) {
      val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
      val intent = Intent(context, CheckInCallReceiver::class.java).apply {
        action = ACTION_SHOW_CALL
        putExtra(EXTRA_MODE, mode)
        putExtra(EXTRA_CALLER_NAME, callerName)
      }
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
      val pi = PendingIntent.getBroadcast(context, requestCodeForMode(mode), intent, flags)

      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          if (alarmManager.canScheduleExactAlarms()) {
            alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
          } else {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
          }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
        } else {
          alarmManager.setExact(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
        }
      } catch (_: SecurityException) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
        } else {
          alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
        }
      }
    }

    fun cancelAlarmAndNotification(context: Context, mode: String) {
      val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
      val intent = Intent(context, CheckInCallReceiver::class.java).apply {
        action = ACTION_SHOW_CALL
      }
      val flags = PendingIntent.FLAG_NO_CREATE or
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
      val pi = PendingIntent.getBroadcast(context, requestCodeForMode(mode), intent, flags)
      if (pi != null && alarmManager != null) {
        alarmManager.cancel(pi)
        pi.cancel()
      }
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      nm?.cancel(notificationIdForMode(mode))
    }

    private fun todayKey(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun isModeDoneToday(context: Context, mode: String): Boolean {
      val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
      val today = todayKey()
      return if (mode == "morning") {
        prefs.getString(AppBlockerModule.KEY_MORNING_DONE_DATE, "") == today
      } else {
        prefs.getString(AppBlockerModule.KEY_EVENING_DONE_DATE, "") == today
      }
    }

    fun getSnoozeCountToday(context: Context, mode: String): Int {
      val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
      val today = todayKey()
      if (prefs.getString(AppBlockerModule.KEY_CALL_SNOOZES_DATE, "") != today) return 0
      return if (mode == "morning") {
        prefs.getInt(AppBlockerModule.KEY_CALL_SNOOZES_MORNING, 0)
      } else {
        prefs.getInt(AppBlockerModule.KEY_CALL_SNOOZES_EVENING, 0)
      }
    }

    fun incrementSnoozeCountToday(context: Context, mode: String): Int {
      val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
      val today = todayKey()
      val next = getSnoozeCountToday(context, mode) + 1
      val ed = prefs.edit().putString(AppBlockerModule.KEY_CALL_SNOOZES_DATE, today)
      if (mode == "morning") {
        ed.putInt(AppBlockerModule.KEY_CALL_SNOOZES_MORNING, next)
      } else {
        ed.putInt(AppBlockerModule.KEY_CALL_SNOOZES_EVENING, next)
      }
      ed.apply()
      return next
    }

    /**
     * Re-arms overdue repeating calls after reboot or app update without requiring Cadence to open.
     */
    fun rearmOverdueCallsIfNeeded(context: Context) {
      val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
      if (!prefs.getBoolean(AppBlockerModule.KEY_MISSED_CALL_ENABLED, true)) return
      val callerName = prefs.getString(AppBlockerModule.KEY_CALLER_NAME, "Sam") ?: "Sam"
      val now = System.currentTimeMillis()
      val cal = Calendar.getInstance().apply { timeInMillis = now }
      val nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
      val endOfDay = Calendar.getInstance().apply {
        timeInMillis = now
        set(Calendar.HOUR_OF_DAY, 23)
        set(Calendar.MINUTE, 55)
        set(Calendar.SECOND, 0)
      }.timeInMillis

      if (prefs.getBoolean(AppBlockerModule.KEY_MORNING_REMINDER_ENABLED, true) && !isModeDoneToday(context, "morning")) {
        val deadline = prefs.getInt(AppBlockerModule.KEY_MORNING_DEADLINE_MIN, 9 * 60 + 20)
        val triggerAt = if (nowMin >= deadline) {
          now + 3L * 60_000L
        } else {
          Calendar.getInstance().apply {
            timeInMillis = now
            set(Calendar.HOUR_OF_DAY, deadline / 60)
            set(Calendar.MINUTE, deadline % 60)
            set(Calendar.SECOND, 0)
          }.timeInMillis
        }
        if (triggerAt in (now + 10_000L)..endOfDay) {
          scheduleAlarm(context, "morning", triggerAt, callerName)
        }
      }

      if (prefs.getBoolean(AppBlockerModule.KEY_EVENING_REMINDER_ENABLED, true) && !isModeDoneToday(context, "evening")) {
        val deadline = prefs.getInt(AppBlockerModule.KEY_EVENING_DEADLINE_MIN, 21 * 60 + 50)
        val triggerAt = if (nowMin >= deadline) {
          now + 3L * 60_000L
        } else {
          Calendar.getInstance().apply {
            timeInMillis = now
            set(Calendar.HOUR_OF_DAY, deadline / 60)
            set(Calendar.MINUTE, deadline % 60)
            set(Calendar.SECOND, 0)
          }.timeInMillis
        }
        if (triggerAt in (now + 10_000L)..endOfDay) {
          scheduleAlarm(context, "evening", triggerAt, callerName)
        }
      }
    }
  }

  override fun onReceive(context: Context, intent: Intent) {
    val mode = intent.getStringExtra(EXTRA_MODE) ?: "morning"
    val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
    val callerName = intent.getStringExtra(EXTRA_CALLER_NAME)?.takeIf { it.isNotBlank() }
      ?: prefs.getString(AppBlockerModule.KEY_CALLER_NAME, "Sam")
      ?: "Sam"
    val userName = prefs.getString(AppBlockerModule.KEY_USER_NAME, "Rishi") ?: "Rishi"

    if (intent.action == ACTION_SNOOZE_CALL) {
      CheckInCallModule.stopAlarm()
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      nm?.cancel(notificationIdForMode(mode))
      incrementSnoozeCountToday(context, mode)
      val tenMinsLater = System.currentTimeMillis() + 10L * 60L * 1000L
      scheduleAlarm(context, mode, tenMinsLater, callerName)
      return
    }

    // Native completion guard: if user already logged real data today, silently stop calling!
    if (isModeDoneToday(context, mode)) {
      cancelAlarmAndNotification(context, mode)
      return
    }

    // Relentless loop: immediately schedule the NEXT repeating call so ignoring/dismissing never stops it!
    val repeatMins = prefs.getInt(AppBlockerModule.KEY_REPEAT_CALL_INTERVAL_MIN, 20).coerceIn(10, 60)
    val now = System.currentTimeMillis()
    val nextCallAt = now + repeatMins * 60_000L
    val endOfDay = Calendar.getInstance().apply {
      timeInMillis = now
      set(Calendar.HOUR_OF_DAY, 23)
      set(Calendar.MINUTE, 55)
      set(Calendar.SECOND, 0)
    }.timeInMillis
    if (nextCallAt <= endOfDay) {
      scheduleAlarm(context, mode, nextCallAt, callerName)
    }

    ensureCallChannel(context)

    val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

    // Full-screen intent that opens MainActivity directly into the ringing IncomingCallModal
    val fullScreenIntent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra(EXTRA_MODE, mode)
      putExtra(EXTRA_CALLER_NAME, callerName)
      putExtra(EXTRA_AUTO_ANSWER, false)
    }
    val fullScreenPendingIntent = PendingIntent.getActivity(
      context,
      requestCodeForMode(mode) + 100,
      fullScreenIntent,
      piFlags
    )

    // Answer button opens directly and auto-answers into the check-in
    val answerIntent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra(EXTRA_MODE, mode)
      putExtra(EXTRA_CALLER_NAME, callerName)
      putExtra(EXTRA_AUTO_ANSWER, true)
    }
    val answerPendingIntent = PendingIntent.getActivity(
      context,
      requestCodeForMode(mode) + 200,
      answerIntent,
      piFlags
    )

    // Snooze 15m broadcast action
    val snoozeIntent = Intent(context, CheckInCallReceiver::class.java).apply {
      action = ACTION_SNOOZE_CALL
      putExtra(EXTRA_MODE, mode)
      putExtra(EXTRA_CALLER_NAME, callerName)
    }
    val snoozePendingIntent = PendingIntent.getBroadcast(
      context,
      requestCodeForMode(mode) + 300,
      snoozeIntent,
      piFlags
    )

    val title = if (mode == "morning") "OVERDUE · MORNING CHECK-IN" else "OVERDUE · EVENING WRAP-UP"
    val subtitle = if (mode == "morning") {
      "Nothing logged since morning. Pick up and execute now."
    } else {
      "Day unlogged. Pick up and lock in your numbers now."
    }

    val ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

    val maxSnoozes = prefs.getInt(AppBlockerModule.KEY_MAX_CALL_SNOOZES, 2).coerceIn(0, 5)
    val usedSnoozes = getSnoozeCountToday(context, mode)

    val builder = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(title)
      .setContentText(subtitle)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setSound(ringtoneUri)
      .setVibrate(longArrayOf(0, 900, 600, 900, 600, 900))
      .setOngoing(true)
      .setAutoCancel(true)
      .setTimeoutAfter(60_000L)
      .setContentIntent(fullScreenPendingIntent)
      .setFullScreenIntent(fullScreenPendingIntent, true)
      .addAction(android.R.drawable.ic_menu_call, "EXECUTE NOW", answerPendingIntent)

    if (usedSnoozes < maxSnoozes) {
      builder.addAction(
        android.R.drawable.ic_menu_recent_history,
        "Delay 10m (${maxSnoozes - usedSnoozes} left)",
        snoozePendingIntent
      )
    }

    val notification = builder.build()

    // Start the native looping alarm tone + spoken military voice alarm immediately (even on lockscreen)
    CheckInCallModule.startAlarm(context.applicationContext, mode, callerName, userName)

    // If the app is already open in foreground, trigger the ringing modal directly right now
    if (CheckInCallModule.isAppInForeground()) {
      CheckInCallModule.setPendingCall(mode, callerName, false)
    }

    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
    nm?.notify(notificationIdForMode(mode), notification)
  }
}
