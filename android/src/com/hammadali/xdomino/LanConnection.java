package com.hammadali.xdomino;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import javax.net.SocketFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLServerSocket;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

final class LanConnection implements AutoCloseable {
    interface Dispatcher {
        String dispatch(String envelope) throws Exception;
    }

    private static final int REQUEST_LIMIT = 8192;
    private static final int RESPONSE_LIMIT = 256 * 1024;
    private static final int TIMEOUT = 7500;
    private final SSLServerSocket server;
    private final ThreadPoolExecutor clients = new ThreadPoolExecutor(
        0, 8, 10, TimeUnit.SECONDS, new SynchronousQueue<>());
    private final String pin;
    private final String admission;
    private volatile String roomCode;

    LanConnection(SSLContext context, X509Certificate certificate, InetAddress address, Dispatcher dispatcher)
        throws Exception {
        if (!privateAddress(address.getHostAddress())) throw new IOException("Private IPv4 address required");
        pin = fingerprint(certificate);
        byte[] random = new byte[24];
        new SecureRandom().nextBytes(random);
        admission = hex(random);
        server = (SSLServerSocket) context.getServerSocketFactory().createServerSocket();
        try {
            server.setEnabledProtocols(protocols(server.getSupportedProtocols()));
            server.bind(new InetSocketAddress(address, 0), 16);
        } catch (IOException | RuntimeException error) {
            server.close();
            throw error;
        }
        Thread acceptor = new Thread(() -> accept(dispatcher), "Domino LAN");
        acceptor.setDaemon(true);
        acceptor.start();
    }

    String invitation(String code) {
        if (!code.matches("[A-HJ-NP-Z2-9]{8}")) throw new IllegalArgumentException("Room code required");
        roomCode = code;
        return "XDOMINO1 " + server.getInetAddress().getHostAddress() + ":" + server.getLocalPort()
            + " " + code + " " + pin + " " + admission;
    }

    String roomCode() {
        return roomCode;
    }

    private void accept(Dispatcher dispatcher) {
        while (!server.isClosed()) {
            try {
                Socket candidate = server.accept();
                try {
                    clients.execute(() -> serve(candidate, dispatcher));
                } catch (RejectedExecutionException full) {
                    candidate.close();
                }
            } catch (IOException stopped) {
                break;
            }
        }
    }

    private void serve(Socket connection, Dispatcher dispatcher) {
        try (Socket socket = connection) {
            socket.setSoTimeout(TIMEOUT);
            DataInputStream in = new DataInputStream(socket.getInputStream());
            if (!MessageDigest.isEqual(admission.getBytes(StandardCharsets.US_ASCII), read(in, 64))) return;
            String envelope = new String(read(in, REQUEST_LIMIT), StandardCharsets.UTF_8);
            write(new DataOutputStream(socket.getOutputStream()), dispatcher.dispatch(envelope), RESPONSE_LIMIT);
        } catch (Exception unreachable) {
            // The player's network request will time out or retry on the next poll.
        }
    }

    @Override public void close() {
        try {
            server.close();
        } catch (IOException ignored) {}
        clients.shutdownNow();
    }

    static final class Invitation {
        final String address;
        final int port;
        final String code;
        final String pin;
        final String admission;

        private Invitation(String address, int port, String code, String pin, String admission) {
            this.address = address;
            this.port = port;
            this.code = code;
            this.pin = pin;
            this.admission = admission;
        }

        static Invitation parse(String input) {
            String[] parts = input.trim().split("\\s+");
            if (parts.length != 5 || !parts[0].equals("XDOMINO1") || !parts[2].matches("[A-HJ-NP-Z2-9]{8}")
                || !parts[3].matches("[0-9a-f]{64}") || !parts[4].matches("[0-9a-f]{48}")) {
                throw new IllegalArgumentException("Invalid room invitation");
            }
            String[] endpoint = parts[1].split(":", -1);
            if (endpoint.length != 2 || !privateAddress(endpoint[0]) || !endpoint[1].matches("[0-9]{1,5}")) {
                throw new IllegalArgumentException("Invalid room address");
            }
            int port = Integer.parseInt(endpoint[1]);
            if (port < 1024 || port > 65535) throw new IllegalArgumentException("Invalid room port");
            return new Invitation(endpoint[0], port, parts[2], parts[3], parts[4]);
        }

