package com.hammadali.xdomino;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class GameAssets extends WebViewClient {
    static final String HOST = "appassets.androidplatform.net";
    static final String ORIGIN = "https://" + HOST;
    private static final Pattern PUBLIC_ASSET = Pattern.compile("/assets/[a-zA-Z0-9._-]+\\.[a-f0-9]{20}\\.(js|css|jpg|png|svg|mp4)");
    private static final Pattern BYTE_RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)");
    private final Context context;
    private final boolean engine;
    private final java.util.function.Consumer<String> gameSelection;

    GameAssets(Context context, boolean engine) {
        this(context, engine, null);
    }

    GameAssets(Context context, boolean engine, java.util.function.Consumer<String> gameSelection) {
        this.context = context;
        this.engine = engine;
        this.gameSelection = gameSelection;
    }

    static void configure(WebView web, boolean savePreferences) {
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(savePreferences);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setSupportMultipleWindows(false);
        web.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    }

    static void markOnlineApp(WebView web) {
        web.getSettings().setUserAgentString(web.getSettings().getUserAgentString() + " XDominoAndroid/1");
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (gameSelection != null && request.isForMainFrame() && isLocal(url) && "/".equals(url.getPath())) {
            String game = url.getQueryParameter("play");
            if ("domino".equals(game) || "chess".equals(game) || "regular".equals(game) || "mahbousa".equals(game)) {
                view.post(() -> gameSelection.accept(game));
                return true;
            }
        }
        return !isLocal(url) || !(engine ? "/android-host.html".equals(url.getPath()) : "/".equals(url.getPath()));
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!isLocal(url) || !"GET".equals(request.getMethod())) return missing();
        String path = url.getPath();
        String asset;
        String mime;
        if (!engine && "/".equals(path)) {
            asset = "game.html";
            mime = "text/html";
        } else if (engine && "/android-host.html".equals(path)) {
            asset = "android-host.html";
            mime = "text/html";
        } else if (engine && ("/android-host.js".equals(path) || "/engine.js".equals(path))
            || !engine && "/android-client.js".equals(path)) {
            asset = path.substring(1);
            mime = "application/javascript";
        } else if (!engine && publicMime(path) != null) {
            try {
                PublicAsset resource = openPublicAsset(context, path, request.getRequestHeaders().get("Range"));
                return new WebResourceResponse(resource.mime, encoding(resource.mime), resource.status, resource.reason(),
                    resource.headers, new ByteArrayInputStream(resource.bytes));
            } catch (IOException absent) {
                return missing();
            }
        } else {
            return missing();
        }
        String policy = engine ? "default-src 'none'; script-src 'self'; frame-ancestors 'none'"
            : "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
                + "img-src 'self' data:; media-src 'self' data:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'";
        try {
            return new WebResourceResponse(mime, encoding(mime), 200, "OK",
                Collections.singletonMap("Content-Security-Policy", policy), context.getAssets().open(asset));
        } catch (IOException absent) {
            return missing();
        }
    }

    private static String encoding(String mime) {
        return mime.startsWith("video/") || (mime.startsWith("image/") && !mime.equals("image/svg+xml")) ? null : "UTF-8";
    }

    static String publicMime(String path) {
        if ("/app.webmanifest".equals(path)) return "application/manifest+json";
        if (path == null) return null;
        Matcher match = PUBLIC_ASSET.matcher(path);
        if (!match.matches()) return null;
        switch (match.group(1)) {
            case "js": return "application/javascript";
            case "css": return "text/css";
            case "jpg": return "image/jpeg";
            case "png": return "image/png";
            case "svg": return "image/svg+xml";
            case "mp4": return "video/mp4";
            default: return null;
        }
    }

    static PublicAsset openPublicAsset(Context context, String path, String range) throws IOException {
        String mime = publicMime(path);
        if (mime == null) throw new IOException("Unknown public asset");
        try (InputStream stream = context.getAssets().open(path.substring(1));
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[16384];
            for (int count; (count = stream.read(chunk)) != -1; ) output.write(chunk, 0, count);
            return new PublicAsset(mime, output.toByteArray(), path.startsWith("/assets/"), range);
        }
    }

    static final class PublicAsset {
        final String mime;
        final byte[] bytes;
        final int status;
        final Map<String, String> headers = new LinkedHashMap<>();

        PublicAsset(String mime, byte[] source, boolean immutable, String range) {
            this.mime = mime;
            headers.put("Cache-Control", immutable ? "public, max-age=31536000, immutable" : "no-cache");
            headers.put("X-Content-Type-Options", "nosniff");
            if (mime.equals("video/mp4")) headers.put("Accept-Ranges", "bytes");
            Matcher parsed = BYTE_RANGE.matcher(range == null ? "" : range);
            if (!mime.equals("video/mp4") || !parsed.matches() || (parsed.group(1).isEmpty() && parsed.group(2).isEmpty())) {
                bytes = source;
                status = 200;
                return;
            }
            int total = source.length;
            long start = parsed.group(1).isEmpty() ? Math.max(0, total - parseByte(parsed.group(2))) : parseByte(parsed.group(1));
            long end = parsed.group(1).isEmpty() || parsed.group(2).isEmpty() ? total - 1
                : Math.min(total - 1, parseByte(parsed.group(2)));
            if (start > end) {
                status = 416;
                bytes = new byte[0];
                headers.put("Content-Range", "bytes */" + total);
            } else {
                status = 206;
                bytes = Arrays.copyOfRange(source, (int) start, (int) end + 1);
                headers.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
            }
        }

        String reason() { return status == 206 ? "Partial Content" : status == 416 ? "Range Not Satisfiable" : "OK"; }

        private static long parseByte(String value) {
            try { return Long.parseLong(value); }
            catch (NumberFormatException huge) { return Long.MAX_VALUE; }
        }
    }

    private static boolean isLocal(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getHost()) && url.getPort() == -1;
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Collections.emptyMap(),
            new ByteArrayInputStream(new byte[0]));
    }
}
