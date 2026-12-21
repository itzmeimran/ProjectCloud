package app.cloudspace.storage

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.util.UUID

/** One service for the queue, not one service per file. WorkManager retains
 * responsibility for network/charging constraints, retries and durable jobs. */
internal object BackgroundTransfers {
    @Volatile var grant: TransferGrant? = null
        private set
    @Volatile var refresh: ((String) -> Unit)? = null
    @Volatile var remaining = 0
        private set
    private var service: TransferService? = null

    @Synchronized fun start(context: Context, account: String, slots: UploadSlots, session: StorageSession?) {
        if (session == null || session.expiresAtSeconds <= System.currentTimeMillis() / 1000) return
        val token = session.accessTokenFor(UUID.fromString(account)) ?: return
        val running = grant?.account == account
        remaining = slots.localRemaining
        grant = TransferGrant(account, session.endpoint, token, session.expiresAtSeconds)
        if (running) return
        try {
            val c = context.applicationContext
            val intent = Intent(c, TransferService::class.java)
            val started = if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(intent)
                else c.startService(intent)
            if (started == null) clear()
        } catch (_: RuntimeException) {
            // Android may reject a launch if the activity has already left the foreground.
            clear()
            Log.w("TransferService", "Foreground start unavailable, keeping scheduled work")
        }
    }

    @Synchronized fun update(account: String, count: Int) {
        if (grant?.account != account) return
        remaining = count
        if (count == 0) clear()
    }

    @Synchronized fun renew(account: String, token: String, expires: Long) {
        grant?.renewed(account, token, expires)?.let { grant = it }
    }

    @Synchronized fun attach(instance: TransferService): Boolean {
        if (grant == null) return false
        service = instance
        return true
    }

    @Synchronized fun detach(instance: TransferService) {
        if (service === instance) {
            service = null
            grant = null
            remaining = 0
        }
    }

    @Synchronized fun clear() {
        grant = null
        remaining = 0
        service?.stopSelf()
        service = null
    }
}

class TransferService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private val checkSession = object : Runnable {
        override fun run() {
            val grant = BackgroundTransfers.grant ?: return
            // Android can suspend React Native timers while the screen is off.
            // Ask the existing SDK session owner to refresh, never store its refresh token here.
            if (grant.expires - System.currentTimeMillis() / 1000 < 90)
                BackgroundTransfers.refresh?.invoke(grant.account)
            handler.postDelayed(this, 30_000L)
        }
    }

    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            val notification = TransferNotifications.foreground(this, BackgroundTransfers.remaining)
            if (Build.VERSION.SDK_INT >= 29)
                startForeground(TransferNotifications.SERVICE_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            else startForeground(TransferNotifications.SERVICE_ID, notification)
            handler.removeCallbacks(checkSession)
            if (BackgroundTransfers.attach(this)) handler.post(checkSession) else stopSelf(startId)
        } catch (_: RuntimeException) {
            Log.w("TransferService", "Foreground promotion unavailable")
            BackgroundTransfers.clear()
            stopSelf(startId)
        }
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        BackgroundTransfers.detach(this)
        stopSelf()
    }

    override fun onDestroy() {
        handler.removeCallbacks(checkSession)
        BackgroundTransfers.detach(this)
        super.onDestroy()
    }
}
