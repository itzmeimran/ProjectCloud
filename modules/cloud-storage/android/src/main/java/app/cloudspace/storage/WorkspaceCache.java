package app.cloudspace.storage;

import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteStatement;
import android.util.AtomicFile;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** Account-local snapshots can exceed both CursorWindow and AsyncStorage's database limit. */
final class WorkspaceCache {
    private final AtomicFile file;
    private final String legacyKey;

    WorkspaceCache(File directory, String account) {
        UUID id = UUID.fromString(account);
        file = new AtomicFile(new File(directory, "workspace-" + id + ".json"));
        legacyKey = "cloudspace.workspace." + id;
    }

    String read() throws IOException {
        if (!file.getBaseFile().exists() && !new File(file.getBaseFile() + ".bak").exists()) return null;
        return new String(file.readFully(), StandardCharsets.UTF_8);
    }

    void write(String json) throws IOException {
        FileOutputStream out = file.startWrite();
        try {
            out.write(json.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
            file.finishWrite(out);
        } catch (IOException | RuntimeException error) {
            file.failWrite(out);
            throw error;
        }
    }

    // AsyncStorage 2.x on Android. A scalar statement reads directly from SQLite
    // without copying the entire transfer history into a bounded CursorWindow.
    String readLegacy(File database) {
        try (SQLiteDatabase db = SQLiteDatabase.openDatabase(database.getPath(), null,
                SQLiteDatabase.OPEN_READONLY, ignored -> { /* Never delete a damaged source. */ });
             SQLiteStatement query = db.compileStatement(
                     "SELECT value FROM catalystLocalStorage WHERE key = ?")) {
            query.bindString(1, legacyKey);
            return query.simpleQueryForString();
        }
    }
}
