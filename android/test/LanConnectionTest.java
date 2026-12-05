package com.hammadali.xdomino;

import java.io.FileInputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.Collections;
import javax.net.SocketFactory;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;

public final class LanConnectionTest {
    public static void main(String[] arguments) throws Exception {
        char[] testPassword = "android".toCharArray();
        KeyStore keys = KeyStore.getInstance("PKCS12");
        try (FileInputStream file = new FileInputStream(arguments[0])) { keys.load(file, testPassword); }
        KeyManagerFactory keyManager = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        keyManager.init(keys, testPassword);
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(keyManager.getKeyManagers(), null, null);
        InetAddress address = Collections.list(NetworkInterface.getNetworkInterfaces()).stream()
            .flatMap(network -> Collections.list(network.getInetAddresses()).stream())
            .filter(ip -> ip instanceof Inet4Address && LanConnection.privateAddress(ip.getHostAddress()))
            .findFirst().orElseThrow(() -> new IllegalStateException("A local IPv4 network is required for the test"));
        X509Certificate certificate = (X509Certificate) keys.getCertificate("domino-test");
        try (LanConnection server = new LanConnection(context, certificate, address, body -> "room received " + body)) {
            String invite = server.invitation("TABLE234");
            String result = LanConnection.Invitation.parse(invite).request("test request", SocketFactory.getDefault());
            if (!result.equals("room received test request")) throw new AssertionError("The LAN request did not arrive");
            if (!server.roomCode().equals("TABLE234")) throw new AssertionError("The invite selected a different room");
            System.out.println("A pinned TLS room invitation carried a request and response over a private interface.");
        }
    }
}
