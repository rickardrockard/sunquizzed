package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A STOMP client that sends exactly the frames that it is told to, as a hostile player could. It
 * asks for no heartbeats, so that none get mixed up with what a test reads.
 */
public class LiveClient implements WebSocket.Listener, AutoCloseable {

	record Frame(String command, Map<String, String> headers, String body) {
	}

	private static final HttpClient HTTP = HttpClient.newHttpClient();
	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final BlockingQueue<Frame> frames = new LinkedBlockingQueue<>();
	private final CompletableFuture<Void> closed = new CompletableFuture<>();
	private final StringBuilder received = new StringBuilder();
	private WebSocket socket;

	static LiveClient open(int port) {
		return open(port, null);
	}

	static LiveClient open(int port, String origin) {
		return open(port, origin, null);
	}

	private static LiveClient open(int port, String origin, String cookies) {
		var client = new LiveClient();
		var builder = HTTP.newWebSocketBuilder();
		if (cookies != null) {
			builder.header("Cookie", cookies);
		}
		if (origin != null) {
			builder.header("Origin", origin);
		}
		client.socket = builder.buildAsync(URI.create("ws://localhost:" + port + "/api/live"), client).join();
		return client;
	}

	/** Connected and subscribed; the first state is still to be read. */
	public static LiveClient subscribed(int port, String token) {
		return subscribed(port, token, null);
	}

	/** As a browser with these cookies, in the form of the header. */
	public static LiveClient subscribed(int port, String token, String cookies) {
		var client = open(port, null, cookies);
		client.connect(token);
		client.subscribe("/user/queue/game");
		return client;
	}

	Frame connect(String token) {
		sendConnect(token);
		Frame connected = next();
		assertThat(connected.command()).as(connected.toString()).isEqualTo("CONNECTED");
		return connected;
	}

	void sendConnect(String token) {
		send("CONNECT\naccept-version:1.2\nhost:localhost\nheart-beat:0,0\n"
				+ (token == null ? "" : "passcode:" + token + "\n") + "\n");
	}

	void subscribe(String destination) {
		send("SUBSCRIBE\nid:" + destination.hashCode() + "\ndestination:" + destination + "\n\n");
	}

	/** Sends the frame, adding the NUL that ends it. */
	void send(String frame) {
		socket.sendText(frame + "\0", true).join();
	}

	Frame next() {
		Frame frame = poll(10_000);
		assertThat(frame).as("a frame within ten seconds").isNotNull();
		return frame;
	}

	private Frame poll(long millis) {
		try {
			return frames.poll(millis, TimeUnit.MILLISECONDS);
		}
		catch (InterruptedException interrupted) {
			throw new IllegalStateException(interrupted);
		}
	}

	public JsonNode state() {
		Frame message = next();
		assertThat(message.command()).as(message.toString()).isEqualTo("MESSAGE");
		assertThat(message.headers()).containsEntry("destination", "/user/queue/game");
		return JSON.readTree(message.body());
	}

	/** Reads states until one is as wanted: states may be skipped or repeated. */
	public JsonNode stateWhere(java.util.function.Predicate<JsonNode> wanted) {
		JsonNode state = state();
		while (!wanted.test(state)) {
			state = state();
		}
		return state;
	}

	void assertNothing() {
		assertThat(poll(500)).isNull();
	}

	/** The next frame is an ERROR with this code, and the server closes the connection. */
	void assertRefused(String code) {
		Frame error = next();
		assertThat(error.command()).as(error.toString()).isEqualTo("ERROR");
		assertThat(error.headers()).containsEntry("message", code);
		awaitClose();
		assertThat(frames).isEmpty();
	}

	/** The server closes the connection, having sent at most an ERROR. */
	void assertClosedWithoutState() {
		awaitClose();
		assertThat(frames).allSatisfy(frame -> assertThat(frame.command()).isEqualTo("ERROR"));
	}

	private void awaitClose() {
		closed.orTimeout(10, TimeUnit.SECONDS).join();
	}

	@Override
	public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
		received.append(data);
		int end;
		while ((end = received.indexOf("\0")) >= 0) {
			parse(received.substring(0, end));
			received.delete(0, end + 1);
		}
		webSocket.request(1);
		return null;
	}

	private void parse(String text) {
		String[] parts = text.stripLeading().split("\n\n", 2);
		String[] lines = parts[0].split("\n");
		var headers = new HashMap<String, String>();
		for (int i = 1; i < lines.length; i++) {
			int colon = lines[i].indexOf(':');
			headers.putIfAbsent(lines[i].substring(0, colon), lines[i].substring(colon + 1));
		}
		frames.add(new Frame(lines[0], headers, parts.length > 1 ? parts[1] : ""));
	}

	@Override
	public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
		closed.complete(null);
		return null;
	}

	@Override
	public void onError(WebSocket webSocket, Throwable error) {
		closed.complete(null);
	}

	@Override
	public void close() {
		socket.abort();
	}
}
