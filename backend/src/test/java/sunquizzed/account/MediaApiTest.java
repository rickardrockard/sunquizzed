package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.error.ProblemAssertions.assertProblem;
import static sunquizzed.media.Samples.box;
import static sunquizzed.media.Samples.frames;
import static sunquizzed.media.Samples.join;
import static sunquizzed.media.Samples.resource;

import java.util.stream.IntStream;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Duration;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.SubmissionPublisher;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import sunquizzed.Logged;
import sunquizzed.game.LiveClient;
import sunquizzed.media.MediaControl;
import sunquizzed.media.Samples;
import tools.jackson.databind.JsonNode;

/** Uploaded files over the API, against a real PostgreSQL and a real folder (ADR 0016, 0017). */
@Import(MediaControl.class)
class MediaApiTest extends AccountTest {

	private static final Path FOLDER;
	static {
		try {
			FOLDER = Files.createTempDirectory("media");
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
	}

	@DynamicPropertySource
	static void folder(DynamicPropertyRegistry registry) {
		registry.add("sunquizzed.media.folder", FOLDER::toString);
		registry.add("sunquizzed.media.min-free-bytes", () -> 0);
	}

	@Autowired
	private MediaControl control;

	private long total;
	private long perUser;
	private Browser anna;
	private String host;

	@BeforeEach
	void noFiles() throws IOException {
		jdbc.sql("DELETE FROM media_use").update();
		jdbc.sql("DELETE FROM media").update();
		for (String name : onDisk()) {
			Files.delete(FOLDER.resolve(name));
		}
		total = control.total();
		perUser = control.perUser();
		// A name of its own: a test deletes the account, and its user cannot come back.
		host = "anna" + UUID.randomUUID().toString().substring(0, 8);
		anna = loggedIn(host);
	}

	@AfterEach
	void room() {
		control.total(total);
		control.perUser(perUser);
	}

	private Browser loggedIn(String name) {
		var browser = browser();
		browser.logIn(name);
		return browser;
	}

	private static List<String> onDisk() {
		try (var files = Files.list(FOLDER)) {
			return files.map(file -> file.getFileName().toString()).sorted().toList();
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
	}

	private static HttpResponse<String> send(HttpRequest request) {
		try {
			return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
	}

	private HttpResponse<String> upload(Browser browser, String query, byte[] bytes) {
		return send(browser.upload("/api/media" + query, HttpRequest.BodyPublishers.ofByteArray(bytes)));
	}

	private String uploaded(Browser browser, byte[] bytes) {
		return json(upload(browser, "", bytes), 201).path("file").asString();
	}

	private JsonNode files(Browser browser) {
		return json(browser.get("/api/media"), 200);
	}

	private List<String> names(Browser browser) {
		return files(browser).path("files").valueStream().map(file -> file.path("file").asString()).sorted().toList();
	}

	private static HttpResponse<String> delete(Browser browser, String file) {
		return browser.change("DELETE", "/api/media/" + file, null);
	}

	private static String question(String id, String file) {
		return """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":1000,
				 "design":{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"What is this?"}]}],
				  [{"id":"m1","blocks":[{"id":"p1","block":"media","file":"%s","width":5,"height":"wide"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"A"},
				    {"id":"b","block":"text","text":"B"}]}]],
				  "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"one","right":["a"]}]}}""".formatted(id, file);
	}

	/** A quiz with one question for each file. */
	private record Made(String id, List<String> questions, int version) {
	}

	private Made quiz(Browser owner, String title, String... files) {
		String id = json(owner.change("POST", "/api/quizzes", "{\"title\":\"%s\"}".formatted(title)), 201)
				.path("id")
				.asString();
		var questions = new ArrayList<String>();
		int version = 1;
		for (String file : files) {
			String question = UUID.randomUUID().toString();
			json(owner.change("POST", "/api/quizzes/" + id + "/questions?version=" + version++,
					question(question, file)), 201);
			questions.add(question);
		}
		return new Made(id, questions, version);
	}

	/** No METUBE_ADDRESS: nothing of links is there, for anyone (ADR 0032). */
	@Test
	void withoutMetubeNothingOfLinksIsThere() {
		var user = browser();
		user.logIn("no-links");
		for (Browser who : new Browser[] { user, browser() }) {
			assertProblem(who.get("/api/media/links"), 404, "Not Found", "not_found");
			assertProblem(who.change("POST", "/api/media/links", "{}"), 404, "Not Found", "not_found");
			assertProblem(who.change("DELETE", "/api/media/links", null), 404, "Not Found", "not_found");
			assertProblem(who.change("DELETE", "/api/media/links/" + UUID.randomUUID(), null), 404, "Not Found",
					"not_found");
			assertProblem(who.get("/api/admin/metube"), 404, "Not Found", "not_found");
		}
		assertThat(user.get("/api/media").body()).doesNotContain("\"links\"");
	}

	@Test
	void questionsSavedWithTheSameFileAtTheSameInstantAreAllStored() {
		String file = uploaded(anna, Samples.photo());
		var quizzes = IntStream.range(0, 4).mapToObj(i -> quiz(anna, "Same file " + i).id()).toList();
		try (var threads = Executors.newFixedThreadPool(quizzes.size())) {
			var saved = quizzes.stream()
					.map(quiz -> CompletableFuture.supplyAsync(() -> IntStream.rangeClosed(1, 15)
							.mapToObj(version -> anna.change("POST",
									"/api/quizzes/" + quiz + "/questions?version=" + version,
									question(UUID.randomUUID().toString(), file)).statusCode())
							.toList(), threads))
					.toList();

			assertThat(saved.stream().flatMap(answers -> answers.join().stream())).containsOnly(201);
		}
	}

	@Test
	void anImageIsStoredListedAndServedToNginx() throws Exception {
		var made = json(upload(anna, "?name=My%20beach%20%C3%A5.jpg", Samples.photo()), 201);

		String file = made.path("file").asString();
		assertThat(file).matches("[0-9a-f-]{36}\\.jpg");
		assertThat(made.path("name").asString()).isEqualTo("My beach å.jpg");
		assertThat(made.path("width").asInt()).isEqualTo(40);
		assertThat(made.path("height").asInt()).isEqualTo(30);
		assertThat(made.path("inUse").asBoolean()).isFalse();
		assertThat(made.path("bytes").asLong()).isEqualTo(Files.size(FOLDER.resolve(file)));
		assertThat(onDisk()).containsExactly(file);
		// nginx runs as another user.
		assertThat(PosixFilePermissions.toString(Files.getPosixFilePermissions(FOLDER.resolve(file))))
				.isEqualTo("rw-r--r--");

		// Sound has no size, and a file without a name is called as it is stored.
		var sound = json(upload(anna, "", resource("sound.mp3")), 201);
		assertThat(sound.has("width")).isFalse();
		assertThat(sound.path("name").asString()).isEqualTo(sound.path("file").asString()).endsWith(".mp3");
		assertThat(uploaded(anna, resource("sound.m4a"))).endsWith(".m4a");
		assertThat(uploaded(anna, resource("video.mov"))).endsWith(".mp4");

		var listed = files(anna);
		assertThat(listed.path("files").valueStream().map(each -> each.path("bytes").asLong()).toList())
				.isSortedAccordingTo((a, b) -> Long.compare(b, a))
				.hasSize(4);
		assertThat(listed.path("used").asLong())
				.isEqualTo(listed.path("files").valueStream().mapToLong(each -> each.path("bytes").asLong()).sum());
		assertThat(listed.path("max").asLong()).isEqualTo(100L << 30);
		assertThat(listed.path("limits").toString())
				.isEqualTo("{\"image\":5242880,\"sound\":5242880,\"video\":52428800}");

		// Bo sees none of them, but counts them.
		var bo = loggedIn("bo");
		assertThat(files(bo).path("files")).isEmpty();
		assertThat(files(bo).path("used").asLong()).isEqualTo(listed.path("used").asLong());
	}

	@Test
	void aRefusedFileLeavesNothingBehind() {
		assertProblem(upload(anna, "", "<svg/>".getBytes()), 415, "Unsupported Media Type", "unsupported_file");
		assertProblem(upload(anna, "", new byte[0]), 415, "Unsupported Media Type", "unsupported_file");
		assertProblem(upload(anna, "", resource("hevc.mp4")), 415, "Unsupported Media Type", "unsupported_file");
		assertProblem(upload(anna, "", Arrays.copyOf(resource("video.mp4"), 3000)), 415, "Unsupported Media Type",
				"unsupported_file");
		assertThat(onDisk()).isEmpty();
		assertThat(files(anna).path("files")).isEmpty();
		assertThat(control.reserved()).isZero();
	}

	@Test
	void eachKindHasItsLimit() {
		byte[] video = resource("video.mp4");
		byte[] sound = resource("sound.m4a");
		int mb = 1 << 20;

		assertProblem(upload(anna, "", join(Samples.photo(), new byte[5 * mb])), 413, "Content Too Large",
				"file_too_large");
		assertProblem(upload(anna, "", frames(5 * mb / 417 + 1)), 413, "Content Too Large", "file_too_large");
		assertProblem(upload(anna, "", join(sound, box("free", new byte[5 * mb]))), 413, "Content Too Large",
				"file_too_large");
		assertProblem(upload(anna, "", join(video, box("free", new byte[50 * mb]))), 413, "Content Too Large",
				"file_too_large");
		// Without a length, the bytes are counted as they come.
		for (byte[] large : new byte[][] { frames(5 * mb / 417 + 1), join(video, box("free", new byte[50 * mb])) }) {
			var chunked = HttpRequest.BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(large));
			assertProblem(send(anna.upload("/api/media", chunked)), 413, "Content Too Large", "file_too_large");
		}
		assertThat(onDisk()).isEmpty();
		assertThat(control.reserved()).isZero();

		assertThat(uploaded(anna, join(video, box("free", new byte[10 * mb])))).endsWith(".mp4");
		assertThat(uploaded(anna, frames(5 * mb / 417))).endsWith(".mp3");
	}

	@Test
	void uploadingNeedsALoginAndTheProofOfThePage() {
		var guest = browser();
		assertProblem(guest.get("/api/media"), 401, "Unauthorized", "login_required");
		assertProblem(upload(guest, "", frames(5)), 401, "Unauthorized", "login_required");
		assertProblem(delete(guest, UUID.randomUUID() + ".jpg"), 401, "Unauthorized", "login_required");
		assertProblem(anna.send("POST", "/api/media", null), 403, "Forbidden", "csrf_failed");
		assertThat(onDisk()).isEmpty();
	}

	@Test
	void aBodyThatClaimsToBeAFormIsStillTheFile() {
		var request = HttpRequest
				.newBuilder(anna.upload("/api/media?name=a%2Bb.mp3", HttpRequest.BodyPublishers.ofByteArray(frames(5))),
						(name, value) -> true)
				.header("Content-Type", "application/x-www-form-urlencoded")
				.build();

		assertThat(json(send(request), 201).path("name").asString()).isEqualTo("a+b.mp3");
	}

	@Test
	void aFullSpaceRefusesAndRemovesNothing() {
		byte[] sound = frames(100);
		String first = uploaded(anna, sound);
		control.total(2L * sound.length);
		uploaded(anna, sound);

		assertProblem(upload(anna, "", sound), 507, "Insufficient Storage", "storage_full");
		assertProblem(upload(loggedIn("bo"), "", sound), 507, "Insufficient Storage", "storage_full");
		control.tidy();
		assertThat(onDisk()).hasSize(2);

		assertThat(delete(anna, first).statusCode()).isEqualTo(204);
		uploaded(anna, sound);
	}

	@Test
	@ExtendWith(OutputCaptureExtension.class)
	void anAccountHasRoomForSoManyBytesOnly(CapturedOutput log) {
		byte[] sound = frames(100);
		assertThat(perUser).isEqualTo(10L * 1024 * 1024 * 1024);
		control.perUser(2L * sound.length);
		String first = uploaded(anna, sound);
		uploaded(anna, sound);

		assertProblem(upload(anna, "", sound), 507, "Insufficient Storage", "own_storage_full");
		assertThat(files(anna).path("ownUsed").asLong()).isEqualTo(2L * sound.length);
		assertThat(files(anna).path("ownMax").asLong()).isEqualTo(2L * sound.length);
		assertThat(log.getOut().lines().filter(line -> line.contains("own_storage_full")))
				.singleElement()
				.asString()
				.contains("INFO")
				.doesNotContain("ERROR");
		// Of the threads that answer requests: others write what has nothing to do with these.
		assertThat(Logged.by(log.getOut(), thread -> thread.contains("-exec-"))).contains("own_storage_full")
				.doesNotContain("ApiException");
		var bo = loggedIn("bo");
		uploaded(bo, sound);
		assertThat(files(bo).path("ownUsed").asLong()).isEqualTo(sound.length);
		assertThat(files(bo).path("used").asLong()).isEqualTo(3L * sound.length);

		assertThat(delete(anna, first).statusCode()).isEqualTo(204);
		uploaded(anna, sound);
		assertThat(control.reserved()).isZero();
	}

	@Test
	void uploadsAtTheSameTimeCannotTogetherPassTheLimitOfTheirAccount() throws Exception {
		byte[] sound = frames(1000);
		control.perUser(5L * sound.length);
		assertFiveOfTen(sound, "own_storage_full");
	}

	@Test
	void uploadsAtTheSameTimeCannotTogetherPassTheCap() throws Exception {
		byte[] sound = frames(1000);
		control.total(5L * sound.length);
		assertFiveOfTen(sound, "storage_full");
	}

	/** As many uploads at once as the backend takes, where there is room for five. */
	private void assertFiveOfTen(byte[] sound, String code) throws Exception {
		int half = sound.length / 2;
		var bodies = new ArrayList<SubmissionPublisher<ByteBuffer>>();
		var answers = new ArrayList<CompletableFuture<HttpResponse<String>>>();
		var client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			for (int i = 0; i < 10; i++) {
				var body = new SubmissionPublisher<ByteBuffer>(threads, 4);
				var request = anna.upload("/api/media",
						HttpRequest.BodyPublishers.fromPublisher(body, sound.length));
				bodies.add(body);
				answers.add(client.sendAsync(request, HttpResponse.BodyHandlers.ofString()));
			}
			for (var body : bodies) {
				while (body.getNumberOfSubscribers() == 0) {
					Thread.sleep(5);
				}
				body.submit(ByteBuffer.wrap(sound, 0, half));
			}
			// All ten are under way, and none has finished.
			await(() -> control.reserved() == 5L * sound.length);
			Thread.sleep(500);
			assertThat(control.reserved()).isEqualTo(5L * sound.length);
			for (var body : bodies) {
				body.submit(ByteBuffer.wrap(sound, half, sound.length - half));
				body.close();
			}
			var statuses = answers.stream().map(answer -> answer.join().statusCode()).toList();
			assertThat(statuses).filteredOn(status -> status == 201).hasSize(5);
			assertThat(statuses).filteredOn(status -> status == 507).hasSize(5);
			assertThat(answers.stream().map(CompletableFuture::join).filter(answer -> answer.statusCode() == 507))
					.allSatisfy(answer -> assertThat(answer.body()).contains("\"" + code + "\""));
		}
		assertThat(onDisk()).hasSize(5);
		assertThat(files(anna).path("used").asLong()).isEqualTo(5L * sound.length);
		assertThat(control.reserved()).isZero();
	}

	@Test
	void onlySoManyUploadsAreUnderWayAtOnce() throws Exception {
		byte[] sound = frames(1000);
		int half = sound.length / 2;
		var bo = loggedIn("bo");
		var bodies = new ArrayList<SubmissionPublisher<ByteBuffer>>();
		var answers = new ArrayList<CompletableFuture<HttpResponse<String>>>();
		var client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			// MediaService.MAX_UPLOADS senders, who have sent half.
			for (int i = 0; i < 10; i++) {
				var body = new SubmissionPublisher<ByteBuffer>(threads, 4);
				var request = anna.upload("/api/media",
						HttpRequest.BodyPublishers.fromPublisher(body, sound.length));
				bodies.add(body);
				answers.add(client.sendAsync(request, HttpResponse.BodyHandlers.ofString()));
				while (body.getNumberOfSubscribers() == 0) {
					Thread.sleep(5);
				}
				body.submit(ByteBuffer.wrap(sound, 0, half));
			}
			await(() -> control.reserved() == 10L * sound.length);

			// Also of another account, and at once: nothing else moves until this has an answer.
			assertProblem(upload(bo, "", sound), 429, "Too Many Requests", "too_many_uploads");

			for (var body : bodies) {
				body.submit(ByteBuffer.wrap(sound, half, sound.length - half));
				body.close();
			}
			assertThat(answers).allSatisfy(answer -> assertThat(answer.join().statusCode()).isEqualTo(201));
		}
		uploaded(bo, sound);
	}

