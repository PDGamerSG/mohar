package me.pallabdas.mohar

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.text.format.DateUtils
import android.view.Gravity
import android.view.View
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.text.NumberFormat
import java.util.Locale
import java.util.concurrent.Executors

/** Shows the apps for owners, drivers, technicians and cash agents, and keeps the owner's key. The page can ask for a signature. What gives something away is shown by this app, in its own window, and signed only after a yes. */
class MainActivity : FragmentActivity() {
    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private var trouble: View? = null
    private var asking = false
    private val work = Executors.newSingleThreadExecutor()
    /** The page that was really loaded. A script can change the address that a page shows, but not this. */
    private var page: String? = null
    private val voice by lazy { Voice(this) }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        root = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.seal)) }
        web = WebView(this).apply {
            setBackgroundColor(Color.rgb(245, 247, 251))
            settings.apply { javaScriptEnabled = true; domStorageEnabled = true; allowFileAccess = false; allowContentAccess = false; mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW }
            webViewClient = Pages()
        }
        root.addView(web); setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, all ->
            val bars = all.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()); val keys = all.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keys.bottom)); WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) { override fun handleOnBackPressed() {
            // The words about a missing network belong to a page that never came. Back leaves both.
            if (calm()) { if (web.canGoBack()) web.goBack() else finish(); return }
            // The page knows best what "back" means. If it has nothing to close, the app goes back a page or ends.
            web.evaluateJavascript("!!globalThis.moharBack?.()") { closed -> if (closed != "true" && !isDestroyed) { if (web.canGoBack()) web.goBack() else finish() } }
        } })
        // A new phone has no scanner yet. Ask for it now, so that it is there at the first scan.
        ModuleInstall.getClient(this).installModules(ModuleInstallRequest.newBuilder().addApi(scanner).build())
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return problem(getString(R.string.old_view), null)
        // Only our own site gets the object, and only its main page is answered.
        WebViewCompat.addWebMessageListener(web, "MoharPhone", setOf(BuildConfig.HOST)) { _, message, _, mainFrame, reply -> if (mainFrame) answer(message.data ?: return@addWebMessageListener, reply) }
        web.loadUrl(linkIn(intent) ?: "${BuildConfig.HOST}/start")
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); linkIn(intent)?.let { calm(); web.loadUrl(it) } }
    override fun onPause() { super.onPause(); voice.stop() }
    override fun onDestroy() { voice.close(); work.shutdown(); web.destroy(); super.onDestroy() }

    private fun ours(u: Uri) = BuildConfig.HOST == "${u.scheme}://${u.authority}"
    private fun linkIn(i: Intent?) = i?.data?.takeIf { ours(it) && it.path in CARDS }?.toString()

    private inner class Pages : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val u = request.url; if (ours(u) && u.path in INSIDE) return false
            // Everything else opens in the browser, where it cannot reach the key.
            if (u.scheme == "https" || u.scheme == "http" || u.scheme == "upi") try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: ActivityNotFoundException) { }
            return true
        }
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            if (foreign(request.url.toString(), BuildConfig.HOST)) WebResourceResponse("text/plain", "utf-8", 403, "Not from Mohar", emptyMap(), ByteArrayInputStream(ByteArray(0))) else null
        override fun onPageStarted(view: WebView, url: String, icon: Bitmap?) { page = url.toUri().takeIf(::ours)?.path; voice.stop() }
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) problem(getString(R.string.offline)) { web.loadUrl(request.url.toString()) }
        }
    }
    /** Takes the words about a problem away. True if there were any. */
    private fun calm(): Boolean { val t = trouble ?: return false; root.removeView(t); trouble = null; return true }
    private fun problem(words: String, again: (() -> Unit)?) {
        calm(); val space = (24 * resources.displayMetrics.density).toInt()
        trouble = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(space, space, space, space); setBackgroundColor(Color.WHITE); isClickable = true
            addView(TextView(context).apply { text = words; textSize = 19f; setTextColor(Color.rgb(23, 27, 46)); gravity = Gravity.CENTER; setPadding(0, 0, 0, space) })
            if (again != null) addView(Button(context).apply { setText(R.string.again); setOnClickListener { calm(); again() } })
        }
        root.addView(trouble)
    }

    // ---- what the page may ask for ----
    private fun answer(message: String, reply: JavaScriptReplyProxy) {
        val m = try { JSONObject(message) } catch (_: org.json.JSONException) { return }; val id = m.optInt("id")
        fun send(ok: Boolean, value: String) = runOnUiThread { if (!isDestroyed) reply.postMessage(JSONObject().put("id", id).put("ok", ok).put(if (ok) "value" else "error", value).toString()) }
        fun later(f: () -> String) { work.execute { try { send(true, f()) } catch (e: Exception) { send(false, e.message ?: e.javaClass.simpleName) } } }
        if (!mayAsk(page, m.optString("do"))) return send(false, "This page may not ask for that.")
        when (m.optString("do")) {
            "save" -> save(m.optString("name"), m.optString("text"), { send(true, "") }, { send(false, inLanguage(m.optString("lang")).getString(R.string.not_saved)) })
            "say" -> voice.say(m.optString("text").take(1500), m.optString("lang"), { send(true, "") }, { send(false, inLanguage(m.optString("lang")).getString(R.string.no_voice)) })
            "key" -> later { PhoneKey.publicHex() }
            "scan" -> scan(inLanguage(m.optString("lang")), { send(true, it) }, { send(false, it) })
            "sign" -> {
                val text = m.optString("text"); val words = inLanguage(m.optString("lang")); val sign = { later { PhoneKey.sign(text) } }
                when (val w = wish(text)) {
                    Wish.Quiet -> sign()
                    Wish.Never -> send(false, "This app does not sign that.")
                    is Wish.HandOver -> confirm(words.getString(R.string.sell), words.getString(R.string.sell_why, w.ev), words.getString(R.string.make_code), words.getString(R.string.no), sign) { send(false, words.getString(R.string.refused)) }
                    is Wish.Permit -> confirm(words.getString(R.string.allow, w.company), describe(w, words), words.getString(R.string.yes), words.getString(R.string.no), sign) { send(false, words.getString(R.string.refused)) }
                }
            }
            else -> send(false, "Unknown request.")
        }
    }
    /** The app has its own language button, so the phone's language can be another one. The page may choose the language, and never the words. */
    private fun inLanguage(lang: String): Context = if (lang != "hi" && lang != "en") this else createConfigurationContext(Configuration(resources.configuration).apply { setLocale(Locale.forLanguageTag("$lang-IN")) })
    private fun describe(w: Wish.Permit, c: Context): String {
        val names = mapOf("live" to R.string.item_live, "history" to R.string.item_history, "theft" to R.string.item_theft, "loan" to R.string.item_loan, "charge" to R.string.item_charge, "service" to R.string.item_service, "notice" to R.string.item_notice)
        val time = DateUtils.formatDateTime(c, w.until * 1000, DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_ABBREV_MONTH)
        val money = if (w.mostPaise > 0) listOf(c.getString(R.string.most, NumberFormat.getCurrencyInstance(Locale.forLanguageTag("en-IN")).apply { maximumFractionDigits = 0 }.format(w.mostPaise / 100.0))) else emptyList()
        return (w.may.map { "• ${c.getString(names.getValue(it))}" } + money + c.getString(R.string.until, w.ev, time)).joinToString("\n")
    }

    /** Fingerprint, face or the phone's own lock. A phone without a lock gets a plain question, because then there is nothing better to ask for. */
    private fun confirm(title: String, words: String, yesText: String, noText: String, yes: () -> Unit, no: () -> Unit) {
        if (asking) return no(); asking = true
        val kinds = BIOMETRIC_WEAK or DEVICE_CREDENTIAL; fun end(f: () -> Unit) { if (asking) { asking = false; f() } }
        if (BiometricManager.from(this).canAuthenticate(kinds) != BiometricManager.BIOMETRIC_SUCCESS) {
            AlertDialog.Builder(this).setTitle(title).setMessage(words).setPositiveButton(yesText) { _, _ -> end(yes) }.setNegativeButton(noText) { _, _ -> end(no) }.setOnCancelListener { end(no) }.show()
            return
        }
        BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = end(yes)
            override fun onAuthenticationError(code: Int, text: CharSequence) = end(no)
        }).authenticate(BiometricPrompt.PromptInfo.Builder().setTitle(title).setDescription(words).setAllowedAuthenticators(kinds).setConfirmationRequired(true).build())
    }

    /** A page inside an app cannot download. So Android asks the person where the file should go, and this app writes it there. */
    private var file: Triple<String, () -> Unit, () -> Unit>? = null
    private val place = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { where ->
        val (text, yes, no) = file ?: return@registerForActivityResult; file = null
        if (where == null) no() else work.execute { try { contentResolver.openOutputStream(where)!!.use { it.write(text.toByteArray()) }; yes() } catch (_: Exception) { no() } }
    }
    private fun save(name: String, text: String, yes: () -> Unit, no: () -> Unit) {
        if (file != null) return no(); file = Triple(text, yes, no)
        try { place.launch(name.filter { it.isLetterOrDigit() || it in "-_." }.take(60).ifEmpty { "mohar.json" }) } catch (_: ActivityNotFoundException) { file = null; no() }
    }

    /** Google's scanner window. This app needs no camera permission for it, and it gets only the text of the code. */
    private val scanner by lazy { GmsBarcodeScanning.getClient(this, GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build()) }
    private fun scan(words: Context, yes: (String) -> Unit, no: (String) -> Unit) {
        val nothing = words.getString(R.string.not_scanned)
        fun start() { scanner.startScan().addOnSuccessListener { yes(it.rawValue ?: "") }.addOnCanceledListener { no(nothing) }.addOnFailureListener { no(nothing) } }
        ModuleInstall.getClient(this).areModulesAvailable(scanner).addOnSuccessListener { if (it.areModulesAvailable()) start() else no(words.getString(R.string.scanner_loading)) }.addOnFailureListener { start() }
    }
}
