package com.novagreenzest.investment

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream

class DocumentPrinterModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  // Keep a reference until print job starts so WebView is not garbage-collected prematurely
  private var activeWebView: WebView? = null

  override fun getName(): String = "DocumentPrinter"

  @ReactMethod
  fun compressImageToJpeg(uriString: String, maxDim: Int, quality: Int, promise: Promise) {
    Thread {
      try {
        val targetMax = if (maxDim in 320..3000) maxDim else 1280
        val jpegQuality = if (quality in 30..98) quality else 78
        val resolver = reactContext.contentResolver
        val parsedUri = Uri.parse(uriString)

        val openStream = {
          if (parsedUri.scheme == "file" || parsedUri.scheme.isNullOrBlank()) {
            File(parsedUri.path ?: uriString).inputStream()
          } else {
            resolver.openInputStream(parsedUri) ?: throw Exception("Unable to open image URI")
          }
        }

        // Read EXIF orientation cleanly before decoding full pixels
        var exifDegrees = 0
        try {
          openStream().use { s ->
            val exif = ExifInterface(s)
            exifDegrees = when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
              ExifInterface.ORIENTATION_ROTATE_90 -> 90
              ExifInterface.ORIENTATION_ROTATE_180 -> 180
              ExifInterface.ORIENTATION_ROTATE_270 -> 270
              else -> 0
            }
          }
        } catch (_: Exception) {
          exifDegrees = 0
        }

        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        openStream().use { s -> BitmapFactory.decodeStream(s, null, bounds) }

        val origW = bounds.outWidth
        val origH = bounds.outHeight
        if (origW <= 0 || origH <= 0) {
          promise.reject("DECODE_ERROR", "Unable to read image dimensions")
          return@Thread
        }

        var sample = 1
        while (origW / sample > targetMax * 2 || origH / sample > targetMax * 2) {
          sample *= 2
        }

        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
        var decoded = openStream().use { s -> BitmapFactory.decodeStream(s, null, decodeOpts) }
          ?: throw Exception("Unable to decode image bitmap")

        if (exifDegrees != 0) {
          val rotMatrix = Matrix().apply { postRotate(exifDegrees.toFloat()) }
          val rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, rotMatrix, true)
          if (rotated !== decoded) decoded.recycle()
          decoded = rotated
        }

        val curMax = maxOf(decoded.width, decoded.height)
        val finalBmp = if (curMax > targetMax) {
          val scale = targetMax.toFloat() / curMax.toFloat()
          val newW = maxOf(1, (decoded.width * scale).toInt())
          val newH = maxOf(1, (decoded.height * scale).toInt())
          val scaled = Bitmap.createScaledBitmap(decoded, newW, newH, true)
          if (scaled !== decoded) decoded.recycle()
          scaled
        } else {
          decoded
        }

        val outFile = File(reactContext.cacheDir, "ngz_opt_${System.currentTimeMillis()}_${(1000..9999).random()}.jpg")
        FileOutputStream(outFile).use { fos ->
          finalBmp.compress(Bitmap.CompressFormat.JPEG, jpegQuality, fos)
          fos.flush()
        }
        val outW = finalBmp.width
        val outH = finalBmp.height
        finalBmp.recycle()

        val result = Arguments.createMap().apply {
          putString("uri", Uri.fromFile(outFile).toString())
          putDouble("size", outFile.length().toDouble())
          putInt("width", outW)
          putInt("height", outH)
        }
        promise.resolve(result)
      } catch (e: Exception) {
        promise.reject("COMPRESS_ERROR", e.message ?: "Image optimization failed", e)
      }
    }.start()
  }

  @ReactMethod
  fun printHtmlDocument(jobName: String, htmlContent: String, promise: Promise) {
    Handler(Looper.getMainLooper()).post {
      try {
        val activity = currentActivity
        if (activity == null) {
          promise.reject("NO_ACTIVITY", "Unable to open print preview right now.")
          return@post
        }

        val webView = WebView(activity)
        activeWebView = webView
        webView.settings.javaScriptEnabled = false
        webView.settings.loadWithOverviewMode = true
        webView.settings.useWideViewPort = true
        webView.settings.allowFileAccess = true
        webView.settings.allowContentAccess = true
        @Suppress("DEPRECATION")
        webView.settings.allowFileAccessFromFileURLs = true

        var printTriggered = false
        webView.webViewClient = object : WebViewClient() {
          override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean = false

          override fun onPageFinished(view: WebView, url: String?) {
            if (printTriggered) return
            printTriggered = true
            Handler(Looper.getMainLooper()).postDelayed({
              try {
                val printManager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
                val safeJob = jobName.ifBlank { "NovaGreenZest_Document" }
                val adapter = view.createPrintDocumentAdapter(safeJob)
                val isLegal = safeJob.contains("Agreement", ignoreCase = true)
                val attrs = PrintAttributes.Builder()
                  .setMediaSize(if (isLegal) PrintAttributes.MediaSize.NA_LEGAL else PrintAttributes.MediaSize.ISO_A4)
                  .setResolution(PrintAttributes.Resolution("pdf", "pdf", 300, 300))
                  .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                  .build()
                printManager.print(safeJob, adapter, attrs)
                promise.resolve("OK")
              } catch (e: Exception) {
                promise.reject("PRINT_ERROR", e.message ?: "Unable to start print / PDF dialog", e)
              }
            }, 180)
          }
        }

        webView.loadDataWithBaseURL("file:///android_asset/", htmlContent, "text/html; charset=UTF-8", "UTF-8", null)
      } catch (e: Exception) {
        promise.reject("PRINT_INIT_ERROR", e.message ?: "Unable to prepare document", e)
      }
    }
  }
}
