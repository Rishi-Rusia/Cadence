package com.rishi.fitnesstracker2027

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.common.LifecycleState
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.Locale

data class PendingIncomingCall(
  val mode: String,
  val callerName: String,
  val autoAnswer: Boolean
)

class CheckInCallModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    @Volatile
    private var pendingCall: PendingIncomingCall? = null

    @Volatile
    private var activeContext: ReactApplicationContext? = null

    // Shared Native Voice Alarm + Looping Alarm Tone state
    private val mainHandler = Handler(Looper.getMainLooper())
    private var mediaPlayer: MediaPlayer? = null
    private var tts: TextToSpeech? = null
    private var isAlarmRunning = false
    private var activeAlarmSignature: String? = null
    private var speakRunnable: Runnable? = null
    private var autoStopRunnable: Runnable? = null

    fun isAlarmCurrentlyRunning(): Boolean = isAlarmRunning

    fun isAppInForeground(): Boolean {
      val ctx = activeContext ?: return false
      return ctx.hasActiveReactInstance() && ctx.lifecycleState == LifecycleState.RESUMED
    }

    fun setPendingCall(mode: String, callerName: String, autoAnswer: Boolean) {
      pendingCall = PendingIncomingCall(mode, callerName, autoAnswer)
      activeContext?.let { ctx ->
        if (ctx.hasActiveReactInstance()) {
          val map = Arguments.createMap().apply {
            putString("mode", mode)
            putString("callerName", callerName)
            putBoolean("autoAnswer", autoAnswer)
          }
          try {
            ctx
              .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
              .emit("onIncomingCheckInCall", map)
            pendingCall = null
          } catch (_: Exception) {
            // JS will pick it up via consumePendingIncomingCall
          }
        }
      }
    }

    private fun buildVoiceAlarmScript(mode: String, callerName: String, userName: String): String {
      val name = userName.ifBlank { "Rishi" }
      val caller = callerName.ifBlank { "Sam" }
      return if (mode == "morning") {
        "$name. Wake up. This is $caller. Your morning check-in is overdue. Feet on the floor, open Cadence, and log your morning numbers right now."
      } else {
        "$name. This is $caller. Your evening wrap-up is overdue. Do not close the day unlogged. Open Cadence and lock in your numbers now."
      }
    }

    fun startAlarm(context: Context, mode: String, callerName: String, userName: String = "Rishi") {
      val appCtx = context.applicationContext
      val sig = "$mode|$callerName|$userName"
      mainHandler.post {
        // Avoid restarting from scratch if the exact same call alarm is already ringing
        if (isAlarmRunning && activeAlarmSignature == sig) {
          return@post
        }
        stopAlarmInternal()
        isAlarmRunning = true
        activeAlarmSignature = sig

        // 1. Start looping alarm/ringtone routed on USAGE_ALARM so it plays loudly even if media is low
        try {
          val alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
          if (alarmUri != null) {
            val attrs = AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_ALARM)
              .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
              .build()
            val mp = MediaPlayer().apply {
              setAudioAttributes(attrs)
              setDataSource(appCtx, alarmUri)
              isLooping = true
              setVolume(0.75f, 0.75f)
              prepare()
              start()
            }
            mediaPlayer = mp
          }
        } catch (_: Exception) {
          // Fallback to TTS voice alarm alone if OEM blocks default alarm URI
        }

        // 2. Layer repeating spoken Voice Alarm on USAGE_ALARM, ducking tone cleanly while speaking
        val script = buildVoiceAlarmScript(mode, callerName, userName)
        try {
          var engine: TextToSpeech? = null
          engine = TextToSpeech(appCtx) { status ->
            mainHandler.post {
              val ttsInstance = engine
              if (!isAlarmRunning || ttsInstance == null) {
                try { ttsInstance?.shutdown() } catch (_: Exception) {}
                return@post
              }
              if (status == TextToSpeech.SUCCESS) {
                try {
                  val res = ttsInstance.setLanguage(Locale("en", "IN"))
                  if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    ttsInstance.setLanguage(Locale.US)
                  }
                  ttsInstance.setSpeechRate(1.02f)
                  ttsInstance.setPitch(0.96f)
                  ttsInstance.setAudioAttributes(
                    AudioAttributes.Builder()
                      .setUsage(AudioAttributes.USAGE_ALARM)
                      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                      .build()
                  )
                  ttsInstance.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {
                      mainHandler.post {
                        try { mediaPlayer?.setVolume(0.14f, 0.14f) } catch (_: Exception) {}
                      }
                    }

                    override fun onDone(utteranceId: String?) {
                      mainHandler.post {
                        if (!isAlarmRunning) return@post
                        try { mediaPlayer?.setVolume(0.75f, 0.75f) } catch (_: Exception) {}
                        scheduleNextSpeech(ttsInstance, script, 3200L)
                      }
                    }

                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                      mainHandler.post {
                        if (!isAlarmRunning) return@post
                        try { mediaPlayer?.setVolume(0.75f, 0.75f) } catch (_: Exception) {}
                        scheduleNextSpeech(ttsInstance, script, 4500L)
                      }
                    }
                  })
                  // Let the alarm ring for 1.8 seconds first, then speak the voice alarm
                  scheduleNextSpeech(ttsInstance, script, 1800L)
                } catch (_: Exception) {
                  // Ringtone continues playing
                }
              }
            }
          }
          tts = engine
        } catch (_: Exception) {
          // Ringtone continues playing
        }

        // 3. Safety auto-stop after 60 seconds so it never rings indefinitely if unattended
        val stopTask = Runnable { stopAlarmInternal() }
        autoStopRunnable = stopTask
        mainHandler.postDelayed(stopTask, 60_000L)
      }
    }

    private fun scheduleNextSpeech(engine: TextToSpeech, script: String, delayMs: Long) {
      speakRunnable?.let { mainHandler.removeCallbacks(it) }
      val task = Runnable {
        if (!isAlarmRunning) return@Runnable
        try {
          val params = Bundle().apply {
            putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_ALARM)
            putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
          }
          engine.speak(script, TextToSpeech.QUEUE_FLUSH, params, "checkin-voice-alarm-${System.currentTimeMillis()}")
        } catch (_: Exception) {
          // Ignore
        }
      }
      speakRunnable = task
      mainHandler.postDelayed(task, delayMs)
    }

    fun stopAlarm() {
      mainHandler.post { stopAlarmInternal() }
    }

    private fun stopAlarmInternal() {
      isAlarmRunning = false
      activeAlarmSignature = null
      speakRunnable?.let { mainHandler.removeCallbacks(it) }
      speakRunnable = null
      autoStopRunnable?.let { mainHandler.removeCallbacks(it) }
      autoStopRunnable = null

      try {
        mediaPlayer?.let { mp ->
          if (mp.isPlaying) mp.stop()
          mp.release()
        }
      } catch (_: Exception) {}
      mediaPlayer = null

      try {
        tts?.let { engine ->
          engine.stop()
          engine.shutdown()
        }
      } catch (_: Exception) {}
      tts = null
      // Always restore normal Android lock-screen behavior once the alarm stops
      MainActivity.setLockScreenBypassFromAnyThread(false)
    }
  }

  init {
    activeContext = reactContext
  }

  override fun getName(): String = "CheckInCallModule"

  @ReactMethod
  fun startCallAlarm(mode: String, callerName: String, userName: String, promise: Promise) {
    try {
      startAlarm(reactContext, mode, callerName.ifBlank { "Sam" }, userName.ifBlank { "Rishi" })
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun stopCallAlarm(promise: Promise) {
    try {
      stopAlarm()
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun scheduleIncomingCall(mode: String, triggerAtMillis: Double, callerName: String, promise: Promise) {
    try {
      CheckInCallReceiver.ensureCallChannel(reactContext)
      CheckInCallReceiver.scheduleAlarm(
        reactContext,
        mode,
        triggerAtMillis.toLong(),
        callerName.ifBlank { "Sam" }
      )
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun cancelIncomingCall(mode: String, promise: Promise) {
    try {
      stopAlarm()
      CheckInCallReceiver.cancelAlarmAndNotification(reactContext, mode)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun triggerIncomingCallSoon(mode: String, delaySeconds: Double, callerName: String, promise: Promise) {
    try {
      CheckInCallReceiver.ensureCallChannel(reactContext)
      val atMillis = System.currentTimeMillis() + (delaySeconds.coerceAtLeast(1.0) * 1000.0).toLong()
      CheckInCallReceiver.scheduleAlarm(reactContext, mode, atMillis, callerName.ifBlank { "Sam" })
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun dismissCallNotification(mode: String, promise: Promise) {
    try {
      stopAlarm()
      MainActivity.setLockScreenBypassFromAnyThread(false)
      val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      nm?.cancel(CheckInCallReceiver.notificationIdForMode(mode))
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun consumePendingIncomingCall(promise: Promise) {
    val call = pendingCall
    pendingCall = null
    if (call == null) {
      promise.resolve(null)
      return
    }
    val map = Arguments.createMap().apply {
      putString("mode", call.mode)
      putString("callerName", call.callerName)
      putBoolean("autoAnswer", call.autoAnswer)
    }
    promise.resolve(map)
  }

  @ReactMethod
  fun openFullScreenIntentSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).apply {
          data = Uri.parse("package:${reactContext.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      } else {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      }
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }
}
