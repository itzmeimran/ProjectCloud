# CloudSpace media architecture

The media branch starts from e70bc53. Preview and Workspace are the UI entry points in this checkout. The shared checkout has a newer lightbox, authentication layer and database ledger. Merge the media components into those entry points before release. The single-workspace demo UUID must be replaced by the authenticated subject at that boundary.

| Path | Local implementation | Dependency for cloud use |
| --- | --- | --- |
| Gallery | Existing virtualized list, image and video tiles, file actions, sorting, selection, albums and recent collection. Mounted tiles request and release thumbnails. | Bind MediaCatalog.page to the existing file search service. GalleryPages supports cursor pagination and cancellation. The demo store still loads its whole snapshot. |
| Photos | ImageStage supports progressive private derivatives for local Android images, original view, modal gestures, rotation and adjacent photos. | Obtain authorized original or decrypted preview handles before rendering cloud items. |
| Audio and video | Expo Video native controls, speed, volume, buffering, session-only resume and background audio configuration. | PrivatePlayback.open supplies the native range reader for remote files. Background audio for that separate native stream screen remains pending. |
| Documents | PdfRenderer opens a scoped local descriptor, renders one page at a time, tracks page number and offers navigation. The action chooser grants read access only to a user-selected app for a content URI. | A transfer adapter must materialize an authorized seekable private original for non-streamable PDFs and office files. |
| Storage | DerivativeStore accepts version-bound reservation, encrypted verified completion and abandonment; the migration records metadata and deletion work. | Implement operations inside the existing storage and key services and validate the original ACL there. |

The native module uses Expo local-module autolinking and requires an Android development build. Bundled sample assets are selected only for known fixture IDs. A missing cloud source displays a download action. Existing file operations continue through workspace services. No office conversion service is involved.

The app plugin secures the main activity window and the PDF and stream activities set their own secure-window flag. Keep the existing secure-Android plugin where the parallel checkout already provides this behavior. Review app-native configuration after merging.

Administrative callers require a backend grant bound to the file version, administrator identity, MFA state, purpose, audit entry, authorized key and short expiry. There is no administrative access provider on this branch.
