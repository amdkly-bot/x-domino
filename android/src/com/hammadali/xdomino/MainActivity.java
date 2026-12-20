package com.hammadali.xdomino;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputFilter;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.SocketFactory;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String ONLINE = "https://play.x-domino.com/";
    private static final int BACKGROUND = 0xff170d08;
    private static final int GOLD = 0xffffc24d;
    private static final int CREAM = 0xfff8e8c7;
    private final ExecutorService tasks = Executors.newFixedThreadPool(6);
    private WebView game;
    private DeviceEngine engine;
    private LanConnection lan;
    private BrowserLan browserLan;
    private String mode = "";
    private long navigation;
    private boolean updateCheckStarted;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        showGames();
        checkForAppUpdate();
    }

    @Override public void onBackPressed() {
        if ("hall".equals(mode)) {
            game.evaluateJavascript("window.boardBack?.()", handled -> {
                if ("hall".equals(mode) && !"true".equals(handled)) finish();
            });
        }
        else if ("offline-menu".equals(mode)) showMenu();
        else if ("hotspot-menu".equals(mode)) showOfflineMenu();
        else if ("domino-menu".equals(mode) || isBoardGame(mode)) showGames();
        else if (!mode.isEmpty()) goHome();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        closeGame();
        tasks.shutdownNow();
        super.onDestroy();
    }

    private LinearLayout menuScene(String title) {
        closeGame();
        LinearLayout outer = scene();
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        outer.addView(scroll, new LinearLayout.LayoutParams(-1, -1));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(24), dp(28), dp(24), dp(24));
        scroll.addView(content, new ScrollView.LayoutParams(-1, -1));
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.domino_icon);
        content.addView(icon, new LinearLayout.LayoutParams(dp(72), dp(72)));
        content.addView(label("إكس دومينو", 36, GOLD, true));
        content.addView(label("تصميم حماد & علي", 15, CREAM, false));
        if (!title.isEmpty()) content.addView(label(title, 23, CREAM, true));
        return content;
    }

    private boolean isBoardGame(String value) {
        return "chess".equals(value) || "regular".equals(value) || "mahbousa".equals(value);
    }

    private void showGames() {
        closeGame();
        mode = "hall";
        LinearLayout outer = scene();
        game = new WebView(this);
        game.setBackgroundColor(BACKGROUND);
        GameAssets.configure(game, true);
        clearCacheOnVersionChange(game);
        game.setWebViewClient(new GameAssets(this, false, selected -> {
            if (!"hall".equals(mode)) return;
            if ("domino".equals(selected)) showMenu();
            else if (isBoardGame(selected)) openGame(selected, null);
        }));
        outer.addView(game, new LinearLayout.LayoutParams(-1, -1));
        game.loadUrl(GameAssets.ORIGIN + "/?mode=hall");
    }

    private void showMenu() {
        LinearLayout content = menuScene("");
        mode = "domino-menu";
        addMenuButton(content, "Online", true, () -> openGame("online", null));
        addMenuButton(content, "Offline", false, this::showOfflineMenu);
        addMenuButton(content, "حسابي", false, () -> openGame("account", null));
        addMenuButton(content, "كل الألعاب", false, this::showGames);
    }

    private void showOfflineMenu() {
        LinearLayout content = menuScene("Offline");
        mode = "offline-menu";
        addMenuButton(content, "ضد الكمبيوتر", true, () -> openGame("solo", null));
        addMenuButton(content, "هوتسبوت", false, this::showHotspotMenu);
        addMenuButton(content, "رجوع", false, this::showMenu);
    }

    private void showHotspotMenu() {
        LinearLayout content = menuScene("هوتسبوت");
        mode = "hotspot-menu";
        addMenuButton(content, "استضف غرفة هوتسبوت", true, this::chooseHost);
        addMenuButton(content, "انضم لغرفة هوتسبوت", false, this::joinDialog);
        addMenuButton(content, "إحصائيات الهوتسبوت", false, this::showStats);
        addMenuButton(content, "رجوع", false, this::showOfflineMenu);
    }

    private void chooseHost() {
        if (Build.VERSION.SDK_INT < 34) {
            message("الاستضافة محتاجة أندرويد 14 أو أحدث. تقدر تنضم لغرفة من الموبايل ده.");
            return;
        }
        List<InetAddress> addresses = new ArrayList<>();
        try {
            for (NetworkInterface nic : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!nic.isUp() || nic.isLoopback() || nic.getName().matches("(?i)(rmnet|ccmni|tun|clat).*")) continue;
                for (InetAddress ip : Collections.list(nic.getInetAddresses())) {
                    if (ip instanceof Inet4Address && LanConnection.privateAddress(ip.getHostAddress())) {
                        if (nic.getName().matches("(?i)(ap|swlan|softap|wlan1|bridge|br0).*")) addresses.add(0, ip);
                        else addresses.add(ip);
                    }
                }
            }
        } catch (Exception unavailable) {
            message("تعذّر قراءة عنوان شبكة الموبايل.");
            return;
        }
        if (addresses.isEmpty()) {
            message("شغّل الهوت سبوت وخلّي صاحبك يتصل بيه، أو وصلوا لنفس شبكة الواي فاي.");
        } else if (addresses.size() == 1) {
            startHost(addresses.get(0));
        } else {
            String[] labels = addresses.stream().map(InetAddress::getHostAddress).toArray(String[]::new);
            new AlertDialog.Builder(this).setTitle("اختار عنوان شبكة الهوت سبوت")
                .setItems(labels, (dialog, which) -> startHost(addresses.get(which)))
                .setNegativeButton("رجوع", null).show();
        }
    }

    private void startHost(InetAddress address) {
        openGame("host", null);
        if (!"host".equals(mode)) return;
        final DeviceEngine localEngine = engine;
        final long page = navigation;
        tasks.execute(() -> {
            try {
                KeyStore store = KeyStore.getInstance("AndroidKeyStore");
                store.load(null);
                String alias = "xdomino-lan-host";
                if (!store.containsAlias(alias)) {
                    KeyPairGenerator pair = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore");
                    pair.initialize(new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
                        | KeyProperties.PURPOSE_DECRYPT).setKeySize(2048)
                        .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA384, KeyProperties.DIGEST_SHA512)
                        .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1, KeyProperties.SIGNATURE_PADDING_RSA_PSS)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_PKCS1).build());
                    pair.generateKeyPair();
                }
                KeyManagerFactory keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
                keys.init(store, null);
                SSLContext context = SSLContext.getInstance("TLS");
                context.init(keys.getKeyManagers(), null, null);
                final LanConnection[] listener = new LanConnection[1];
                LanConnection server = new LanConnection(context, (X509Certificate) store.getCertificate(alias), address,
                    envelope -> {
                        LanConnection active = listener[0];
                        String code = active == null ? null : active.roomCode();
                        if (code == null) return error(403, "استنى دعوة صاحب الغرفة.");
                        return localEngine.dispatch(validatedRequest(envelope, code));
                    });
                listener[0] = server;
                BrowserLan browser = null;
                try {
                    browser = new BrowserLan(address, () -> {
                        try (java.io.InputStream pageStream = getAssets().open("game.html")) {
                            java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
                            byte[] chunk = new byte[16384];
                            for (int length; (length = pageStream.read(chunk)) != -1; ) output.write(chunk, 0, length);
                            return new String(output.toByteArray(), java.nio.charset.StandardCharsets.UTF_8)
                                .replace("<script src=\"/android-client.js\"></script>", "")
                                .getBytes(java.nio.charset.StandardCharsets.UTF_8);
                        }
                    }, (path, range) -> GameAssets.openPublicAsset(this, path, range),
                       (input, code) -> localEngine.dispatch(validatedRequest(input, code)));
                } catch (java.io.IOException unavailable) {
                    server.close();
                    throw unavailable;
                }
                final BrowserLan hostedBrowser = browser;
                runOnUiThread(() -> {
                    if (navigation == page && !isFinishing()) {
                        lan = server;
                        browserLan = hostedBrowser;
                    } else {
                        server.close();
                        hostedBrowser.close();
                    }
                });
            } catch (Exception unavailable) {
                runOnUiThread(() -> {
                    if (navigation != page || isFinishing()) return;
                    showMenu();
                    message("مش قادر أفتح الاستضافة على العنوان ده. اتأكد إن الهوت سبوت شغّال وجرّب تاني.");
                });
            }
        });
    }

    private void joinDialog() {
        EditText invitation = new EditText(this);
        invitation.setHint("الصق الدعوة اللي صاحب الغرفة بعتها");
        invitation.setGravity(Gravity.START | Gravity.TOP);
        invitation.setFilters(new InputFilter[]{new InputFilter.LengthFilter(256)});
        invitation.setSelectAllOnFocus(true);
        LinearLayout field = new LinearLayout(this);
        field.setPadding(dp(20), dp(4), dp(20), dp(4));
        field.addView(invitation, new LinearLayout.LayoutParams(-1, dp(90)));
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle("دعوة الهوت سبوت")
            .setMessage("اتصل بشبكة صاحب الغرفة، وبعدها الصق نص الدعوة بالكامل.")
            .setView(field).setNegativeButton("إلغاء", null).setPositiveButton("انضمام", null).create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            try {
                LanConnection.Invitation invite = LanConnection.Invitation.parse(invitation.getText().toString());
                wifiSockets();
                dialog.dismiss();
                openGame("join", invite);
            } catch (IllegalArgumentException invalid) {
                invitation.setError("انسخ دعوة إكس دومينو كاملة من صاحب الغرفة.");
            } catch (IllegalStateException disconnected) {
                invitation.setError("وصل الموبايل بشبكة الهوت سبوت الأول.");
            }
        }));
        dialog.show();
    }

    private SocketFactory wifiSockets() {
        ConnectivityManager manager = getSystemService(ConnectivityManager.class);
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities capabilities = manager.getNetworkCapabilities(network);
            if (capabilities != null && capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return network.getSocketFactory();
        }
        throw new IllegalStateException("Wi-Fi connection required");
    }

    private void openGame(String selected, LanConnection.Invitation invite) {
        closeGame();
        mode = selected;
        if ("host".equals(mode)) {
            try {
                engine = new DeviceEngine(this);
            } catch (Exception unavailable) {
                showMenu();
                message("تعذّر تجهيز غرفة الهوت سبوت على الموبايل ده.");
                return;
            }
        }
        LinearLayout outer = scene();
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setPadding(dp(8), dp(2), dp(8), dp(2));
        toolbar.addView(button("القائمة", false, this::goHome), new LinearLayout.LayoutParams(0, dp(44), 1));
        if ("host".equals(mode)) {
            toolbar.addView(button("مشاركة دعوة الهوت سبوت", true, this::shareRoom), new LinearLayout.LayoutParams(0, dp(44), 2));
        } else {
            String title = "account".equals(mode) ? "حسابي" : "online".equals(mode) ? "Online" : "solo".equals(mode) ? "ضد الكمبيوتر" : "هوتسبوت";
            toolbar.addView(label(title, 16, GOLD, true), new LinearLayout.LayoutParams(0, dp(44), 2));
        }
        if (!isBoardGame(mode)) outer.addView(toolbar, new LinearLayout.LayoutParams(-1, -2));
        game = new WebView(this);
        game.setBackgroundColor(BACKGROUND);
        game.setKeepScreenOn("host".equals(mode));
        GameAssets.configure(game, true);
        game.getSettings().setMediaPlaybackRequiresUserGesture(false);
        outer.addView(game, new LinearLayout.LayoutParams(-1, 0, 1));
        if ("online".equals(mode) || "account".equals(mode) || isBoardGame(mode)) {
            GameAssets.markOnlineApp(game);
            game.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    if ("https".equals(uri.getScheme()) && Uri.parse(ONLINE).getHost().equals(uri.getHost()) && uri.getPort() == -1) return false;
                    if (request.isForMainFrame() && request.hasGesture() && "https".equals(uri.getScheme())) {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (RuntimeException noBrowser) { message("تعذّر فتح الرابط."); }
                    }
                    return true;
                }
                @Override public void onPageFinished(WebView view, String url) {
                    if (Uri.parse(ONLINE).getHost().equals(Uri.parse(url).getHost())) {
                        view.evaluateJavascript("window.AndroidApp = true;document.getElementById('install-app-btn')?.setAttribute('hidden','');document.getElementById('club-install-btn')?.setAttribute('hidden','')", null);
                    }
                }
            });
            game.loadUrl(ONLINE + (isBoardGame(mode) ? "?board=" : "?section=") + mode);
        } else {
            game.setWebViewClient(new GameAssets(this, false));
            game.addJavascriptInterface(new GameBridge(game, engine, invite), "AndroidGame");
            if (engine != null) engine.attachTo(outer);
            game.loadUrl(GameAssets.ORIGIN + "/?mode=" + mode + (invite == null ? "" : "&room=" + invite.code));
        }
    }

    private void shareRoom() {
        if (lan == null) {
            message("الاستضافة بتتجهز. جرّب بعد لحظة.");
            return;
        }
        final LanConnection current = lan;
        game.evaluateJavascript("new URL(location.href).searchParams.get('room')", code -> {
            if (current != lan || code == null || !code.matches("\"[A-HJ-NP-Z2-9]{8}\"")) {
                message("اعمل غرفة هوت سبوت الأول من جوّه اللعبة.");
                return;
            }
            String roomCode = code.substring(1, code.length() - 1);
            current.invitation(roomCode);
            if (browserLan == null) return;
            String invite = browserLan.invitation(roomCode);
            new AlertDialog.Builder(this).setTitle("دعوة الهوت سبوت")
                .setMessage("خلّي أصحابك يتصلوا بنفس الهوت سبوت ويفتحوا الرابط في المتصفح.")
                .setNeutralButton("إغلاق", null)
                .setNegativeButton("انسخ الدعوة", (dialog, which) -> {
                    getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("إكس دومينو", invite));
                    message("اتنسخت دعوة الهوت سبوت.");
                })
                .setPositiveButton("شارك الدعوة", (dialog, which) -> startActivity(Intent.createChooser(
                    new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, invite), "شارك الدعوة")))
                .show();
        });
    }

    private void goHome() {
        if ("host".equals(mode)) {
            new AlertDialog.Builder(this).setTitle("تنهي الاستضافة؟")
                .setMessage("لما ترجع للقائمة، غرفة الهوت سبوت هتقفل لكل اللاعبين.")
                .setPositiveButton("إنهاء الاستضافة", (dialog, which) -> showMenu())
                .setNegativeButton("كمّل اللعب", null).show();
        } else showMenu();
    }

    private void closeGame() {
        navigation++;
        mode = "";
        if (lan != null) { lan.close(); lan = null; }
        if (browserLan != null) { browserLan.close(); browserLan = null; }
        if (game != null) {
            if (game.getParent() instanceof LinearLayout) ((LinearLayout) game.getParent()).removeView(game);
            game.destroy();
            game = null;
        }
        if (engine != null) { engine.close(); engine = null; }
    }

    private static String validatedRequest(String input, String roomCode) throws JSONException {
        JSONObject request = new JSONObject(input);
        String method = request.getString("method");
        String path = request.getString("path");
        if (!"GET".equals(method) && !"POST".equals(method)) throw new JSONException("Unsupported request");
        if (!path.matches("/api/rooms(?:/[A-HJ-NP-Z2-9]{8})?(?:\\?(?:since=[0-9]+|turnVersion=[0-9]+|(?:pending|invite|resume)=1)(?:&(?:since=[0-9]+|turnVersion=[0-9]+|(?:pending|invite|resume)=1))*)?")) {
            throw new JSONException("Invalid room path");
        }
        if (roomCode != null && !path.split("\\?", 2)[0].equals("/api/rooms/" + roomCode)) {
            throw new JSONException("Room outside this invitation");
        }
        return input;
    }

    final class GameBridge {
        private final WebView client;
        private final DeviceEngine local;
        private final LanConnection.Invitation invite;
        GameBridge(WebView client, DeviceEngine local, LanConnection.Invitation invite) {
            this.client = client;
            this.local = local;
            this.invite = invite;
        }

        @JavascriptInterface public void startHotspot() { runOnUiThread(() -> { if (game == client) chooseHost(); }); }

        @JavascriptInterface public void request(String id, String envelope) {
            if (!id.matches("[0-9]{1,12}") || envelope.length() > 8192 || tasks.isShutdown()) return;
            tasks.execute(() -> {
                int status;
                String body;
                try {
                    String request = validatedRequest(envelope, invite == null ? null : invite.code);
                    JSONObject response = new JSONObject(invite != null ? invite.request(request, wifiSockets())
                        : local != null ? local.dispatch(request) : error(404, "اختار من قائمة اللعبة."));
                    status = response.getInt("status");
                    body = response.optString("body");
                    if (status < 200 || status > 599) throw new JSONException("Invalid response");
                    if (status == 200) saveLanResult(body);
                } catch (Exception unreachable) {
                    status = 503;
                    body = "{\"error\":\"الاتصال بالغرفة مش متاح. اتأكد إنكم على نفس الشبكة وإن المضيف فاتح اللعبة.\"}";
                }
                final String call = "window.receiveDomino(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(body) + ")";
                runOnUiThread(() -> { if (game == client) client.evaluateJavascript(call, null); });
            });
        }
    }

    private static String error(int status, String message) throws JSONException {
        return new JSONObject().put("status", status).put("body", new JSONObject().put("error", message).toString()).toString();
    }

    private void saveLanResult(String body) throws JSONException {
        JSONObject result = new JSONObject(body);
        JSONObject gameState = result.optJSONObject("engineState");
        if (gameState == null || !gameState.optBoolean("matchOver") || result.optBoolean("spectator")) return;
        JSONArray seats = result.getJSONArray("seats");
        int humans = 0;
        for (int i = 0; i < seats.length(); i++) if (!seats.getJSONObject(i).optBoolean("isBot")) humans++;
        if (humans < 2) return;
        JSONArray scores = gameState.getJSONArray("scores");
        int own = scores.getInt(result.getInt("mySeat"));
        boolean won = true;
        for (int i = 0; i < scores.length(); i++) if (scores.getInt(i) < own) won = false;
        String match = result.getString("roomCode") + ":" + result.getString("roundKey");
        lanStats().edit().putBoolean(match, won).apply();
    }

    private SharedPreferences lanStats() { return getSharedPreferences("lan-matches", MODE_PRIVATE); }

    private void showStats() {
        java.util.Map<String, ?> results = lanStats().getAll();
        int matches = results.size();
        long wins = results.values().stream().filter(Boolean.TRUE::equals).count();
        new AlertDialog.Builder(this).setTitle("إحصائيات الهوت سبوت")
            .setMessage(matches == 0 ? "مفيش ماتشات هوت سبوت مكتملة على الجهاز ده."
                : matches + " عشرة مكتملة\n" + wins + " فوز\n" + Math.round(wins * 100.0 / matches) + "% نسبة الفوز")
            .setPositiveButton("رجوع", null).show();
    }

    private LinearLayout scene() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BACKGROUND);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            view.setPadding(safe.left, safe.top, safe.right, Math.max(safe.bottom, insets.getInsets(WindowInsets.Type.ime()).bottom));
            return insets;
        });
        setContentView(root);
        root.requestApplyInsets();
        return root;
    }

    private TextView label(String text, int size, int tint, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(tint);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    private Button button(String title, boolean primary, Runnable action) {
        Button view = new Button(this);
        view.setText(title);
        view.setTextColor(primary ? 0xff301806 : CREAM);
        view.setTextSize(15);
        view.setAllCaps(false);
        view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(primary ? GOLD : 0xff312016);
        shape.setCornerRadius(dp(12));
        view.setBackground(shape);
        view.setOnClickListener(ignored -> action.run());
        return view;
    }

    private void addMenuButton(LinearLayout menu, String title, boolean primary, Runnable action) {
        int width = Math.min(dp(400), getResources().getDisplayMetrics().widthPixels - dp(48));
        LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(width, dp(50));
        size.topMargin = dp(10);
        menu.addView(button(title, primary, action), size);
    }

    private void message(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }
    private int dp(int pixels) { return Math.round(pixels * getResources().getDisplayMetrics().density); }

    private void clearCacheOnVersionChange(WebView web) {
        try {
            long currentCode = getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
            SharedPreferences prefs = getSharedPreferences("app-updates", MODE_PRIVATE);
            if (prefs.getLong("cachedVersionCode", 0) != currentCode) {
                web.clearCache(true);
                prefs.edit().putLong("cachedVersionCode", currentCode).apply();
            }
        } catch (Exception ignored) {}
    }

    private void checkForAppUpdate() {
        if (updateCheckStarted || tasks.isShutdown()) return;
        updateCheckStarted = true;
        tasks.execute(() -> {
            HttpURLConnection connection = null;
            try {
                long currentCode = getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
                SharedPreferences prefs = getSharedPreferences("app-updates", MODE_PRIVATE);
                long dismissedCode = prefs.getLong("dismissedCode", 0);
                connection = (HttpURLConnection) new URL(ONLINE + "api/version").openConnection();
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(4000);
                connection.setReadTimeout(4000);
                connection.setUseCaches(false);
                connection.setInstanceFollowRedirects(false);
                if (connection.getResponseCode() != 200) return;
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                try (InputStream input = connection.getInputStream()) {
                    byte[] buffer = new byte[1024];
                    int total = 0;
                    for (int count; (count = input.read(buffer)) != -1; ) {
                        total += count;
                        if (total > 4096) return;
                        output.write(buffer, 0, count);
                    }
                }
                JSONObject info = new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
                JSONObject androidInfo = info.optJSONObject("android");
                if (androidInfo == null) return;
                long remoteCode = androidInfo.optLong("versionCode", 0);
                if (remoteCode <= currentCode || remoteCode <= dismissedCode) return;
                String remoteName = androidInfo.optString("versionName", String.valueOf(remoteCode));
                String rawUrl = androidInfo.optString("url", "");
                String downloadUrl = rawUrl.matches("^/assets/X-Domino-[\\w.-]+\\.apk$")
                    ? ONLINE.substring(0, ONLINE.length() - 1) + rawUrl
                    : ONLINE;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    if (!"hall".equals(mode) && !mode.endsWith("-menu")) return;
                    new AlertDialog.Builder(this)
                        .setTitle("تحديث جديد متاح (" + remoteName + ")")
                        .setMessage("فيه نسخة أحدث من إكس دومينو متاحة للتحميل على الموقع الرسمي.")
                        .setNegativeButton("لاحقاً", (dialog, which) -> prefs.edit().putLong("dismissedCode", remoteCode).apply())
                        .setPositiveButton("تحميل التحديث", (dialog, which) -> {
                            try {
                                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(downloadUrl)));
                            } catch (RuntimeException noBrowser) {
                                message("تعذّر فتح رابط التحميل.");
                            }
                        })
                        .show();
                });
            } catch (Exception offlineOrUnavailable) {
                // Keep launch silent when offline or when version info is unreachable.
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }
}
