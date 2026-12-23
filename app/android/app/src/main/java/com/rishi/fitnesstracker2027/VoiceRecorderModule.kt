package com.rishi.fitnesstracker2027

import android.Manifest
import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.os.Build
import android.util.Base64
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File

class VoiceRecorderModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var recorder: MediaRecorder? = null
  private var outputFile: File? = null
  private var startedAtMs: Long = 0L
  private var pausedAtMs: Long = 0L
  private var accumulatedPausedMs: Long = 0L
  private var isPaused: Boolean = false

  override fun getName(): String = "VoiceRecorderModule"

  private fun releaseRecorderLocked() {
    try {
      recorder?.reset()
    } catch (_: Exception) {}
    try {
      recorder?.release()
    } catch (_: Exception) {}
    recorder = null
    isPaused = false
    pausedAtMs = 0L
    accumulatedPausedMs = 0L
  }

  private fun deleteTempFile(file: File?) {
    try {
      if (file != null && file.exists()) {
        file.delete()
      }
    } catch (_: Exception) {}
  }

  @ReactMethod
  fun hasPermission(promise: Promise) {
    val granted = ContextCompat.checkSelfPermission(
      reactContext,
      Manifest.permission.RECORD_AUDIO
    ) == PackageManager.PERMISSION_GRANTED
    promise.resolve(granted)
  }

  @ReactMethod
  fun startRecording(promise: Promise) {
    synchronized(this) {
      try {
        val granted = ContextCompat.checkSelfPermission(
          reactContext,
          Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
          promise.reject("E_PERMISSION", "Microphone permission not granted.")
          return
        }

        // Clean up any stale recording
        if (recorder != null) {
          try { recorder?.stop() } catch (_: Exception) {}
          releaseRecorderLocked()
        }
        deleteTempFile(outputFile)

        val file = File(reactContext.cacheDir, "voice_note_${System.currentTimeMillis()}.m4a")
        val mr = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          MediaRecorder(reactContext)
        } else {
          @Suppress("DEPRECATION")
          MediaRecorder()
        }

        mr.setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
        mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        mr.setAudioChannels(1)
        mr.setAudioSamplingRate(24000)
        mr.setAudioEncodingBitRate(48000)
        mr.setOutputFile(file.absolutePath)
        mr.prepare()
        mr.start()

        recorder = mr
        outputFile = file
        startedAtMs = System.currentTimeMillis()
        pausedAtMs = 0L
        accumulatedPausedMs = 0L
        isPaused = false

        val res = Arguments.createMap().apply {
          putBoolean("started", true)
        }
        promise.resolve(res)
      } catch (e: Exception) {
        releaseRecorderLocked()
        deleteTempFile(outputFile)
        outputFile = null
        promise.reject("E_START_FAILED", e.message ?: "Could not start recording.")
      }
    }
  }

  @ReactMethod
  fun pauseRecording(promise: Promise) {
    synchronized(this) {
      try {
        val mr = recorder
        if (mr != null && !isPaused) {
          mr.pause()
          isPaused = true
          pausedAtMs = System.currentTimeMillis()
        }
        promise.resolve(true)
      } catch (_: Exception) {
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun resumeRecording(promise: Promise) {
    synchronized(this) {
      try {
        val mr = recorder
        if (mr != null && isPaused) {
          mr.resume()
          if (pausedAtMs > 0L) {
            accumulatedPausedMs += (System.currentTimeMillis() - pausedAtMs).coerceAtLeast(0L)
          }
          isPaused = false
          pausedAtMs = 0L
        }
        promise.resolve(true)
      } catch (_: Exception) {
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun stopRecording(promise: Promise) {
    val fileToRead: File?
    val durationMs: Long
    synchronized(this) {
      val mr = recorder
      fileToRead = outputFile
      val now = System.currentTimeMillis()
      val extraPause = if (isPaused && pausedAtMs > 0L) (now - pausedAtMs).coerceAtLeast(0L) else 0L
      durationMs = if (startedAtMs > 0L) {
        (now - startedAtMs - accumulatedPausedMs - extraPause).coerceAtLeast(0L)
      } else {
        0L
      }
      if (mr == null || fileToRead == null) {
        releaseRecorderLocked()
        outputFile = null
        promise.reject("E_NOT_RECORDING", "No active recording.")
        return
      }
      try {
        mr.stop()
      } catch (e: Exception) {
        releaseRecorderLocked()
        deleteTempFile(fileToRead)
        outputFile = null
        promise.reject("E_STOP_FAILED", "Recording too short or interrupted.")
        return
      }
      releaseRecorderLocked()
      outputFile = null
    }

    val targetFile = fileToRead ?: run {
      promise.reject("E_NOT_RECORDING", "No active recording.")
      return
    }

    // Encode base64 off the UI thread so long recordings never hitch
    Thread {
      try {
        val bytes = targetFile.readBytes()
        deleteTempFile(targetFile)
        if (bytes.size < 256) {
          promise.reject("E_EMPTY", "Recording was empty.")
          return@Thread
        }
        val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        val res = Arguments.createMap().apply {
          putString("base64", b64)
          putString("mimeType", "audio/mp4")
          putDouble("durationMs", durationMs.toDouble())
          putInt("sizeBytes", bytes.size)
        }
        promise.resolve(res)
      } catch (e: Exception) {
        deleteTempFile(targetFile)
        promise.reject("E_READ_FAILED", e.message ?: "Failed to read recorded audio.")
      }
    }.start()
  }

  @ReactMethod
  fun getAmplitude(promise: Promise) {
    synchronized(this) {
      try {
        val mr = recorder
        if (mr == null || isPaused) {
          promise.resolve(0.0)
          return
        }
        val amp = mr.maxAmplitude.coerceIn(0, 32767)
        // Mild perceptual curve so normal speech produces lively visible bars
        val normalized = Math.pow(amp / 22000.0, 0.65).coerceIn(0.0, 1.0)
        promise.resolve(normalized)
      } catch (_: Exception) {
        promise.resolve(0.0)
      }
    }
  }

  @ReactMethod
  fun cancelRecording(promise: Promise) {
    synchronized(this) {
      val mr = recorder
      if (mr != null) {
        try { mr.stop() } catch (_: Exception) {}
      }
      releaseRecorderLocked()
      deleteTempFile(outputFile)
      outputFile = null
      promise.resolve(true)
    }
  }

  override fun invalidate() {
    synchronized(this) {
      if (recorder != null) {
        try { recorder?.stop() } catch (_: Exception) {}
      }
      releaseRecorderLocked()
      deleteTempFile(outputFile)
      outputFile = null
    }
    super.invalidate()
  }
}
