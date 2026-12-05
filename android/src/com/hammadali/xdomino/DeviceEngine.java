package com.hammadali.xdomino;

import android.app.Activity;
import android.database.Cursor;
import android.database.sqlite.SQLiteCursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteProgram;
import android.database.sqlite.SQLiteStatement;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class DeviceEngine implements AutoCloseable {
    private final Activity activity;
    private final SQLiteDatabase db;
    private final WebView javascript;
    private final CompletableFuture<Void> ready = new CompletableFuture<>();
    private final ConcurrentHashMap<String, CompletableFuture<String>> pending = new ConcurrentHashMap<>();
    private volatile boolean closed;

    DeviceEngine(Activity activity) throws IOException, JSONException {
        this.activity = activity;
        JSONArray schema;
        try (InputStream sql = activity.getAssets().open("schema.json")) {
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            byte[] chunk = new byte[4096];
            for (int count; (count = sql.read(chunk)) != -1;) data.write(chunk, 0, count);
            schema = new JSONArray(new String(data.toByteArray(), StandardCharsets.UTF_8));
        }
        db = SQLiteDatabase.create(null);
        try {
            db.setForeignKeyConstraintsEnabled(true);
            for (int i = 0; i < schema.length(); i++) db.execSQL(schema.getString(i));
        } catch (RuntimeException | JSONException badSchema) {
            db.close();
            throw badSchema;
        }
        javascript = new WebView(activity);
        javascript.setAlpha(0);
        javascript.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        GameAssets.configure(javascript, false);
        javascript.setWebViewClient(new GameAssets(activity, true));
        javascript.addJavascriptInterface(new DatabaseBridge(), "AndroidDatabase");
        javascript.loadUrl(GameAssets.ORIGIN + "/android-host.html");
    }

    void attachTo(ViewGroup parent) {
        parent.addView(javascript, new ViewGroup.LayoutParams(1, 1));
    }

    String dispatch(String envelope) throws Exception {
        ready.get(6000, TimeUnit.MILLISECONDS);
        if (closed) throw new IOException("Room closed");
        String id = UUID.randomUUID().toString();
        CompletableFuture<String> result = new CompletableFuture<>();
        pending.put(id, result);
        try {
            activity.runOnUiThread(() -> {
                if (!closed) {
                    javascript.evaluateJavascript("window.dispatchDomino(" + JSONObject.quote(id)
                        + "," + JSONObject.quote(envelope) + ")", null);
                }
            });
            return result.get(6000, TimeUnit.MILLISECONDS);
        } finally {
            pending.remove(id);
        }
    }

    @Override public void close() {
        closed = true;
        IOException stopped = new IOException("Room closed");
        ready.completeExceptionally(stopped);
        for (CompletableFuture<String> job : pending.values()) job.completeExceptionally(stopped);
        if (javascript.getParent() instanceof ViewGroup) {
            ((ViewGroup) javascript.getParent()).removeView(javascript);
        }
        javascript.destroy();
        synchronized (db) { db.close(); }
    }

    final class DatabaseBridge {
        @JavascriptInterface public void ready() {
            ready.complete(null);
        }

        @JavascriptInterface public void reply(String id, String result) {
            CompletableFuture<String> operation = pending.get(id);
            if (operation != null) operation.complete(result);
        }

        @JavascriptInterface public String execute(String encoded, boolean batch) {
            synchronized (db) {
                if (closed) return "{\"error\":\"Room closed\"}";
                try {
                    JSONArray statements = new JSONArray(encoded);
                    JSONArray results = new JSONArray();
                    if (batch) db.beginTransaction();
                    try {
                        for (int i = 0; i < statements.length(); i++) results.put(executeStatement(statements.getJSONObject(i)));
                        if (batch) db.setTransactionSuccessful();
                    } finally {
                        if (batch) db.endTransaction();
                    }
                    return new JSONObject().put("results", results).toString();
                } catch (RuntimeException | JSONException unavailable) {
                    return "{\"error\":\"Local database operation failed\"}";
                }
            }
        }
    }

    private JSONObject executeStatement(JSONObject command) throws JSONException {
        String sql = command.getString("sql");
        JSONArray args = command.getJSONArray("args");
        if ("run".equals(command.getString("kind"))) {
            try (SQLiteStatement statement = db.compileStatement(sql)) {
                bind(statement, args);
                return new JSONObject().put("meta", new JSONObject().put("changes", statement.executeUpdateDelete()));
            }
        }

        JSONArray rows = new JSONArray();
        try (Cursor cursor = db.rawQueryWithFactory((database, driver, table, query) -> {
            bind(query, args);
            return new SQLiteCursor(driver, table, query);
        }, sql, new String[0], null)) {
            String[] columns = cursor.getColumnNames();
            while (cursor.moveToNext()) {
                JSONObject row = new JSONObject();
                for (int i = 0; i < columns.length; i++) {
                    Object value;
                    switch (cursor.getType(i)) {
                        case Cursor.FIELD_TYPE_NULL: value = JSONObject.NULL; break;
                        case Cursor.FIELD_TYPE_INTEGER: value = cursor.getLong(i); break;
                        case Cursor.FIELD_TYPE_FLOAT: value = cursor.getDouble(i); break;
                        default: value = cursor.getString(i); break;
                    }
                    row.put(columns[i], value);
                }
                rows.put(row);
            }
        }
        return new JSONObject().put("results", rows);
    }

    private static void bind(SQLiteProgram statement, JSONArray args) {
        for (int i = 0; i < args.length(); i++) {
            int parameter = i + 1;
            Object value = args.opt(i);
            if (value == null || value == JSONObject.NULL) statement.bindNull(parameter);
            else if (value instanceof Double || value instanceof Float) statement.bindDouble(parameter, ((Number) value).doubleValue());
            else if (value instanceof Number) statement.bindLong(parameter, ((Number) value).longValue());
            else statement.bindString(parameter, value.toString());
        }
    }
}
