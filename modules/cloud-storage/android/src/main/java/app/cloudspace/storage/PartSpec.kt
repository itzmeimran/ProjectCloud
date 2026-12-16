package app.cloudspace.storage

import org.json.JSONObject

class PartSpec(lease: JSONObject, val number: Int) {
    val owner = lease.getString("owner")
    val version = lease.getString("version")
    val total = lease.getLong("total")
    val partSize = lease.getInt("partSize")
    val segment = lease.getInt("segment")
}
