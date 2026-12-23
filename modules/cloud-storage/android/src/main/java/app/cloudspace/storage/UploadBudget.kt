package app.cloudspace.storage

import android.content.Context
import android.os.BatteryManager
import java.util.Calendar

internal class BudgetExceeded: java.io.IOException()

internal object UploadBudget {
    private fun prefs(c:Context)=c.getSharedPreferences("upload-budgets",Context.MODE_PRIVATE)
    private fun day():Int= Calendar.getInstance().run {get(Calendar.YEAR)*1000+get(Calendar.DAY_OF_YEAR)}
    fun set(c:Context,account:String,mb:Int,percent:Int) {
        require(mb in listOf(0,250,500,1000) && percent in listOf(0,10,20,30))
        check(prefs(c).edit().putInt("cap:"+account,mb).putInt("battery:"+account,percent).commit())
    }
    fun low(c:Context,account:String):Boolean {
        val threshold=prefs(c).getInt("battery:"+account,0)
        if(threshold==0)return false
        val battery=c.getSystemService(BatteryManager::class.java) ?: return false
        return !battery.isCharging && battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) in 0..threshold
    }
    // Reserve small blocks before sending so parallel writers cannot exceed the daily budget.
    private data class Block(val day:Int,var remaining:Long)
    private val blocks=mutableMapOf<String,Block>()
    fun available(c:Context,account:String)=allow(c,account,65536,false)
    @Synchronized fun allow(c:Context,account:String,count:Int,consume:Boolean=true):Boolean {
        val p=prefs(c)
        val limit=p.getInt("cap:"+account,0)*1000000L
        if(limit==0L)return true
        val today=day()
        val block=blocks[account]?.takeIf{it.day==today} ?: Block(today,0).also{blocks[account]=it}
        val spent=if(p.getInt("day:"+account,0)==today)p.getLong("spent:"+account,0) else 0L
        if(spent-block.remaining+count>limit)return false
        if(!consume)return true
        if(count>block.remaining){
            val reserve=minOf(1048576L,limit-spent)
            if(!p.edit().putInt("day:"+account,today).putLong("spent:"+account,spent+reserve).commit())return false
            block.remaining+=reserve
        }
        block.remaining-=count
        return true
    }
}
