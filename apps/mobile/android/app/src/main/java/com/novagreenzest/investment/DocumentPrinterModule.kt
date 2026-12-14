package com.novagreenzest.investment

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class DocumentPrinterModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  // Keep a reference until print job starts so WebView is not garbage-collected prematurely
  private var activeWebView: WebView? = null

  override fun getName(): String = "DocumentPrinter"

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