	@Test
	void anUploadThatFailsGivesUpItsPlace() {
		for (int i = 0; i <= 10; i++) {
			assertThat(upload(anna, "", "not a picture".getBytes()).statusCode()).isEqualTo(415);
		}
	}

	private static void await(java.util.function.BooleanSupplier condition) throws InterruptedException {
		long until = System.nanoTime() + Duration.ofSeconds(10).toNanos();
		while (!condition.getAsBoolean()) {
			assertThat(System.nanoTime()).isLessThan(until);
			Thread.sleep(10);
		}
	}

	@Test
	void aQuestionHoldsOnlyTheOwnersFiles() {
		String image = uploaded(anna, Samples.photo());
		var bo = loggedIn("bo");
		String bos = uploaded(bo, Samples.photo());
		var made = quiz(anna, "Pictures", image);

		var stored = json(anna.get("/api/quizzes/" + made.id()), 200).at("/questions/0/design/rows/1/0/blocks/0");
		assertThat(stored).isEqualTo(tools.jackson.databind.json.JsonMapper.builder().build().readTree("{\"id\":\"p1\",\"block\":\"media\",\"file\":\"%s\",\"width\":40,\"height\":30}".formatted(image)));
		var listed = files(anna).at("/files/0");
		assertThat(listed.path("inUse").asBoolean()).isTrue();
		assertThat(listed.path("quizzes").toString())
				.isEqualTo("[{\"id\":\"%s\",\"title\":\"Pictures\"}]".formatted(made.id()));

		String path = "/api/quizzes/" + made.id() + "/questions";
		for (String file : new String[] { bos, UUID.randomUUID() + ".jpg", "../../etc/passwd", "a\\u0000b" }) {
			for (var response : List.of(
					anna.change("POST", path + "?version=2", question(UUID.randomUUID().toString(), file)),
					anna.change("PUT", path + "/" + made.questions().getFirst() + "?version=2",
							question(made.questions().getFirst(), file)))) {
				assertThat(json(response, 400).path("errors").toString())
						.isEqualTo("[{\"pointer\":\"/design/rows/1/0/blocks/0/file\",\"code\":\"unknown\"}]");
			}
		}
		assertThat(json(anna.change("POST", path + "?version=2", question(UUID.randomUUID().toString(), " ")), 400)
				.at("/errors/0/code")
				.asString()).isEqualTo("required");
		assertThat(json(anna.get("/api/quizzes/" + made.id()), 200).path("version").asInt()).isEqualTo(2);
		assertThat(json(anna.get("/api/quizzes/" + made.id()), 200).at("/questions/0/design/rows/1/0/blocks/0/file").asString())
				.isEqualTo(image);

		assertProblem(delete(anna, image), 409, "Conflict", "media_in_use");
		// Another's file, one that is gone and no name at all: as if gone, and the file stays.
		assertThat(delete(bo, image).statusCode()).isEqualTo(204);
		assertThat(delete(anna, bos).statusCode()).isEqualTo(204);
		assertThat(delete(anna, "nonsense").statusCode()).isEqualTo(204);
		assertThat(onDisk()).containsExactlyInAnyOrder(image, bos);
	}

