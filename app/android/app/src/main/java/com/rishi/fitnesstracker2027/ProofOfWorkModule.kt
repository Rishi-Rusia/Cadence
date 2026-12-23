package com.rishi.fitnesstracker2027

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationManager
import android.net.wifi.WifiManager
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Native Proof-of-Work Android Module (100% built-in Android SDK, zero AccessibilityService):
 * 1. Live-only Camera capture (FileProvider -> downscaled Base64 JPEG -> immediate temp delete)
 * 2. Real-time Step Challenge sensor (TYPE_STEP_DETECTOR + accelerometer peak-detection fallback)
 * 3. Office GPS / Wi-Fi auto-verification
 */
class ProofOfWorkModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext), SensorEventListener {

  companion object {
    private const val REQ_LIVE_PHOTO = 61001
    private const val REQ_PERM_CAMERA = 61002
    private const val REQ_PERM_LOCATION = 61003
  }

  private var pendingPhotoPromise: Promise? = null
  private var pendingPhotoFile: File? = null

  // Step challenge state
  private var sensorManager: SensorManager? = null
  private var stepChallengeActive = false
  private var stepTarget = 40
  private var stepCount = 0
  private var usingAccelFallback = false
  private var lastAccelStepTs = 0L

  private val activityEventListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != REQ_LIVE_PHOTO) return
      val promise = pendingPhotoPromise ?: return
      val file = pendingPhotoFile
      pendingPhotoPromise = null
      pendingPhotoFile = null

      if (resultCode != Activity.RESULT_OK || file == null || !file.exists()) {
        try { file?.delete() } catch (_: Exception) {}
        val map = Arguments.createMap().apply {
          putBoolean("ok", false)
          putBoolean("cancelled", true)
        }
        promise.resolve(map)
        return
      }

      Thread {
        try {
          val base64 = compressAndDeleteFile(file)
          if (base64.isNullOrBlank()) {
            val map = Arguments.createMap().apply {
              putBoolean("ok", false)
              putString("error", "Could not read captured photo.")
            }
            promise.resolve(map)
          } else {
            val map = Arguments.createMap().apply {
              putBoolean("ok", true)
              putString("base64", base64)
            }
            promise.resolve(map)
          }
        } catch (e: Exception) {
          try { file.delete() } catch (_: Exception) {}
          val map = Arguments.createMap().apply {
            putBoolean("ok", false)
            putString("error", e.message ?: "Photo processing error")
          }
          promise.resolve(map)
        }
      }.start()
    }
  }

  init {
    reactContext.addActivityEventListener(activityEventListener)
  }

  override fun getName(): String = "ProofOfWorkModule"

  override fun invalidate() {
    stopStepChallengeInternal()
    super.invalidate()
  }

  private fun compressAndDeleteFile(file: File): String? {
    return try {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(file.absolutePath, bounds)
      val maxDim = maxOf(bounds.outWidth, bounds.outHeight).coerceAtLeast(1)
      var sample = 1
      while (maxDim / (sample * 2) >= 960) {
        sample *= 2
      }
      val opts = BitmapFactory.Options().apply { inSampleSize = sample }
      val bmp = BitmapFactory.decodeFile(file.absolutePath, opts) ?: return null
      val scaled = scaleBitmapMax(bmp, 960)
      if (scaled !== bmp) bmp.recycle()
      val out = ByteArrayOutputStream()
      scaled.compress(Bitmap.CompressFormat.JPEG, 76, out)
      scaled.recycle()
      Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    } finally {
      try { file.delete() } catch (_: Exception) {}
    }
  }

  private fun scaleBitmapMax(src: Bitmap, maxSide: Int): Bitmap {
    val w = src.width
    val h = src.height
    if (w <= maxSide && h <= maxSide) return src
    val ratio = maxSide.toFloat() / maxOf(w, h).toFloat()
    val nw = (w * ratio).toInt().coerceAtLeast(1)
    val nh = (h * ratio).toInt().coerceAtLeast(1)
    return Bitmap.createScaledBitmap(src, nw, nh, true)
  }

  @ReactMethod
  fun captureLivePhoto(promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      val map = Arguments.createMap().apply {
        putBoolean("ok", false)
        putString("error", "No active screen for camera.")
      }
      promise.resolve(map)
      return
    }

    val hasCamera = ContextCompat.checkSelfPermission(reactContext, Manifest.permission.CAMERA) ==
      PackageManager.PERMISSION_GRANTED
    if (!hasCamera) {
      if (activity is PermissionAwareActivity) {
        activity.requestPermissions(
          arrayOf(Manifest.permission.CAMERA),
          REQ_PERM_CAMERA,
          PermissionListener { reqCode, _, grantResults ->
            if (reqCode != REQ_PERM_CAMERA) return@PermissionListener false
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
              launchCameraInternal(activity, promise)
            } else {
              val map = Arguments.createMap().apply {
                putBoolean("ok", false)
                putString("error", "Camera permission denied. Allow Camera to submit photo proof.")
              }
              promise.resolve(map)
            }
            true
          }
        )
        return
      } else {
        val map = Arguments.createMap().apply {
          putBoolean("ok", false)
          putString("error", "Camera permission required.")
        }
        promise.resolve(map)
        return
      }
    }

    launchCameraInternal(activity, promise)
  }

  private fun launchCameraInternal(activity: Activity, promise: Promise) {
    try {
      val dir = File(reactContext.cacheDir, "proof_photos").apply { mkdirs() }
      val photoFile = File(dir, "proof_${System.currentTimeMillis()}.jpg")
      val uri = FileProvider.getUriForFile(
        reactContext,
        "${reactContext.packageName}.proofprovider",
        photoFile
      )
      val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
        putExtra(MediaStore.EXTRA_OUTPUT, uri)
        addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      pendingPhotoPromise = promise
      pendingPhotoFile = photoFile
      activity.startActivityForResult(intent, REQ_LIVE_PHOTO)
    } catch (e: Exception) {
      pendingPhotoPromise = null
      pendingPhotoFile = null
      val map = Arguments.createMap().apply {
        putBoolean("ok", false)
        putString("error", e.message ?: "Could not launch camera.")
      }
      promise.resolve(map)
    }
  }

  // ==================== Step Sensor Challenge ====================

  @ReactMethod
  fun startStepChallenge(targetSteps: Int, promise: Promise) {
    try {
      stopStepChallengeInternal()
      val sm = reactContext.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
      if (sm == null) {
        promise.resolve(false)
        return
      }
      sensorManager = sm
      stepTarget = targetSteps.coerceIn(5, 200)
      stepCount = 0
      stepChallengeActive = true
      lastAccelStepTs = 0L

      val hasActivityPerm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ContextCompat.checkSelfPermission(reactContext, Manifest.permission.ACTIVITY_RECOGNITION) ==
          PackageManager.PERMISSION_GRANTED
      } else {
        true
      }

      val stepSensor = if (hasActivityPerm) sm.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR) else null
      if (stepSensor != null) {
        usingAccelFallback = false
        sm.registerListener(this, stepSensor, SensorManager.SENSOR_DELAY_FASTEST)
      } else {
        val accel = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
        if (accel == null) {
          stepChallengeActive = false
          promise.resolve(false)
          return
        }
        usingAccelFallback = true
        sm.registerListener(this, accel, SensorManager.SENSOR_DELAY_GAME)
      }
      emitStepProgress()
      promise.resolve(true)
    } catch (_: Exception) {
      stepChallengeActive = false
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun stopStepChallenge(promise: Promise) {
    stopStepChallengeInternal()
    promise.resolve(true)
  }

  private fun stopStepChallengeInternal() {
    stepChallengeActive = false
    try {
      sensorManager?.unregisterListener(this)
    } catch (_: Exception) {}
  }

  override fun onSensorChanged(event: SensorEvent?) {
    if (!stepChallengeActive || event == null) return
    val now = System.currentTimeMillis()
    if (!usingAccelFallback && event.sensor.type == Sensor.TYPE_STEP_DETECTOR) {
      stepCount += 1
      emitStepProgress()
      if (stepCount >= stepTarget) {
        stopStepChallengeInternal()
      }
    } else if (usingAccelFallback && event.sensor.type == Sensor.TYPE_ACCELEROMETER) {
      val x = event.values[0]
      val y = event.values[1]
      val z = event.values[2]
      val mag = sqrt((x * x + y * y + z * z).toDouble())
      // Walking stride acceleration peak (~11.8+ m/s^2) with 380ms debounce prevents shaking-in-bed spam
      if (mag > 12.1 && (now - lastAccelStepTs) >= 380L) {
        lastAccelStepTs = now
        stepCount += 1
        emitStepProgress()
        if (stepCount >= stepTarget) {
          stopStepChallengeInternal()
        }
      }
    }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
    // Not needed
  }

  private fun emitStepProgress() {
    if (!reactContext.hasActiveReactInstance()) return
    try {
      val map = Arguments.createMap().apply {
        putInt("steps", stepCount)
        putInt("target", stepTarget)
        putBoolean("done", stepCount >= stepTarget)
      }
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("onStepChallengeProgress", map)
    } catch (_: Exception) {
      // Ignore
    }
  }

  // ==================== Office GPS & Wi-Fi Proof ====================

  private fun hasLocationPermission(): Boolean {
    return ContextCompat.checkSelfPermission(reactContext, Manifest.permission.ACCESS_FINE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED ||
      ContextCompat.checkSelfPermission(reactContext, Manifest.permission.ACCESS_COARSE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED
  }

  private fun readCurrentWifiSsid(): String {
    return try {
      val wm = reactContext.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        ?: return ""
      @Suppress("DEPRECATION")
      val raw = wm.connectionInfo?.ssid ?: ""
      val cleaned = raw.trim().removePrefix("\"").removeSuffix("\"")
      if (cleaned.equals("<unknown ssid>", ignoreCase = true)) "" else cleaned
    } catch (_: Exception) {
      ""
    }
  }

  private fun readBestLastKnownLocation(): Location? {
    return try {
      val lm = reactContext.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
      val providers = lm.getProviders(true)
      var best: Location? = null
      for (p in providers) {
        try {
          val loc = lm.getLastKnownLocation(p) ?: continue
          if (best == null || loc.time > best.time || (loc.accuracy < best.accuracy && (best.time - loc.time) < 120_000L)) {
            best = loc
          }
        } catch (_: SecurityException) {
          // Ignore provider without permission
        }
      }
      best
    } catch (_: Exception) {
      null
    }
  }

  private fun haversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
    val r = 6371000.0
    val dLat = Math.toRadians(lat2 - lat1)
    val dLon = Math.toRadians(lon2 - lon1)
    val a = sin(dLat / 2) * sin(dLat / 2) +
      cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
      sin(dLon / 2) * sin(dLon / 2)
    val c = 2 * atan2(sqrt(a), sqrt(1 - a))
    return r * c
  }

  @ReactMethod
  fun getCurrentLocationAndWifi(promise: Promise) {
    if (!hasLocationPermission()) {
      val activity = reactContext.currentActivity
      if (activity is PermissionAwareActivity) {
        activity.requestPermissions(
          arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION),
          REQ_PERM_LOCATION,
          PermissionListener { reqCode, _, grantResults ->
            if (reqCode != REQ_PERM_LOCATION) return@PermissionListener false
            if (grantResults.any { it == PackageManager.PERMISSION_GRANTED }) {
              resolveLocationMap(promise)
            } else {
              val map = Arguments.createMap().apply {
                putBoolean("ok", false)
                putString("error", "Location permission denied. Allow Location to save/verify Office.")
              }
              promise.resolve(map)
            }
            true
          }
        )
        return
      }
      val map = Arguments.createMap().apply {
        putBoolean("ok", false)
        putString("error", "Location permission required.")
      }
      promise.resolve(map)
      return
    }
    resolveLocationMap(promise)
  }

  private fun resolveLocationMap(promise: Promise) {
    val loc = readBestLastKnownLocation()
    val ssid = readCurrentWifiSsid()
    val map = Arguments.createMap().apply {
      putBoolean("ok", loc != null || ssid.isNotBlank())
      if (loc != null) {
        putDouble("lat", loc.latitude)
        putDouble("lng", loc.longitude)
        putDouble("accuracy", loc.accuracy.toDouble())
      }
      putString("wifiSsid", ssid)
      if (loc == null && ssid.isBlank()) {
        putString("error", "Turn on GPS or connect to Office Wi-Fi, then try again.")
      }
    }
    promise.resolve(map)
  }

  @ReactMethod
  fun verifyAtOffice(
    officeLat: Double,
    officeLng: Double,
    radiusMeters: Double,
    officeWifiSsid: String,
    promise: Promise
  ) {
    if (!hasLocationPermission()) {
      val map = Arguments.createMap().apply {
        putBoolean("verified", false)
        putString("reason", "Location permission not granted. Allow Location in Settings.")
      }
      promise.resolve(map)
      return
    }
    val curSsid = readCurrentWifiSsid()
    val matchedWifi = officeWifiSsid.isNotBlank() &&
      curSsid.isNotBlank() &&
      curSsid.equals(officeWifiSsid.trim(), ignoreCase = true)

    if (matchedWifi) {
      val map = Arguments.createMap().apply {
        putBoolean("verified", true)
        putBoolean("matchedWifi", true)
        putString("currentWifiSsid", curSsid)
        putString("reason", "Verified on Office Wi-Fi ($curSsid).")
      }
      promise.resolve(map)
      return
    }

    val loc = readBestLastKnownLocation()
    if (loc != null && (officeLat != 0.0 || officeLng != 0.0)) {
      val dist = haversineMeters(loc.latitude, loc.longitude, officeLat, officeLng)
      val allowed = radiusMeters.coerceIn(80.0, 1000.0)
      val inside = dist <= allowed
      val map = Arguments.createMap().apply {
        putBoolean("verified", inside)
        putBoolean("matchedWifi", false)
        putDouble("distanceMeters", dist)
        putString("currentWifiSsid", curSsid)
        putString(
          "reason",
          if (inside) {
            "Verified at Office (${dist.toInt()}m from pin)."
          } else {
            "Not at Office — you are ${dist.toInt()}m away (limit ${allowed.toInt()}m)."
          }
        )
      }
      promise.resolve(map)
      return
    }

    val map = Arguments.createMap().apply {
      putBoolean("verified", false)
      putBoolean("matchedWifi", false)
      putString("currentWifiSsid", curSsid)
      putString("reason", "Could not get GPS fix or match Office Wi-Fi. Turn on Location and retry.")
    }
    promise.resolve(map)
  }

  @ReactMethod
  fun copyToClipboard(text: String, label: String, promise: Promise) {
    try {
      val cm = reactContext.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
      if (cm == null) {
        promise.resolve(false)
        return
      }
      val clip = ClipData.newPlainText(label.ifBlank { "Cadence" }, text)
      cm.setPrimaryClip(clip)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }
}
