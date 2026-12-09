package com.novagreenzest.investment

import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.net.Uri
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class AppUpdaterModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val executor = Executors.newSingleThreadExecutor()

  override fun getName(): String = "AppUpdater"

  private fun emitProgress(stage: String, percent: Int, downloadedBytes: Long, totalBytes: Long) {
    try {
      val params = Arguments.createMap().apply {
        putString("stage", stage)
        putInt("percent", percent)
        putDouble("downloadedBytes", downloadedBytes.toDouble())
        putDouble("totalBytes", totalBytes.toDouble())
      }
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("AppUpdaterProgress", params)
    } catch (_: Exception) {
    }
  }

  private fun openConnectionFollowingRedirects(urlStr: String, depth: Int = 0): HttpURLConnection {
    if (depth > 8) throw IllegalStateException("Too many redirects while downloading update")
    val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
      instanceFollowRedirects = false
      connectTimeout = 20000
      readTimeout = 60000
      setRequestProperty("User-Agent", "NovaGreenZest-Android")
      setRequestProperty("Accept", "application/octet-stream, */*")
    }
    conn.connect()
    val code = conn.responseCode
    if (code in listOf(301, 302, 303, 307, 308)) {
      val next = conn.getHeaderField("Location")
      conn.disconnect()
      if (next.isNullOrBlank()) throw IllegalStateException("Empty redirect location")
      return openConnectionFollowingRedirects(next, depth + 1)
    }
    if (code !in 200..299) {
      conn.disconnect()
      throw IllegalStateException("Update download failed (HTTP $code)")
    }
    return conn
  }

  @ReactMethod
  fun downloadAndInstallApk(downloadUrl: String, fileName: String, promise: Promise) {
    executor.execute {
      var conn: HttpURLConnection? = null
      try {
        val updatesDir = File(reactContext.cacheDir, "updates")
        if (!updatesDir.exists()) updatesDir.mkdirs()

        // Clean older cached APKs
        updatesDir.listFiles()?.forEach { f ->
          if (f.isFile && f.name.endsWith(".apk")) f.delete()
        }

        val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
        val apkFile = File(updatesDir, if (safeName.endsWith(".apk")) safeName else "$safeName.apk")

        emitProgress("downloading", 0, 0L, 0L)

        conn = openConnectionFollowingRedirects(downloadUrl)
        val totalBytes = conn.contentLengthLong
        var downloaded = 0L
        var lastEmittedPct = -1

        conn.inputStream.use { input ->
          FileOutputStream(apkFile).use { output ->
            val buffer = ByteArray(16 * 1024)
            while (true) {
              val read = input.read(buffer)
              if (read == -1) break
              output.write(buffer, 0, read)
              downloaded += read
              if (totalBytes > 0) {
                val pct = ((downloaded * 100) / totalBytes).toInt().coerceIn(0, 100)
                if (pct != lastEmittedPct) {
                  lastEmittedPct = pct
                  emitProgress("downloading", pct, downloaded, totalBytes)
                }
              }
            }
            output.flush()
          }
        }
        conn.disconnect()
        conn = null

        if (!apkFile.exists() || apkFile.length() < 100_000L) {
          throw IllegalStateException("Downloaded update package is incomplete")
        }

        emitProgress("installing", 100, apkFile.length(), apkFile.length())

        val authority = "${reactContext.packageName}.updater.fileprovider"
        val contentUri = FileProvider.getUriForFile(reactContext, authority, apkFile)

        val installIntent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(contentUri, "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
          !reactContext.packageManager.canRequestPackageInstalls()
        ) {
          // Prompt system "Allow from this source" screen once, then user can install
          val permIntent = Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${reactContext.packageName}")
          ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          reactContext.startActivity(permIntent)
          promise.resolve("PERMISSION_REQUIRED")
          return@execute
        }

        reactContext.startActivity(installIntent)
        promise.resolve("INSTALLING")
      } catch (e: Exception) {
        try {
          conn?.disconnect()
        } catch (_: Exception) {
        }
        emitProgress("error", 0, 0L, 0L)
        promise.reject("UPDATE_ERROR", e.message ?: "Unable to download update", e)
      }
    }
  }

  @ReactMethod
  fun installCachedApk(fileName: String, promise: Promise) {
    try {
      val updatesDir = File(reactContext.cacheDir, "updates")
      val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
      val apkFile = File(updatesDir, if (safeName.endsWith(".apk")) safeName else "$safeName.apk")
      if (!apkFile.exists() || apkFile.length() < 100_000L) {
        promise.reject("NO_CACHED_APK", "Update package not found in cache")
        return
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        !reactContext.packageManager.canRequestPackageInstalls()
      ) {
        val permIntent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${reactContext.packageName}")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(permIntent)
        promise.resolve("PERMISSION_REQUIRED")
        return
      }
      val authority = "${reactContext.packageName}.updater.fileprovider"
      val contentUri = FileProvider.getUriForFile(reactContext, authority, apkFile)
      val installIntent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(contentUri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      reactContext.startActivity(installIntent)
      promise.resolve("INSTALLING")
    } catch (e: Exception) {
      promise.reject("INSTALL_ERROR", e.message ?: "Unable to launch installer", e)
    }
  }

  @ReactMethod
  fun addListener(eventName: String?) {
    // Required for NativeEventEmitter
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for NativeEventEmitter
  }
}
