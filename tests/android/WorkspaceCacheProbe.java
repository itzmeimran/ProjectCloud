package app.cloudspace.storage;

import android.database.Cursor;
import android.database.sqlite.SQLiteBlobTooBigException;
import android.database.sqlite.SQLiteDatabase;
import java.io.File;
import java.util.Arrays;
import java.util.UUID;

/** Run with app_process in a fresh test directory. Never opens the app's database. */
public final class WorkspaceCacheProbe {
    public static void main(String[] args) throws Exception {
        File root = new File(args[0]);
        File database = new File(root, "RKStorage");
        String account = UUID.randomUUID().toString();
        WorkspaceCache cache = new WorkspaceCache(root, account);
        char[] padding = new char[3 * 1024 * 1024];
        Arrays.fill(padding, 'x');
        String json = "{\"jobs\":[{\"name\":\"📷 " + new String(padding) + "\"}]}";
        try (SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(database, null)) {
            db.execSQL("CREATE TABLE catalystLocalStorage (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
            db.execSQL("INSERT INTO catalystLocalStorage VALUES (?,?)",
                    new Object[]{"cloudspace.workspace." + account, json});
            try (Cursor cursor = db.rawQuery("SELECT value FROM catalystLocalStorage", null)) {
                cursor.moveToFirst();
                throw new AssertionError("Expected the legacy cursor to overflow");
            } catch (SQLiteBlobTooBigException expected) {
                System.out.println("Reproduced CursorWindow failure");
            }
        }
        if (cache.read() != null) throw new AssertionError();
        String recovered = cache.readLegacy(database);
        if (!json.equals(recovered)) throw new AssertionError("Incomplete recovery");
        cache.write(recovered);
        if (!json.equals(new WorkspaceCache(root, account).read())) throw new AssertionError("Restart");
        if (new WorkspaceCache(root, UUID.randomUUID().toString()).read() != null)
            throw new AssertionError("Cross-account read");
        cache.write("{}");
        if (!"{}".equals(cache.read())) throw new AssertionError("Overwrite");
        System.out.println("Oversized workspace recovery, restart, isolation and rewrite passed");
    }
}