        String request(String envelope, SocketFactory connectionFactory) throws Exception {
            SSLContext context = SSLContext.getInstance("TLS");
            X509TrustManager trust = new X509TrustManager() {
                @Override public void checkClientTrusted(X509Certificate[] chain, String authType)
                    throws CertificateException { throw new CertificateException("Client TLS not supported"); }

                @Override public void checkServerTrusted(X509Certificate[] chain, String authType)
                    throws CertificateException {
                    if (chain == null || chain.length == 0 || !equalPin(chain[0])) {
                        throw new CertificateException("Room certificate does not match the invitation");
                    }
                    chain[0].checkValidity();
                }

                @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            };
            context.init(null, new TrustManager[] { trust }, null);
            try (Socket connection = connectionFactory.createSocket()) {
                connection.connect(new InetSocketAddress(address, port), TIMEOUT);
                connection.setSoTimeout(TIMEOUT);
                try (SSLSocket socket = (SSLSocket) context.getSocketFactory().createSocket(connection, address, port, true)) {
                    socket.setEnabledProtocols(protocols(socket.getSupportedProtocols()));
                    socket.setSoTimeout(TIMEOUT);
                    socket.startHandshake();
                    DataOutputStream out = new DataOutputStream(socket.getOutputStream());
                    write(out, admission, 64);
                    write(out, envelope, REQUEST_LIMIT);
                    return new String(read(new DataInputStream(socket.getInputStream()), RESPONSE_LIMIT), StandardCharsets.UTF_8);
                }
            }
        }

        private boolean equalPin(X509Certificate certificate) throws CertificateException {
            try {
                return MessageDigest.isEqual(pin.getBytes(StandardCharsets.US_ASCII),
                    fingerprint(certificate).getBytes(StandardCharsets.US_ASCII));
            } catch (Exception error) {
                throw new CertificateException(error);
            }
        }
    }

    static boolean privateAddress(String address) {
        if (!address.matches("(0|[1-9][0-9]{0,2})(\\.(0|[1-9][0-9]{0,2})){3}")) return false;
        int[] octets = Arrays.stream(address.split("\\.")).mapToInt(Integer::parseInt).toArray();
        if (Arrays.stream(octets).anyMatch(octet -> octet > 255)) return false;
        return octets[0] == 10 || octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31
            || octets[0] == 192 && octets[1] == 168 || octets[0] == 169 && octets[1] == 254;
    }

    private static byte[] read(DataInputStream in, int limit) throws IOException {
        int length = in.readInt();
        if (length < 1 || length > limit) throw new IOException("Invalid message length");
        byte[] data = new byte[length];
        in.readFully(data);
        return data;
    }

    private static void write(DataOutputStream out, String value, int limit) throws IOException {
        byte[] data = value.getBytes(StandardCharsets.UTF_8);
        if (data.length < 1 || data.length > limit) throw new IOException("Invalid message length");
        out.writeInt(data.length);
        out.write(data);
        out.flush();
    }

    private static String[] protocols(String[] available) {
        return Arrays.stream(available).filter(name -> name.equals("TLSv1.2") || name.equals("TLSv1.3"))
            .toArray(String[]::new);
    }

    private static String fingerprint(X509Certificate certificate) throws Exception {
        return hex(MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded()));
    }

    private static String hex(byte[] bytes) {
        char[] digits = "0123456789abcdef".toCharArray();
        StringBuilder result = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) result.append(digits[(value & 255) >>> 4]).append(digits[value & 15]);
        return result.toString();
    }
}
