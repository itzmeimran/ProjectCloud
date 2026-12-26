-keep class app.cloudspace.storage.UpdateWorker { public <init>(...); }
# Room instantiates WorkManager's generated database by reflection.
-keep class androidx.work.impl.WorkDatabase_Impl {
    public <init>();
}
-keep class com.google.firebase.messaging.FirebaseMessaging { public static *** getInstance(); public *** subscribeToTopic(...); public *** unsubscribeFromTopic(...); }
-keep class app.cloudspace.storage.ApkWorker { public <init>(...); }
