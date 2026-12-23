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
import org.json.JSONArray
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Un-swipeable military accountability notifications.
 * - Preserves full Phrase Bank text via BigTextStyle
 * - Ongoing + deleteIntent boomerang: swiping it off immediately re-posts it
 * - Only cleared by pressing "EXECUTE NOW" or the shame-admission button (which logs a Strike
 *   and triggers a 60-minute Strict Penalty Lockdown at the configured strike threshold).
 */
class EnforcerNotificationReceiver : BroadcastReceiver() {

  companion object {
    const val CHANNEL_ID = "cadence_enforcer_pings_v1"
    const val ACTION_FIRE_PING = "com.rishi.fitnesstracker2027.ACTION_ENFORCER_FIRE"
    const val ACTION_BOOMERANG = "com.rishi.fitnesstracker2027.ACTION_ENFORCER_BOOMERANG"
    const val ACTION_EXECUTE = "com.rishi.fitnesstracker2027.ACTION_ENFORCER_EXECUTE"
    const val ACTION_SHAME_DISMISS = "com.rishi.fitnesstracker2027.ACTION_ENFORCER_SHAME"

    private const val EXTRA_SLOT_ID = "slotId"
    private const val EXTRA_TITLE = "title"
    private const val EXTRA_BODY = "body"
    private const val EXTRA_TARGET = "target"
    private const val EXTRA_SHAME_LABEL = "shameLabel"
    private const val EXTRA_REQUIRE_NOT_DONE = "requireNotDone"
    private const val PREF_SCHEDULED_SLOTS = "enforcer_scheduled_slots_v1"

    private fun todayKey(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (nm.getNotificationChannel(CHANNEL_ID) != null) return
      val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
      val attrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      val ch = NotificationChannel(
        CHANNEL_ID,
        "Accountability Pings",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "High-priority accountability pings requiring an explicit action or strike"
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 350, 180, 350)
        setSound(soundUri, attrs)
        lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
      }
      nm.createNotificationChannel(ch)
    }

