# CloudSpace media architecture

The isolated media branch incorporates file and storage integration commit 9a6be3e. Workspace uses the existing paginated library, sorting, date and album views, selection and grid modes. GalleryThumbnail uses 128, 256 or 512 px cells. Lightbox keeps the existing Open Design actions and uses ImageStage for gestures, rotation and progressive high-resolution viewing. A bounded window of nearby photos with local or authorized remote sources provides swipe navigation.

The signed-in workspace supplies the account UUID. The app clears transient media on startup and session or lock transitions. useLocalOriginal checks the queue for a completed download. The native module verifies account, item version, direction, completion and private file path before exposing a local URI. The original transfer worker owns integrity verification. No second download manager is required.

LocalPlayer delegates local audio and video to Expo Video. Native controls provide seeking and playback. Additional controls change speed and volume. Resume positions are bounded in memory and cleared on sign-out. The Expo plugin enables background media service support. Cloud video and audio use the storage grant flow described in MEDIA_STREAMING.md.

The secure PDF activity renders one page at a time with navigation, scrolling, pinch zoom and a password prompt on API 35+. Office documents use the existing download queue and Android chooser. A read-only provider grants access to a completed private original for two minutes. External viewers may retain copies or open descriptors. The streaming provider cannot be shared externally.

The native module requires an Android development build. The integrated secure-Android plugin protects the main window. Android backup is disabled. Existing sharing, deletion, rename, favorites and downloads continue through the library services.

For administrative use the backend must grant access per file and version after checking administrator permissions, MFA, purpose, expiry, audit logging and key authorization. This branch supplies no administrative credentials or bypass.

The administrative guard in src/media/adminAccess.ts requires a separate audited grant service. No administrative service is connected. The user-facing media schema, cloud-storage handler and scheduled cleanup worker are active. See THUMBNAIL_ENGINE.md for the production cap and operational checks.