	@Test
	void nothingGoesForItsAgeOrBecauseItWasReplaced() {
		String unused = uploaded(anna, frames(5));
		String first = uploaded(anna, Samples.photo());
		String second = uploaded(anna, Samples.photo());
		var made = quiz(anna, "Pictures", first);
		String question = made.questions().getFirst();
		json(anna.change("PUT", "/api/quizzes/" + made.id() + "/questions/" + question + "?version=2",
				question(question, second)), 200);

		pass(Duration.ofDays(400));
		control.tidy();

		assertThat(onDisk()).containsExactlyInAnyOrder(unused, first, second);
		// The login ended long ago.
		anna = loggedIn(host);
		assertThat(files(anna).path("files").valueStream().filter(file -> !file.path("inUse").asBoolean()).toList())
				.extracting(file -> file.path("file").asString())
				.containsExactlyInAnyOrder(unused, first);
		assertThat(delete(anna, first).statusCode()).isEqualTo(204);
		assertThat(onDisk()).containsExactlyInAnyOrder(unused, second);
	}

	@Test
	void theFilesOfADeletedQuestionOrQuizGoWithIt() {
		String own = uploaded(anna, frames(5));
		String shared = uploaded(anna, frames(6));
		String other = uploaded(anna, frames(7));
		var first = quiz(anna, "First", own, shared);
		var second = quiz(anna, "Second", shared, other);
		assertThat(files(anna).path("files")
				.valueStream()
				.filter(file -> file.path("file").asString().equals(shared))
				.findFirst()
				.orElseThrow()
				.path("quizzes")
				.valueStream()
				.map(quiz -> quiz.path("title").asString())).containsExactly("First", "Second");

		// A question that is not the quiz's takes nothing with it.
		assertProblem(anna.change("DELETE",
				"/api/quizzes/" + first.id() + "/questions/" + second.questions().get(1) + "?version=3", null), 404,
				"Not Found", "question_not_found");
		control.tidy();
		assertThat(onDisk()).hasSize(3);

		assertThat(anna.change("DELETE", "/api/quizzes/" + first.id() + "?version=3", null).statusCode())
				.isEqualTo(204);
		control.tidy();
		assertThat(onDisk()).containsExactlyInAnyOrder(shared, other);
		assertThat(names(anna)).containsExactlyInAnyOrder(shared, other);

		json(anna.change("DELETE",
				"/api/quizzes/" + second.id() + "/questions/" + second.questions().get(0) + "?version=3", null), 200);
		control.tidy();
		assertThat(onDisk()).containsExactly(other);
	}