    fun schedulePing(
      context: Context,
      slotId: Int,
      triggerAtMillis: Long,
      title: String,
      body: String,
      target: String,
      shameLabel: String,
      requireNotDone: String
    ) {
      val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
      ensureChannel(context)
      val intent = Intent(context, EnforcerNotificationReceiver::class.java).apply {
        action = ACTION_FIRE_PING
        putExtra(EXTRA_SLOT_ID, slotId)
        putExtra(EXTRA_TITLE, title)
        putExtra(EXTRA_BODY, body)
        putExtra(EXTRA_TARGET, target)
        putExtra(EXTRA_SHAME_LABEL, shameLabel)
        putExtra(EXTRA_REQUIRE_NOT_DONE, requireNotDone)
      }
      val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
      val pi = PendingIntent.getBroadcast(context, slotId, intent, piFlags)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          if (am.canScheduleExactAlarms()) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
          } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
          }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
        } else {
          am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
        }
      } catch (_: SecurityException) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
        } else {
          am.set(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
        }
      }

      // Record slotId so cancelAllScheduled can cleanly remove it
      val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
      val arr = try {
        JSONArray(prefs.getString(PREF_SCHEDULED_SLOTS, "[]") ?: "[]")
      } catch (_: Exception) {
        JSONArray()
      }
      var exists = false
      for (i in 0 until arr.length()) {
        if (arr.optInt(i) == slotId) {
          exists = true
          break
        }
      }
      if (!exists) {
        arr.put(slotId)
        prefs.edit().putString(PREF_SCHEDULED_SLOTS, arr.toString()).apply()
      }
    }

    fun cancelAllScheduled(context: Context) {
      val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
      val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
      val arr = try {
        JSONArray(prefs.getString(PREF_SCHEDULED_SLOTS, "[]") ?: "[]")
      } catch (_: Exception) {
        JSONArray()
      }
      val piFlags = PendingIntent.FLAG_NO_CREATE or
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
      for (i in 0 until arr.length()) {
        val slotId = arr.optInt(i, -1)
        if (slotId <= 0) continue
        val intent = Intent(context, EnforcerNotificationReceiver::class.java).apply {
          action = ACTION_FIRE_PING
        }
        val pi = PendingIntent.getBroadcast(context, slotId, intent, piFlags)
        if (pi != null && am != null) {
          am.cancel(pi)
          pi.cancel()
        }
      }
      prefs.edit().putString(PREF_SCHEDULED_SLOTS, "[]").apply()
    }

    fun postEnforcerNotification(
      context: Context,
      slotId: Int,
      title: String,
      body: String,
      target: String,
      shameLabel: String
    ) {
      ensureChannel(context)
      val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0

      val executeIntent = Intent(context, EnforcerNotificationReceiver::class.java).apply {
        action = ACTION_EXECUTE
        putExtra(EXTRA_SLOT_ID, slotId)
        putExtra(EXTRA_TARGET, target)
      }
      val executePI = PendingIntent.getBroadcast(context, slotId + 10_000, executeIntent, piFlags)

      val shameIntent = Intent(context, EnforcerNotificationReceiver::class.java).apply {
        action = ACTION_SHAME_DISMISS
        putExtra(EXTRA_SLOT_ID, slotId)
      }
      val shamePI = PendingIntent.getBroadcast(context, slotId + 20_000, shameIntent, piFlags)

      val boomerangIntent = Intent(context, EnforcerNotificationReceiver::class.java).apply {
        action = ACTION_BOOMERANG
        putExtra(EXTRA_SLOT_ID, slotId)
        putExtra(EXTRA_TITLE, title)
        putExtra(EXTRA_BODY, body)
        putExtra(EXTRA_TARGET, target)
        putExtra(EXTRA_SHAME_LABEL, shameLabel)
      }
      val boomerangPI = PendingIntent.getBroadcast(context, slotId + 30_000, boomerangIntent, piFlags)

      val notif = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setCategory(NotificationCompat.CATEGORY_ALARM)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setOngoing(true)
        .setAutoCancel(false)
        .setContentIntent(executePI)
        .setDeleteIntent(boomerangPI)
        .addAction(android.R.drawable.ic_media_play, "EXECUTE NOW", executePI)
        .addAction(android.R.drawable.ic_menu_close_clear_cancel, shameLabel, shamePI)
        .build()

      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      nm?.notify(slotId, notif)
    }
  }

  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action ?: return
    val slotId = intent.getIntExtra(EXTRA_SLOT_ID, 51000)
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager

    when (action) {
      ACTION_FIRE_PING -> {
        val requireNotDone = intent.getStringExtra(EXTRA_REQUIRE_NOT_DONE) ?: ""
        val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
        val today = todayKey()
        if (requireNotDone == "morning" &&
          prefs.getString(AppBlockerModule.KEY_MORNING_DONE_DATE, "") == today &&
          prefs.getString(AppBlockerModule.KEY_LAUNCHPAD_DONE_DATE, "") == today
        ) {
          return
        }
        if (requireNotDone == "evening" &&
          prefs.getString(AppBlockerModule.KEY_EVENING_DONE_DATE, "") == today
        ) {
          return
        }
        val title = intent.getStringExtra(EXTRA_TITLE) ?: "CADENCE · EXECUTE"
        val body = intent.getStringExtra(EXTRA_BODY) ?: "Execute your next step now."
        val target = intent.getStringExtra(EXTRA_TARGET) ?: "home"
        val shameLabel = intent.getStringExtra(EXTRA_SHAME_LABEL) ?: "I CHOOSE EXCUSES"
        postEnforcerNotification(context, slotId, title, body, target, shameLabel)
      }

      ACTION_BOOMERANG -> {
        // User tried to swipe off the notification without choosing an explicit button -> re-post immediately!
        val title = intent.getStringExtra(EXTRA_TITLE) ?: "CADENCE · EXECUTE"
        val body = intent.getStringExtra(EXTRA_BODY) ?: "Execute your next step now."
        val target = intent.getStringExtra(EXTRA_TARGET) ?: "home"
        val shameLabel = intent.getStringExtra(EXTRA_SHAME_LABEL) ?: "I CHOOSE EXCUSES"
        postEnforcerNotification(context, slotId, title, body, target, shameLabel)
      }

      ACTION_EXECUTE -> {
        nm?.cancel(slotId)
        val target = intent.getStringExtra(EXTRA_TARGET) ?: "home"
        try {
          val launch = Intent(context, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            putExtra(AppBlockerModule.EXTRA_ENFORCER_ACTION, target)
          }
          context.startActivity(launch)
        } catch (_: Exception) {
          // Ignore
        }
      }

      ACTION_SHAME_DISMISS -> {
        nm?.cancel(slotId)
        val prefs = context.getSharedPreferences(AppBlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
        val today = todayKey()
        val prevDate = prefs.getString(AppBlockerModule.KEY_STRIKES_DATE, "") ?: ""
        val prevCount = if (prevDate == today) prefs.getInt(AppBlockerModule.KEY_STRIKES_COUNT, 0) else 0
        val nextCount = prevCount + 1
        val threshold = prefs.getInt(AppBlockerModule.KEY_STRIKE_PENALTY_THRESHOLD, 3).coerceIn(1, 10)
        val ed = prefs.edit()
          .putString(AppBlockerModule.KEY_STRIKES_DATE, today)
          .putInt(AppBlockerModule.KEY_STRIKES_COUNT, nextCount)

        if (nextCount >= threshold && nextCount % threshold == 0) {
          val penaltyUntil = System.currentTimeMillis() + 60L * 60_000L
          ed.putLong(AppBlockerModule.KEY_PENALTY_LOCK_UNTIL, penaltyUntil)
          ed.apply()
          AppBlockerMonitorService.syncServiceState(context)

          ensureChannel(context)
          val penaltyNotif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("PENALTY LOCK ACTIVE · 60 MIN")
            .setContentText("Strike $nextCount/$threshold hit. Distracting apps hard-locked for 60 minutes.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .build()
          nm?.notify(59990, penaltyNotif)
        } else {
          ed.apply()
        }
      }
    }
  }
}
