package com.hammadali.xdomino;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

final class GameAssets extends WebViewClient {
    static final String HOST = "appassets.androidplatform.net";
    static final String ORIGIN = "https://" + HOST;
    private final Context context;
    private final boolean engine;

    GameAssets(Context context, boolean engine) {
        this.context = context;
        this.engine = engine;
    }

    static void configure(WebView web, boolean savePreferences) {
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(savePreferences);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setSupportMultipleWindows(false);
        web.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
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
        } else if (!engine && path != null && path.matches("/app-icon-(180|192|512)\\.png")) {
            asset = path.substring(1);
            mime = "image/png";
        } else if (!engine && "/app.webmanifest".equals(path)) {
            asset = "app.webmanifest";
            mime = "application/manifest+json";
        } else {
            return missing();
        }
        String policy = engine ? "default-src 'none'; script-src 'self'; frame-ancestors 'none'"
            : "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; "
                + "img-src 'self' data:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'";
        try {
            return new WebResourceResponse(mime, mime.equals("image/png") ? null : "UTF-8", 200, "OK",
                Collections.singletonMap("Content-Security-Policy", policy), context.getAssets().open(asset));
        } catch (IOException absent) {
            return missing();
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
