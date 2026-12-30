package sunquizzed.link;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.core.io.ClassPathResource;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * A stand-in for MeTube 2026.12.25, answering as it was seen to: its entries are one of its own
 * with what differs changed.
 */
public class FakeMetube {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final HttpServer server;
	private final String entry;
	/** By address, as MeTube has one entry for each: pending, queue or done. */
	public final Map<String, ObjectNode> entries = new LinkedHashMap<>();
	public final Map<String, String> lists = new LinkedHashMap<>();
	public final Map<String, byte[]> files = new LinkedHashMap<>();
	/** What was sent to {@code /add}. */
	public final List<JsonNode> added = new ArrayList<>();
	/** What the next video is: seconds, or null for none. */
	public Double duration = 60.0;
	public String liveStatus;
	public String refuses;
	public boolean keepsFiles;
	public boolean down;

	public FakeMetube() {
		try {
			entry = new ClassPathResource("metube/entry.json").getContentAsString(StandardCharsets.UTF_8);
			server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
		server.createContext("/", this::handle);
		server.start();
	}

	public String address() {
		return "127.0.0.1:" + server.getAddress().getPort() + "/metube";
	}

	public synchronized void reset() {
		entries.clear();
		lists.clear();
		files.clear();
		added.clear();
		duration = 60.0;
		liveStatus = null;
		refuses = null;
		keepsFiles = false;
		down = false;
	}

	/** Downloads all that is in the queue. */
	public synchronized void finish(byte[] bytes) {
		lists.forEach((url, list) -> {
			if (list.equals("queue")) {
				ObjectNode found = entries.get(url);
				String name = found.path("title").asString()
						+ (found.path("download_type").asString().equals("audio") ? ".m4a" : ".mp4");
				found.put("status", "finished").put("percent", 100.0).put("filename", name);
				files.put(name, bytes);
				lists.put(url, "done");
			}
		});
	}

	public synchronized void progress(double percent) {
		lists.forEach((url, list) -> {
			if (list.equals("queue")) {
				entries.get(url).put("status", "downloading").put("percent", percent);
			}
		});
	}

	public synchronized void fail(String message) {
		lists.forEach((url, list) -> {
			entries.get(url).put("status", "error").put("msg", message);
			lists.put(url, "done");
		});
	}

	public synchronized void forget() {
		entries.clear();
		lists.clear();
	}

	private synchronized void handle(HttpExchange exchange) throws IOException {
		try (exchange) {
			String path = exchange.getRequestURI().getPath();
			if (down || !path.startsWith("/metube/")) {
				answer(exchange, 503, "{}");
				return;
			}
			path = path.substring("/metube/".length());
			if (path.equals("version")) {
				answer(exchange, 200, "{\"yt-dlp\": \"2026.12.12\", \"version\": \"2026.12.25\"}");
			}
			else if (path.equals("history")) {
				var history = JSON.createObjectNode();
				for (String list : List.of("done", "queue", "pending")) {
					var all = history.putArray(list);
					lists.forEach((url, in) -> {
						if (in.equals(list)) {
							all.add(entries.get(url));
						}
					});
				}
				answer(exchange, 200, JSON.writeValueAsString(history));
			}
			else if (path.startsWith("download/") || path.startsWith("audio_download/")) {
				byte[] file = files.get(path.substring(path.indexOf('/') + 1));
				if (file == null) {
					answer(exchange, 404, "{}");
				}
				else if (exchange.getRequestMethod().equals("HEAD")) {
					exchange.sendResponseHeaders(200, -1);
				}
				else {
					exchange.sendResponseHeaders(200, file.length);
					exchange.getResponseBody().write(file);
				}
			}
			else {
				JsonNode body = JSON.readTree(exchange.getRequestBody().readAllBytes());
				answer(exchange, 200, post(path, body));
			}
		}
	}

	private String post(String path, JsonNode body) {
		if (path.equals("add")) {
			added.add(body);
			String url = body.path("url").asString();
			if (entries.containsKey(url) && !lists.get(url).equals("done")) {
				return "{\"status\": \"ok\", \"msg\": \"Already in queue: clip\"}";
			}
			String prefix = body.path("custom_name_prefix").asString();
			var made = (ObjectNode) JSON.readTree(entry);
			made.put("url", url)
					.put("custom_name_prefix", prefix)
					.put("title", prefix + "Waterloo...")
					.put("quality", body.path("quality").asString())
					.put("download_type", body.path("download_type").asString());
			if (refuses != null) {
				made.put("status", "error").put("msg", refuses);
				entries.put(url, made);
				lists.put(url, "done");
				return JSON.writeValueAsString(Map.of("status", "error", "msg", refuses));
			}
			if (duration != null) {
				made.put("duration", duration.doubleValue());
			}
			if (liveStatus != null) {
				made.put("live_status", liveStatus);
			}
			entries.put(url, made);
			lists.put(url, "pending");
		}
		else {
			for (JsonNode id : body.path("ids")) {
				String url = id.asString();
				if (path.equals("start") && "pending".equals(lists.get(url))) {
					entries.get(url).put("status", "preparing");
					lists.put(url, "queue");
				}
				else if (path.equals("delete") && entries.containsKey(url)
						&& lists.get(url).equals("done") == body.path("where").asString().equals("done")) {
					ObjectNode gone = entries.remove(url);
					lists.remove(url);
					if (body.path("delete_files").asBoolean() && !keepsFiles) {
						files.remove(gone.path("filename").asString(""));
					}
				}
			}
		}
		return "{\"status\": \"ok\"}";
	}

	private static void answer(HttpExchange exchange, int status, String body) throws IOException {
		byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
		exchange.sendResponseHeaders(status, bytes.length);
		exchange.getResponseBody().write(bytes);
	}
}