	@Test
	void twoDeletionsThatShareAFileRemoveIt() {
		for (int round = 0; round < 5; round++) {
			String file = uploaded(anna, frames(5));
			var first = quiz(anna, "First", file);
			var second = quiz(anna, "Second", file);
			anna.get("/api/account");
			var deletions = List.of(first, second)
					.stream()
					.map(quiz -> CompletableFuture.supplyAsync(
							() -> anna.change("DELETE", "/api/quizzes/" + quiz.id() + "?version=2", null)))
					.toList();
			deletions.forEach(each -> assertThat(each.join().statusCode()).isEqualTo(204));
			control.tidy();
			assertThat(onDisk()).isEmpty();
		}
	}

	@Test
	void aFileCannotBeDeletedWhileAQuestionIsBeingSavedWithIt() {
		for (int round = 0; round < 10; round++) {
			String file = uploaded(anna, frames(5));
			var made = quiz(anna, "Race");
			var saved = CompletableFuture.supplyAsync(() -> anna.change("POST",
					"/api/quizzes/" + made.id() + "/questions?version=1", question(UUID.randomUUID().toString(), file)));
			var deleted = CompletableFuture.supplyAsync(() -> delete(anna, file));

			// Either the question has the file, and the deletion was refused, or neither.
			if (saved.join().statusCode() == 201) {
				assertThat(deleted.join().statusCode()).isEqualTo(409);
				assertThat(onDisk()).contains(file);
			}
			else {
				assertThat(saved.join().statusCode()).isEqualTo(400);
				assertThat(deleted.join().statusCode()).isEqualTo(204);
				assertThat(onDisk()).doesNotContain(file);
			}
		}
	}

