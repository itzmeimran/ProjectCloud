package app.cloudspace.storage

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.service.quicksettings.TileService
import android.widget.RemoteViews

internal object CloudEntrances {
    private fun launch(c:Context,page:String)=Intent(Intent.ACTION_VIEW,Uri.parse("cloudspace://open/"+page))
        .setClassName(c.packageName,c.packageName+".MainActivity")
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    fun pending(c:Context,page:String)=PendingIntent.getActivity(c,0,launch(c,page),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    private fun shortcut(c:Context,page:String,label:String,icon:Int)=ShortcutInfo.Builder(c,"cloud-"+page)
        .setShortLabel(label).setIcon(Icon.createWithResource(c,icon)).setIntent(launch(c,page)).build()
    fun install(c:Context){
        if(Build.VERSION.SDK_INT<25)return
        val manager=c.getSystemService(ShortcutManager::class.java) ?: return
        if(manager.dynamicShortcuts.any{it.id=="cloud-backup"})return
        manager.addDynamicShortcuts(listOf(shortcut(c,"backup","Backup",R.drawable.cloud_entry),
            shortcut(c,"files","Files",android.R.drawable.ic_menu_agenda),shortcut(c,"transfers","Transfers",android.R.drawable.stat_sys_upload)))
    }
    fun changeIcon(c:Context,cloud:Boolean){
        val manager=c.packageManager
        fun component(name:String)=android.content.ComponentName(c.packageName,c.packageName+"."+name+"Launcher")
        val enable=component(if(cloud)"Cloud" else "Classic")
        val disable=component(if(cloud)"Classic" else "Cloud")
        @Suppress("DEPRECATION")
        for(id in listOf(enable,disable))manager.getActivityInfo(id,android.content.pm.PackageManager.MATCH_DISABLED_COMPONENTS)
        // Enable first so the app always has a launcher entry, including on older Android releases.
        manager.setComponentEnabledSetting(enable,android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED,android.content.pm.PackageManager.DONT_KILL_APP)
        manager.setComponentEnabledSetting(disable,android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED,android.content.pm.PackageManager.DONT_KILL_APP)
    }
}

class BackupTile:TileService(){
    @Suppress("DEPRECATION")
    override fun onClick(){
        super.onClick()
        val open=CloudEntrances.pending(this,"backup")
        if(Build.VERSION.SDK_INT>=34) startActivityAndCollapse(open)
        else startActivityAndCollapse(Intent(Intent.ACTION_VIEW,Uri.parse("cloudspace://open/backup")).setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

class CloudWidget:AppWidgetProvider(){
    override fun onUpdate(c:Context,manager:AppWidgetManager,ids:IntArray){
        val views=RemoteViews(c.packageName,R.layout.cloud_widget)
        views.setOnClickPendingIntent(R.id.cloudFiles,CloudEntrances.pending(c,"files"))
        views.setOnClickPendingIntent(R.id.cloudTransfers,CloudEntrances.pending(c,"transfers"))
        views.setOnClickPendingIntent(R.id.cloudBackup,CloudEntrances.pending(c,"backup"))
        ids.forEach{manager.updateAppWidget(it,views)}
    }
}
