package com.hammadali.xdomino;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** Serves only the offline game shell and the invited room on the private network. */
final class BrowserLan implements AutoCloseable {
    interface Page { byte[] html() throws IOException; }
    interface Assets { GameAssets.PublicAsset load(String path, String range) throws IOException; }
    interface Room { String dispatch(String envelope, String code) throws Exception; }

    private final ServerSocket server = new ServerSocket();
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(
        0, 8, 5, TimeUnit.SECONDS, new SynchronousQueue<>());
    private final String token;
    private final String address;
    private volatile String roomCode;

    BrowserLan(InetAddress ip, Page page, Assets assets, Room room) throws IOException {
        address = ip.getHostAddress();
        if (!LanConnection.privateAddress(address)) {
            server.close();
            throw new IOException("Private network required");
        }
        byte[] secret = new byte[24];
        new SecureRandom().nextBytes(secret);
        StringBuilder hex = new StringBuilder();
        for (byte value : secret) hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        token = hex.toString();
        try { server.bind(new InetSocketAddress(ip, 0), 16); }
        catch (IOException error) { server.close(); throw error; }
        Thread listener = new Thread(() -> accept(page, assets, room), "Domino browser LAN");
        listener.setDaemon(true);
        listener.start();
    }

    String invitation(String code) {
        roomCode = code;
        return "http://" + authority() + "/?room=" + code + "#lan=" + token;
    }

    private String authority() { return address + ":" + server.getLocalPort(); }

    private void accept(Page page, Assets assets, Room room) {
        while (!server.isClosed()) {
            try {
                Socket peer = server.accept();
                try { workers.execute(() -> serve(peer, page, assets, room)); }
                catch (RejectedExecutionException busy) { peer.close(); }
            } catch (IOException closed) { return; }
        }
    }

    private void serve(Socket peer, Page page, Assets assets, Room room) {
        try (Socket socket = peer) {
            socket.setSoTimeout(5000);
            BufferedInputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            String[] request = line(in).split(" ", -1);
            if (request.length != 3 || !request[2].startsWith("HTTP/1.")) return;
            Map<String, String> headers = new LinkedHashMap<>();
            for (int i = 0; ; i++) {
                String header = line(in);
                if (header.isEmpty()) break;
                int colon = header.indexOf(':');
                if (i >= 32 || colon < 1) return;
                if (headers.put(header.substring(0, colon).toLowerCase(Locale.ROOT),
                    header.substring(colon + 1).trim()) != null) return;
            }
            if (!authority().equals(headers.get("host")) || headers.containsKey("transfer-encoding")) return;
            String origin = headers.get("origin");
            if (origin != null && !origin.equals("http://" + authority())) return;
            String method = request[0], path = request[1];
            String pathname = path.split("[?]", 2)[0];
            if (method.equals("GET") && pathname.equals("/")) {
                reply(out, 200, "text/html", page.html());
                return;
            }
            if (method.equals("GET") && GameAssets.publicMime(pathname) != null) {
                try {
                    GameAssets.PublicAsset resource = assets.load(pathname, headers.get("range"));
                    reply(out, resource.status, resource.mime, resource.bytes, resource.headers);
                } catch (IOException absent) {
                    reply(out, 404, "text/plain", new byte[0]);
                }
                return;
            }
            String key = headers.get("x-domino-lan");
            String code = roomCode;
            if (code == null || key == null || !MessageDigest.isEqual(bytes(token), bytes(key))) {
                reply(out, 403, "application/json", bytes("{\"error\":\"Use the invitation link\"}"));
                return;
            }
            if (!path.split("[?]", 2)[0].equals("/api/rooms/" + code)) {
                reply(out, 404, "application/json", bytes("{}"));
                return;
            }
            int length = Integer.parseInt(headers.getOrDefault("content-length", "0"));
            if (length < 0 || length > 4096 || (!method.equals("POST") && length != 0)) return;
            byte[] body = new byte[length];
            for (int offset = 0; offset < length; ) {
                int count = in.read(body, offset, length - offset);
                if (count < 0) return;
                offset += count;
            }
            JSONObject apiHeaders = new JSONObject();
            apiHeaders.put("X-Player-Key", headers.get("x-player-key"));
            if (method.equals("POST")) apiHeaders.put("Content-Type", "application/json");
            JSONObject envelope = new JSONObject().put("method", method).put("path", path)
                .put("headers", apiHeaders).put("body", method.equals("POST")
                    ? new String(body, StandardCharsets.UTF_8) : JSONObject.NULL);
            JSONObject response = new JSONObject(room.dispatch(envelope.toString(), code));
            int status = response.getInt("status");
            if (status < 200 || status > 599) return;
            reply(out, status, "application/json", status == 204 ? new byte[0] : bytes(response.optString("body")));
        } catch (Exception ignored) {
            // The browser retries its normal room poll if the request was interrupted.
        }
    }

    private static String line(BufferedInputStream in) throws IOException {
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        for (int character; (character = in.read()) >= 0 && text.size() < 2048; ) {
            if (character == 13) {
                if (in.read() != 10) throw new IOException("Invalid line ending");
                return new String(text.toByteArray(), StandardCharsets.US_ASCII);
            }
            if (character < 32 && character != 9) break;
            text.write(character);
        }
        throw new IOException("Invalid HTTP line");
    }

    private static void reply(OutputStream out, int status, String type, byte[] content) throws IOException {
        reply(out, status, type + "; charset=utf-8", content, java.util.Collections.emptyMap());
    }

    private static void reply(OutputStream out, int status, String type, byte[] content, Map<String, String> headers) throws IOException {
        StringBuilder metadata = new StringBuilder();
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            metadata.append(entry.getKey()).append(": ").append(entry.getValue()).append("\r\n");
        }
        if (!headers.containsKey("Cache-Control")) metadata.append("Cache-Control: no-store\r\n");
        out.write(bytes("HTTP/1.1 " + status + " Response\r\n"
            + "Content-Length: " + content.length + "\r\nContent-Type: " + type + "\r\n"
            + "Connection: close\r\nReferrer-Policy: no-referrer\r\n" + metadata
            + "Content-Security-Policy: default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
            + "connect-src 'self'; img-src data: 'self'; media-src 'self' data:; manifest-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'\r\n\r\n"));
        out.write(content);
    }

    private static byte[] bytes(String value) { return value.getBytes(StandardCharsets.UTF_8); }

    @Override public void close() {
        try { server.close(); } catch (IOException ignored) {}
        workers.shutdownNow();
    }
}