	@Test
	void aRunningGameKeepsItsFilesUntilItIsOver() throws Exception {
		String file = uploaded(anna, Samples.photo());
		String replaced = uploaded(anna, Samples.photo());
		var made = quiz(anna, "Pictures", file);
		var held = quiz(anna, "Other", replaced);
		var game = host(anna, made.id());
		var second = host(anna, held.id());
		// The quiz of the first goes, and the second no longer has its picture in a question.
		assertThat(anna.change("DELETE", "/api/quizzes/" + made.id() + "?version=2", null).statusCode())
				.isEqualTo(204);
		String question = held.questions().getFirst();
		String newer = uploaded(anna, Samples.photo());
		json(anna.change("PUT", "/api/quizzes/" + held.id() + "/questions/" + question + "?version=2",
				question(question, newer)), 200);

		control.tidy();
		assertThat(onDisk()).containsExactlyInAnyOrder(file, replaced, newer);
		assertProblem(delete(anna, file), 409, "Conflict", "media_in_use");
		assertProblem(delete(anna, replaced), 409, "Conflict", "media_in_use");

		game.finish();
		second.finish();
		control.tidy();
		// Replaced is not deleted: it stays until the owner deletes it.
		assertThat(onDisk()).containsExactlyInAnyOrder(replaced, newer);
		assertThat(delete(anna, replaced).statusCode()).isEqualTo(204);
	}

