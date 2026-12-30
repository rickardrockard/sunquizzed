package sunquizzed.game;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/**
 * A client that connects, subscribes and then never reads, as a hostile player could. It is a bare
 * socket with a small receive buffer, so that the server soon cannot write to it.
 */
class StalledClient implements AutoCloseable {

	private final Socket socket = new Socket();

	StalledClient(int port, String token) throws IOException {
		socket.setReceiveBufferSize(4096);
		socket.connect(new InetSocketAddress("localhost", port));
		socket.getOutputStream()
				.write(("GET /api/live HTTP/1.1\r\nHost: localhost:" + port + "\r\nUpgrade: websocket\r\n"
						+ "Connection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
						+ "Sec-WebSocket-Version: 13\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
		// Reads the handshake and CONNECTED, and nothing after that.
		readPast("\r\n\r\n");
		send("CONNECT\naccept-version:1.2\nhost:localhost\nheart-beat:0,0\npasscode:" + token + "\n\n");
		readPast("\0");
		send("SUBSCRIBE\nid:0\ndestination:/user/queue/game\n\n");
	}

	private void readPast(String end) throws IOException {
		var read = new StringBuilder();
		while (!read.toString().endsWith(end)) {
			int next = socket.getInputStream().read();
			if (next < 0) {
				throw new IOException("Closed by the server after: " + read);
			}
			read.append((char) next);
		}
	}

	/** A text frame, masked with zeros. */
	private void send(String frame) throws IOException {
		byte[] payload = (frame + "\0").getBytes(StandardCharsets.UTF_8);
		var bytes = new ByteArrayOutputStream();
		bytes.write(0x81);
		if (payload.length < 126) {
			bytes.write(0x80 | payload.length);
		}
		else {
			bytes.write(0x80 | 126);
			bytes.write(payload.length >> 8);
			bytes.write(payload.length & 0xFF);
		}
		bytes.write(new byte[4]);
		bytes.write(payload);
		socket.getOutputStream().write(bytes.toByteArray());
	}

	@Override
	public void close() throws IOException {
		socket.close();
	}
}
