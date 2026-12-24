package app.cloudspace.storage

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities as Caps
import android.net.NetworkRequest
import android.os.SystemClock
import java.io.IOException
import java.net.URL
import javax.net.ssl.HttpsURLConnection

internal class UploadOffline : IOException()

// One shared request keeps cellular available even while Wi-Fi is the default.
// No process-wide binding. Keep API calls and VPN traffic on Android's default.
internal object UploadNetworks {
    val traffic = UploadTraffic()

    fun route(c: Context, path: Network?): UploadTraffic.Route {
        val caps = path?.let { manager(c).getNetworkCapabilities(it) }
        return when {
            caps == null || !caps.direct() -> UploadTraffic.Route.OTHER
            caps.hasTransport(Caps.TRANSPORT_WIFI) -> UploadTraffic.Route.WIFI
            caps.hasTransport(Caps.TRANSPORT_CELLULAR) -> UploadTraffic.Route.MOBILE
            else -> UploadTraffic.Route.OTHER
        }
    }

    private val paths = UploadPaths<Network>()
    private var users = 0
    private var request: ConnectivityManager.NetworkCallback? = null
    private var mobile: Network? = null

    private fun Caps.usable() = hasCapability(Caps.NET_CAPABILITY_INTERNET) &&
        hasCapability(Caps.NET_CAPABILITY_VALIDATED)

    private fun Caps.direct() = hasCapability(Caps.NET_CAPABILITY_NOT_VPN) &&
        !hasTransport(Caps.TRANSPORT_VPN)

    private fun Caps.wifi() = hasTransport(Caps.TRANSPORT_WIFI) &&
        hasCapability(Caps.NET_CAPABILITY_NOT_METERED)

    private fun manager(c: Context) = requireNotNull(c.getSystemService(ConnectivityManager::class.java))

    fun stillUsable(c: Context, path: Network, wifiOnly: Boolean): Boolean {
        val cm = manager(c)
        val caps = cm.getNetworkCapabilities(path) ?: return false
        return caps.usable() && (!wifiOnly || caps.wifi()) &&
            cm.getNetworkCapabilities(cm.activeNetwork)?.direct() == true
    }

    fun available(c: Context, wifiOnly: Boolean): Boolean {
        val cm = manager(c)
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.usable() && (!wifiOnly || caps.wifi())
    }

    @Synchronized fun acquire(c: Context) {
        users++
        val cm = manager(c)
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return
        if (request != null || !caps.direct() || !caps.hasTransport(Caps.TRANSPORT_WIFI) ||
            cm.restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED) return
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                synchronized(UploadNetworks) { if (request === this) mobile = network }
            }
            override fun onLost(network: Network) {
                synchronized(UploadNetworks) { if (request === this && mobile == network) mobile = null }
            }
        }
        try {
            cm.requestNetwork(NetworkRequest.Builder().addTransportType(Caps.TRANSPORT_CELLULAR)
                .addCapability(Caps.NET_CAPABILITY_INTERNET).build(), callback)
            request = callback
        } catch (_: RuntimeException) {
            // Restricted devices can deny a secondary network. Keep the default.
        }
    }

    @Synchronized fun release(c: Context) {
        if (--users > 0) return
        request?.let { runCatching { manager(c).unregisterNetworkCallback(it) } }
        request = null
        mobile = null
    }

    fun wifiConnection(c: Context, url: URL): HttpsURLConnection {
        val cm = manager(c)
        val primary = cm.activeNetwork ?: throw UploadOffline()
        val caps = cm.getNetworkCapabilities(primary) ?: throw UploadOffline()
        if (!caps.usable() || !caps.wifi()) throw UploadOffline()
        return primary.openConnection(url) as HttpsURLConnection
    }

    @Synchronized fun open(c: Context, url: URL, wifiOnly: Boolean, combine: Boolean): Pair<HttpsURLConnection, Network?> {
        val cm = manager(c)
        val primary = cm.activeNetwork ?: throw UploadOffline()
        val caps = cm.getNetworkCapabilities(primary) ?: throw UploadOffline()
        if (!caps.usable() || wifiOnly && !caps.wifi()) throw UploadOffline()
        if (!caps.direct() || (!combine && !wifiOnly))
            return (url.openConnection() as HttpsURLConnection) to null
        val candidates = mutableListOf(primary)
        if (combine && !wifiOnly && caps.hasTransport(Caps.TRANSPORT_WIFI) &&
            cm.restrictBackgroundStatus != ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED) {
            mobile?.let { network ->
                val cell = cm.getNetworkCapabilities(network)
                if (network != primary && cell != null && cell.direct() && cell.usable() &&
                    cell.hasTransport(Caps.TRANSPORT_CELLULAR)) candidates.add(network)
            }
        }
        val path = paths.take(candidates, SystemClock.elapsedRealtime()) ?: throw UploadOffline()
        try {
            return (path.openConnection(url) as HttpsURLConnection) to path
        } catch (e: Exception) {
            finish(path, true)
            throw e
        }
    }

    @Synchronized fun sample(path:Network?,bytes:Long,elapsed:Long) {
        if(path!=null) paths.sample(path,bytes,elapsed)
    }

    @Synchronized fun finish(path: Network?, failed: Boolean) {
        if (path != null) paths.release(path, failed, SystemClock.elapsedRealtime())
    }
}
