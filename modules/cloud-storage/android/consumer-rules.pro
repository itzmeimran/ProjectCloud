-keep class app.cloudspace.storage.UpdateWorker { public <init>(...); }
# Room instantiates WorkManager's generated database by reflection.
-keep class androidx.work.impl.WorkDatabase_Impl {
    public <init>();
}
-keep class app.cloudspace.storage.ApkWorker { public <init>(...); }
