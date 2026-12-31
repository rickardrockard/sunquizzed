package sunquizzed.link;

import java.io.IOException;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.http.HttpClient;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.util.UriUtils;

import jakarta.annotation.PreDestroy;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The host's MeTube, as far as it is used (see {@code docs/contracts/links.md}). It is the only
 * address that is asked, redirects are not followed, and nothing that it answers is trusted.
 */
@Component
public class Metube {

	static final int MAX_LIST_BYTES = 20 * 1024 * 1024;
	private static final Duration ASKING = Duration.ofSeconds(10);
	/** It answers an addition when YouTube has. */
	private static final Duration ADDING = Duration.ofSeconds(90);
	private static final Duration FETCHING = Duration.ofMinutes(5);
	private static final JsonMapper JSON = JsonMapper.builder().build();

	/** It could not be reached, so nothing was sent. */
	static class NotReached extends IOException {

		NotReached(IOException cause) {
			super(cause);
		}
	}

	/**
	 * An entry of its history.
	 *
	 * @param list {@code pending}, {@code queue} or {@code done}
	 * @param url what names it to MeTube
	 * @param duration in seconds, or null
	 */
	record Entry(String list, String url, String prefix, String title, String status, String quality,
			Double duration, String liveStatus, Integer percent, String filename, String message) {
	}

	/** @param length or -1 */
	record Download(InputStream body, long length) {
	}

