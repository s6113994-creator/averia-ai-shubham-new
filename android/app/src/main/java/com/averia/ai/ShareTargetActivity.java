package com.averia.ai;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Receives Android ACTION_SEND / ACTION_SEND_MULTIPLE shares from WhatsApp, YouTube, Gallery, etc.,
 * stages any media streams into app cache, and forwards a com.averia.ai://share-target deep link
 * to MainActivity without modifying MainActivity.java.
 */
public class ShareTargetActivity extends Activity {

    private static final int MAX_CACHED_FILES = 30;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleShareIntent(getIntent());
        finish();
    }

    private void handleShareIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return;
        }

        try {
            File shareDir = new File(getCacheDir(), "shared_media");
            if (!shareDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                shareDir.mkdirs();
            }
            pruneOldCacheFiles(shareDir);

            JSONObject payload = new JSONObject();
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            payload.put("subject", subject != null ? subject : "");
            payload.put("text", text != null ? text : "");

            JSONArray filesArray = new JSONArray();
            ArrayList<Uri> uris = new ArrayList<>();

            if (Intent.ACTION_SEND.equals(action)) {
                Uri singleUri = getParcelableExtraCompat(intent, Intent.EXTRA_STREAM, Uri.class);
                if (singleUri != null) uris.add(singleUri);
            } else {
                ArrayList<Uri> multiUris = getParcelableArrayListExtraCompat(intent, Intent.EXTRA_STREAM, Uri.class);
                if (multiUris != null) uris.addAll(multiUris);
            }

            ContentResolver resolver = getContentResolver();
            for (Uri uri : uris) {
                if (uri == null) continue;
                JSONObject fileObj = copyUriToCache(resolver, uri, shareDir);
                if (fileObj != null) {
                    filesArray.put(fileObj);
                }
            }
            payload.put("files", filesArray);

            File payloadFile = new File(shareDir, "payload-" + UUID.randomUUID().toString() + ".json");
            try (FileOutputStream fos = new FileOutputStream(payloadFile)) {
                fos.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }

            Uri deepLink = new Uri.Builder()
                .scheme("com.averia.ai")
                .authority("share-target")
                .appendQueryParameter("payload", payloadFile.getAbsolutePath())
                .appendQueryParameter("t", String.valueOf(System.currentTimeMillis()))
                .build();

            Intent mainIntent = new Intent(this, MainActivity.class);
            mainIntent.setAction(Intent.ACTION_VIEW);
            mainIntent.setData(deepLink);
            mainIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            startActivity(mainIntent);
        } catch (Exception ignored) {
            try {
                Intent fallback = new Intent(this, MainActivity.class);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(fallback);
            } catch (Exception ignored2) {}
        }
    }

    private JSONObject copyUriToCache(ContentResolver resolver, Uri uri, File shareDir) {
        try {
            String mimeType = resolver.getType(uri);
            if (mimeType == null || mimeType.isEmpty()) {
                mimeType = "application/octet-stream";
            }

            String displayName = queryDisplayName(resolver, uri);
            if (displayName == null || displayName.trim().isEmpty()) {
                String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType);
                displayName = "shared-" + System.currentTimeMillis() + (ext != null ? "." + ext : "");
            }
            String safeName = displayName.replaceAll("[^a-zA-Z0-9._-]", "_");
            File dest = new File(shareDir, UUID.randomUUID().toString().substring(0, 8) + "-" + safeName);

            long totalBytes = 0;
            try (InputStream is = resolver.openInputStream(uri);
                 FileOutputStream fos = new FileOutputStream(dest)) {
                if (is == null) return null;
                byte[] buf = new byte[16384];
                int read;
                while ((read = is.read(buf)) != -1) {
                    fos.write(buf, 0, read);
                    totalBytes += read;
                }
            }

            JSONObject obj = new JSONObject();
            obj.put("name", displayName);
            obj.put("mimeType", mimeType);
            obj.put("path", dest.getAbsolutePath());
            obj.put("size", totalBytes);
            return obj;
        } catch (Exception e) {
            return null;
        }
    }

    private String queryDisplayName(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return cursor.getString(idx);
            }
        } catch (Exception ignored) {}
        return uri.getLastPathSegment();
    }

    private void pruneOldCacheFiles(File shareDir) {
        try {
            File[] files = shareDir.listFiles();
            if (files == null || files.length <= MAX_CACHED_FILES) return;
            long cutoff = System.currentTimeMillis() - (60L * 60L * 1000L);
            for (File f : files) {
                if (f.lastModified() < cutoff) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        } catch (Exception ignored) {}
    }

    @SuppressWarnings("deprecation")
    private <T> T getParcelableExtraCompat(Intent intent, String key, Class<T> clazz) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(key, clazz);
        }
        return clazz.cast(intent.getParcelableExtra(key));
    }

    @SuppressWarnings({"deprecation", "unchecked"})
    private <T extends Parcelable> ArrayList<T> getParcelableArrayListExtraCompat(Intent intent, String key, Class<T> clazz) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableArrayListExtra(key, clazz);
        }
        return intent.getParcelableArrayListExtra(key);
    }
}