	@Test
	void theFilesGoWithTheAccountButNotFromARunningGame() {
		String used = uploaded(anna, frames(5));
		String unused = uploaded(anna, frames(6));
		var made = quiz(anna, "Sounds", used);
		var game = host(anna, made.id());

		assertThat(anna.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
		control.tidy();
		assertThat(onDisk()).containsExactly(used);

		// The host's token still ends the game.
		var guest = browser();
		assertThat(guest.send("POST", "/api/games/" + game.pin() + "/finish", null, "Game-Token", game.token())
				.statusCode()).isEqualTo(204);
		control.tidy();
		assertThat(onDisk()).isEmpty();
		assertThat(jdbc.sql("SELECT count(*) FROM media").query(Integer.class).single()).isZero();
	}

	@Test
	void whatACrashLeavesIsRemovedAndNothingElse() throws IOException {
		String kept = uploaded(anna, frames(5));
		// As after a crash between storing the bytes and saying that they are there.
		String unfinished = UUID.randomUUID() + ".mp3";
		jdbc.sql("""
				INSERT INTO media (name, owner_id, label, bytes, created_at)
				SELECT ?, owner_id, 'x', 10, ? FROM media""")
				.params(unfinished, clock.instant().atOffset(ZoneOffset.UTC))
				.update();
		// Another copy of the app may share the folder, or the database may be new: what no row
		// names is not this application's to remove.
		String unknown = UUID.randomUUID() + ".mp4";
		for (String name : List.of(unfinished, unknown, "upload-123.tmp", "upload-123.tmp.sound", "holiday.jpg")) {
			Files.write(FOLDER.resolve(name), new byte[10]);
			Files.setLastModifiedTime(FOLDER.resolve(name), FileTime.from(clock.instant()));
		}
		assertThat(names(anna)).containsExactly(kept);

		control.tidy();
		assertThat(onDisk()).hasSize(6);

		pass(Duration.ofHours(2));
		control.tidy();
		assertThat(onDisk()).containsExactlyInAnyOrder(kept, unknown, "holiday.jpg");
		assertThat(jdbc.sql("SELECT name FROM media").query(String.class).list()).containsExactly(kept);
	}

	@Test
	void noPlayerLearnsAFileBeforeItsQuestion() throws Exception {
		String first = uploaded(anna, Samples.photo());
		String second = uploaded(anna, resource("sound.mp3"));
		var made = quiz(anna, "Two", first, second);
		assertThat(json(anna.change("PATCH", "/api/quizzes/" + made.id() + "?version=3",
				"{\"playback\":\"players\"}"), 200).path("playback").asString()).isEqualTo("players");
		assertProblem(anna.change("PATCH", "/api/quizzes/" + made.id() + "?version=4", "{\"playback\":\"both\"}"),
				400, "Bad Request", "malformed_request");
		var game = host(anna, made.id());
		var bo = loggedIn("bo");
		String token = join(bo, game, "Bo");

		try (var player = LiveClient.subscribed(port(), token);
				var screen = LiveClient.subscribed(port(), game.token())) {
			String lobby = player.state().toString() + screen.state().toString();
			assertThat(lobby).doesNotContain(first, second);

			game.advance("LOBBY", 0);
			JsonNode open = player.state();
			assertThat(open.at("/question/playback").asString()).isEqualTo("players");
			assertThat(open.at("/question/design/rows/1/0/blocks/0"))
						.isEqualTo(tools.jackson.databind.json.JsonMapper.builder().build().readTree("{\"id\":\"p1\",\"block\":\"media\",\"file\":\"%s\",\"width\":40,\"height\":30}".formatted(first)));
			assertThat(open.toString()).doesNotContain(second);

			Player.answer(bo, game, token, 1, "a");
			assertThat(player.state().toString()).doesNotContain(second);
			game.advance("QUESTION_CLOSED", 1);
			assertThat(player.state().toString()).doesNotContain(second);
			game.advance("LEADERBOARD", 1);
			assertThat(player.state().at("/question/design/rows/1/0/blocks/0"))
						.isEqualTo(tools.jackson.databind.json.JsonMapper.builder().build().readTree("{\"id\":\"p1\",\"block\":\"media\",\"file\":\"%s\",\"kind\":\"sound\"}".formatted(second)));
		}
		// The history of the closed question names its file, also when it is gone.
		game.finish();
		// Saved in the background.
		await(() -> !json(bo.get("/api/results/played"), 200).path("games").isEmpty());
		var played = json(bo.get("/api/results/played"), 200);
		var history = json(bo.get("/api/results/played/" + played.at("/games/0/gameId").asString()), 200);
		assertThat(history.toString()).contains(first);
	}
}