	private final URI address;
	private final HttpClient client;
	private final ScheduledExecutorService deadlines = Executors
			.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("metube-deadline").daemon().factory());

	Metube(@Value("${sunquizzed.metube.address:}") String address) {
		this.address = address(address);
		this.client = HttpClient.newBuilder()
				.connectTimeout(Duration.ofSeconds(5))
				.followRedirects(HttpClient.Redirect.NEVER)
				.version(HttpClient.Version.HTTP_1_1)
				.build();
	}

	/** The address with a final slash, or null without one. It refuses the start on a wrong one. */
	static URI address(String text) {
		if (text == null || text.isBlank()) {
			return null;
		}
		String full = text.strip().contains("://") ? text.strip() : "http://" + text.strip();
		try {
			var uri = new URI(full.endsWith("/") ? full : full + "/");
			if (uri.getHost() != null && ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
					&& uri.getRawUserInfo() == null && uri.getRawQuery() == null && uri.getRawFragment() == null) {
				return uri;
			}
		}
		catch (URISyntaxException wrong) {
			// Refused below, without the value: it may hold a password.
		}
		throw new IllegalStateException("METUBE_ADDRESS must be a host, or an http or https address,"
				+ " without a user name, a query or a fragment");
	}

	public boolean configured() {
		return address != null;
	}

	/** Its version, or nothing if it does not answer. */
	Optional<String> version() {
		try {
			String version = get("version").path("version").asString("");
			return version.isEmpty() ? Optional.empty()
					: Optional.of(version.substring(0, Math.min(version.length(), 40)));
		}
		catch (IOException unanswered) {
			return Optional.empty();
		}
	}

	List<Entry> history() throws IOException {
		JsonNode history = get("history");
		var entries = new ArrayList<Entry>();
		for (String list : List.of("pending", "queue", "done")) {
			for (JsonNode entry : history.path(list)) {
				entries.add(new Entry(list, entry.path("url").asString(""),
						entry.path("custom_name_prefix").asString(""), entry.path("title").asString(""),
						entry.path("status").asString(""), entry.path("quality").asString(""),
						entry.path("duration").isNumber() ? entry.path("duration").asDouble() : null,
						entry.path("live_status").asString(""),
						entry.path("percent").isNumber() ? entry.path("percent").asInt() : null,
						entry.path("filename").asString(""), entry.path("msg").asString("")));
			}
		}
		return entries;
	}

	/** Returns its message if it refused, otherwise null. */
	String add(Map<String, Object> download) throws IOException {
		JsonNode answer = post("add", download, ADDING);
		return answer.path("status").asString("").equals("error") ? answer.path("msg").asString("") : null;
	}

	void start(String url) throws IOException {
		post("start", Map.of("ids", List.of(url)), ASKING);
	}

	/** @param where {@code queue}, which has the pending too, or {@code done} */
	void delete(String url, String where) throws IOException {
		JsonNode answer = post("delete", Map.of("ids", List.of(url), "where", where, "delete_files", true), ASKING);
		if (answer.path("status").asString("").equals("error")) {
			throw new IOException("MeTube did not delete");
		}
	}

	/** Its file of a finished download, to be read and closed at once. */
	Download download(boolean sound, String filename) throws IOException {
		var response = send(HttpRequest.newBuilder(file(sound, filename)).timeout(ASKING).build());
		if (response.statusCode() != 200) {
			response.body().close();
			throw new IOException("MeTube answered " + response.statusCode() + " for a file");
		}
		InputStream body = response.body();
		// A body that stops coming would be waited for without end.
		var deadline = deadlines.schedule(() -> close(body), FETCHING.toSeconds(), TimeUnit.SECONDS);
		var watched = new java.io.FilterInputStream(body) {

			@Override
			public void close() throws IOException {
				deadline.cancel(false);
				super.close();
			}
		};
		return new Download(watched, response.headers().firstValueAsLong("Content-Length").orElse(-1));
	}

	boolean stillHas(boolean sound, String filename) throws IOException {
		var request = HttpRequest.newBuilder(file(sound, filename))
				.method("HEAD", HttpRequest.BodyPublishers.noBody())
				.timeout(ASKING)
				.build();
		var response = send(request);
		response.body().close();
		return response.statusCode() == 200;
	}

	/** Whether this is the name of a file within MeTube's folder; no other is asked for. */
	static boolean fileName(String filename) {
		return !filename.isEmpty() && !filename.startsWith("/")
				&& filename.chars().noneMatch(Character::isISOControl)
				&& Arrays.stream(filename.split("/", -1)).noneMatch(part -> part.equals(".") || part.equals(".."));
	}

	/** Each part of the name encoded, so that it cannot lead anywhere else. */
	private URI file(boolean sound, String filename) throws IOException {
		if (!fileName(filename)) {
			throw new IOException("MeTube named a file that is not asked for");
		}
		return URI.create(address + (sound ? "audio_download/" : "download/") + Arrays.stream(filename.split("/", -1))
				.map(part -> UriUtils.encodePathSegment(part, StandardCharsets.UTF_8))
				.collect(Collectors.joining("/")));
	}

	private JsonNode get(String path) throws IOException {
		return read(send(HttpRequest.newBuilder(URI.create(address + path)).timeout(ASKING).build()));
	}

	private JsonNode post(String path, Object body, Duration timeout) throws IOException {
		return read(send(HttpRequest.newBuilder(URI.create(address + path))
				.timeout(timeout)
				.header("Content-Type", "application/json")
				.POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)))
				.build()));
	}

	private HttpResponse<InputStream> send(HttpRequest request) throws IOException {
		try {
			return client.send(request, HttpResponse.BodyHandlers.ofInputStream());
		}
		catch (ConnectException | HttpConnectTimeoutException unreached) {
			throw new NotReached(unreached);
		}
		catch (InterruptedException stopping) {
			Thread.currentThread().interrupt();
			throw new IOException(stopping);
		}
	}

	private JsonNode read(HttpResponse<InputStream> response) throws IOException {
		InputStream body = response.body();
		var deadline = deadlines.schedule(() -> close(body), ASKING.toSeconds(), TimeUnit.SECONDS);
		try (body) {
			if (response.statusCode() != 200) {
				throw new IOException("MeTube answered " + response.statusCode());
			}
			byte[] bytes = body.readNBytes(MAX_LIST_BYTES + 1);
			if (bytes.length > MAX_LIST_BYTES) {
				throw new IOException("MeTube's answer is too large");
			}
			return JSON.readTree(bytes);
		}
		catch (JacksonException unreadable) {
			throw new IOException("MeTube's answer cannot be read");
		}
		finally {
			deadline.cancel(false);
		}
	}

	private static void close(InputStream body) {
		try {
			body.close();
		}
		catch (IOException ignored) {
			// It is given up anyway.
		}
	}

	@PreDestroy
	void stop() {
		deadlines.shutdownNow();
		client.shutdownNow();
	}
}
