package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.ClassPathResource;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import sunquizzed.link.FakeMetube;
import sunquizzed.link.LinkControl;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Links over the API, against a stand-in for MeTube (ADR 0032). */
@Import(LinkApiTest.Control.class)
@ExtendWith(OutputCaptureExtension.class)
// Closed after the class: one more open context is more connections than the database takes.
@DirtiesContext
class LinkApiTest extends AdminTest {

	private static final FakeMetube metube = new FakeMetube();
	private static final Path FOLDER;
	static {
		try {
			FOLDER = Files.createTempDirectory("links");
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
	}

	@TestConfiguration(proxyBeanMethods = false)
	static class Control {

		@Bean
		LinkControl linkControl() {
			return new LinkControl();
		}
	}

	@DynamicPropertySource
	static void links(DynamicPropertyRegistry registry) {
		registry.add("METUBE_ADDRESS", metube::address);
		registry.add("sunquizzed.metube.worker", () -> false);
		registry.add("MEDIA_VIDEO_MB", () -> 50);
		registry.add("sunquizzed.media.folder", FOLDER::toString);
		registry.add("sunquizzed.media.min-free-bytes", () -> 0);
	}

	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Autowired
	LinkControl worker;

	private Browser anna;

	@BeforeEach
	void clean() {
		metube.reset();
		worker.restart();
		jdbc.sql("DELETE FROM link_fetch").update();
		jdbc.sql("DELETE FROM media_use").update();
		jdbc.sql("DELETE FROM media").update();
		jdbc.sql("UPDATE metube SET enabled = true, keeps_files = false").update();
		anna = user("anna");
	}

	private Browser user(String name) {
		var browser = browser();
		browser.logIn(name + "-" + UUID.randomUUID());
		return browser;
	}

	private static byte[] sound() {
		try {
			return new ClassPathResource("media/sound.m4a").getContentAsByteArray();
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
	}

	private static String link(int number) {
		return "https://youtu.be/dQw4w9WgX%02d".formatted(number);
	}

	private String fetch(Browser browser, int number, String as) {
		return json(browser.change("POST", "/api/media/links",
				"{\"url\":\"%s\",\"as\":\"%s\"}".formatted(link(number), as)), 201).path("id").asString();
	}

	private List<JsonNode> links(Browser browser) {
		return json(browser.get("/api/media/links"), 200).path("links").valueStream().toList();
	}

	private String state() {
		JsonNode only = links(anna).getFirst();
		return only.path("state").asString() + (only.has("code") ? " " + only.path("code").asString() : "");
	}

	private int files(Browser browser) {
		return json(browser.get("/api/media"), 200).path("files").size();
	}

	private static JsonNode json(HttpResponse<String> response, int status) {
		assertThat(response.statusCode()).as(response.body()).isEqualTo(status);
		return JSON.readTree(response.body());
	}

	private static void assertProblem(HttpResponse<String> response, int status, String title, String code) {
		var problem = json(response, status);
		assertThat(problem.path("title").asString()).isEqualTo(title);
		assertThat(problem.path("code").asString()).isEqualTo(code);
	}

	private void ticks(int count) {
		for (int i = 0; i < count; i++) {
			worker.tick();
		}
	}

	@Test
	void theAdministratorTurnsItOnAndSeesWhatIsThere() {
		var admin = administrator();
		jdbc.sql("UPDATE metube SET enabled = false").update();
		assertThat(json(admin.get("/api/admin/overview"), 200).path("metube").asBoolean()).isTrue();
		assertThat(json(admin.get("/api/admin/metube"), 200).toString())
				.isEqualTo("{\"on\":false,\"version\":\"2026.12.25\",\"keepsFiles\":false}");
		assertThat(json(anna.get("/api/media"), 200).has("links")).isFalse();
		assertProblem(anna.change("POST", "/api/media/links", "{\"url\":\"%s\",\"as\":\"sound\"}".formatted(link(1))),
				404, "Not Found", "not_found");
		assertProblem(anna.change("PUT", "/api/admin/metube", "{\"on\":true}"), 401, "Unauthorized",
				"admin_login_required");

		assertThat(admin.change("PUT", "/api/admin/metube", "{\"on\":true}").statusCode()).isEqualTo(204);

		assertThat(json(anna.get("/api/media"), 200).path("links").asBoolean()).isTrue();
		assertProblem(browser().get("/api/media/links"), 401, "Unauthorized", "login_required");
		metube.down = true;
		assertThat(json(admin.get("/api/admin/metube"), 200).has("version")).isFalse();
	}

	@Test
	void whatIsSentIsChecked() {
		for (String[] wrong : new String[][] { { "{\"as\":\"sound\"}", "/url", "required" },
				{ "{\"url\":\"http://10.0.0.1/\",\"as\":\"sound\"}", "/url", "invalid" },
				{ "{\"url\":\"%s\",\"as\":\"picture\"}".formatted(link(1)), "/as", "unknown" },
				{ "{\"url\":\"%s\",\"as\":\"sound\",\"from\":1}".formatted(link(1)), "/to", "required" },
				{ "{\"url\":\"%s\",\"as\":\"sound\",\"from\":5,\"to\":5}".formatted(link(1)), "/to", "invalid" },
				{ "{\"url\":\"%s\",\"as\":\"sound\",\"from\":-1,\"to\":5}".formatted(link(1)), "/from",
						"out_of_range" } }) {
			var problem = json(anna.change("POST", "/api/media/links", wrong[0]), 400);
			assertThat(problem.at("/errors/0/pointer").asString()).isEqualTo(wrong[1]);
			assertThat(problem.at("/errors/0/code").asString()).isEqualTo(wrong[2]);
		}
		ticks(1);
		assertThat(metube.added).isEmpty();
	}

	@Test
	void aSoundLandsAmongTheOwnFilesAndLeavesMetube(CapturedOutput log) {
		var made = json(anna.change("POST", "/api/media/links",
				"{\"url\":\"https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x\",\"as\":\"sound\",\"from\":1,\"to\":9}"),
				201);
		assertThat(made.path("state").asString()).isEqualTo("waiting");

		ticks(1);
		JsonNode sent = metube.added.getFirst();
		assertThat(sent.path("url").asString()).isEqualTo("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
		assertThat(sent.path("custom_name_prefix").asString())
				.isEqualTo("sunquizzed-" + made.path("id").asString() + "-");
		assertThat(sent.path("auto_start").asBoolean()).isFalse();
		assertThat(sent.path("clip_start").asDouble()).isEqualTo(1);
		assertThat(sent.path("audio_tags").asString()).isEqualTo("none");
		ticks(1);
		metube.progress(41.4);
		ticks(1);
		JsonNode going = links(anna).getFirst();
		assertThat(going.path("state").asString()).isEqualTo("fetching");
		assertThat(going.path("percent").asInt()).isEqualTo(41);
		assertThat(going.path("title").asString()).isEqualTo("Waterloo...");
		assertThat(going.path("seconds").asInt()).isEqualTo(60);
		metube.finish(sound());
		ticks(1);

		JsonNode done = links(anna).getFirst();
		assertThat(done.path("state").asString()).isEqualTo("done");
		var file = json(anna.get("/api/media"), 200).path("files").get(0);
		assertThat(done.path("file")).isEqualTo(file);
		assertThat(file.path("name").asString()).isEqualTo("Waterloo...");
		ticks(2);
		assertThat(metube.entries).isEmpty();
		assertThat(metube.files).isEmpty();
		assertThat(files(anna)).isEqualTo(1);
		assertThat(log.getOut()).contains("video dQw4w9WgXcQ as sound").doesNotContain("Waterloo");

		pass(Duration.ofHours(25));
		anna = user("anna2");
		ticks(1);
		assertThat(jdbc.sql("SELECT count(*) FROM link_fetch").query(Integer.class).single()).isZero();
	}

	@Test
	void theBestQualityThatFitsIsChosenBeforeAnythingIsDownloaded() {
		metube.duration = 300.0;
		fetch(anna, 1, "video");
		ticks(2);
		assertThat(metube.entries).isEmpty();
		ticks(2);

		assertThat(metube.added).extracting(add -> add.path("quality").asString()).containsExactly("720", "480");
		assertThat(metube.lists).containsValue("queue");
	}

	@Test
	void whatIsTooLongOrHasNoLengthIsNotDownloaded() {
		metube.duration = 525.0;
		fetch(anna, 1, "video");
		ticks(3);
		assertThat(state()).isEqualTo("failed link_too_long");
		assertThat(links(anna).getFirst().path("max").asInt()).isEqualTo(524);
		assertThat(metube.entries).isEmpty();

		pass(Duration.ofSeconds(1));
		metube.duration = 311.0;
		fetch(anna, 2, "sound");
		ticks(3);
		assertThat(links(anna).getFirst().path("max").asInt()).isEqualTo(310);

		pass(Duration.ofSeconds(1));
		metube.duration = null;
		fetch(anna, 3, "sound");
		ticks(3);
		assertThat(state()).isEqualTo("failed link_unavailable");

		pass(Duration.ofSeconds(1));
		metube.duration = 10.0;
		metube.liveStatus = "is_live";
		fetch(anna, 4, "sound");
		ticks(3);
		assertThat(state()).isEqualTo("failed link_unavailable");
		assertThat(files(anna)).isZero();
		assertThat(metube.entries).isEmpty();
	}

	@Test
	void whatMetubeOrTheChecksOfAnUploadRefuseFails() {
		metube.refuses = "Private video\nSign in";
		fetch(anna, 1, "sound");
		ticks(2);
		assertThat(state()).isEqualTo("failed link_unavailable");
		assertThat(metube.entries).isEmpty();

		metube.refuses = null;
		pass(Duration.ofSeconds(1));
		fetch(anna, 2, "sound");
		ticks(2);
		metube.finish("not a sound at all, whatever it says".getBytes());
		ticks(2);
		assertThat(state()).isEqualTo("failed unsupported_file");

		pass(Duration.ofSeconds(1));
		fetch(anna, 3, "sound");
		ticks(2);
		metube.finish(java.util.Arrays.copyOf(sound(), 6 * 1024 * 1024));
		ticks(2);
		assertThat(state()).isEqualTo("failed file_too_large");
		assertThat(files(anna)).isZero();
		assertThat(metube.entries).isEmpty();
		assertThat(metube.files).isEmpty();
	}

	@Test
	void eachHasThreeUnderWayAndThirtyADayAndMetubeTwoOfAll() throws Exception {
		var bo = user("bo");
		var answers = new ArrayList<Integer>();
		try (var threads = java.util.concurrent.Executors.newFixedThreadPool(6)) {
			var tasks = new ArrayList<java.util.concurrent.Future<Integer>>();
			anna.get("/api/account");
			for (int i = 0; i < 6; i++) {
				int number = i;
				tasks.add(threads.submit(() -> anna.change("POST", "/api/media/links",
						"{\"url\":\"%s\",\"as\":\"sound\"}".formatted(link(number))).statusCode()));
			}
			for (var task : tasks) {
				answers.add(task.get());
			}
		}
		assertThat(answers).containsExactlyInAnyOrder(201, 201, 201, 409, 409, 409);
		fetch(bo, 9, "sound");

		ticks(1);

		assertThat(metube.entries).hasSize(2);
		for (JsonNode link : links(anna)) {
			assertThat(anna.change("DELETE", "/api/media/links/" + link.path("id").asString(), null).statusCode())
					.isEqualTo(204);
		}
		assertThat(links(anna)).isEmpty();
		ticks(2);
		assertThat(metube.entries).hasSize(1);

		jdbc.sql("""
				INSERT INTO link_fetch (id, account_id, video, kind, state, quality, in_metube, readded, created_at,
					ended_at, removed)
				SELECT gen_random_uuid(), one.account_id, 'aaaaaaaaaaa', 'sound', 'failed', 'best', false, false,
					one.created_at, one.created_at, true
				FROM (SELECT account_id, created_at FROM link_fetch WHERE removed LIMIT 1) one, generate_series(1, 27)""")
				.update();
		assertProblem(anna.change("POST", "/api/media/links", "{\"url\":\"%s\",\"as\":\"sound\"}".formatted(link(7))),
				409, "Conflict", "too_many_links");
	}

	@Test
	void theSameVideoIsInMetubeOnceAtATimeAlsoWhenSomeoneElseHasIt() {
		var bo = user("bo");
		fetch(anna, 1, "sound");
		pass(Duration.ofSeconds(1));
		anna.get("/api/account");
		fetch(bo, 1, "sound");

		ticks(1);
		assertThat(metube.added).hasSize(1);
		metube.forget();
		// Another of the host's MeTube fetches the same video.
		metube.entries.put("https://www.youtube.com/watch?v=dQw4w9WgX02",
				JSON.createObjectNode()
						.put("custom_name_prefix", "").put("url", "x"));
		metube.lists.put("https://www.youtube.com/watch?v=dQw4w9WgX02", "queue");
		pass(Duration.ofSeconds(1));
		var cleo = user("cleo");
		fetch(cleo, 2, "sound");
		ticks(3);
		assertThat(links(cleo).getFirst().path("state").asString()).isEqualTo("waiting");

		metube.lists.remove("https://www.youtube.com/watch?v=dQw4w9WgX02");
		metube.entries.remove("https://www.youtube.com/watch?v=dQw4w9WgX02");
		pass(Duration.ofSeconds(11));
		ticks(1);
		assertThat(metube.added.getLast().path("url").asString()).endsWith("02");
	}

	@Test
	void metubeThatIsGoneOrSlowEndsAFetch() {
		fetch(anna, 1, "sound");
		ticks(2);
		pass(Duration.ofMinutes(10).plusSeconds(1));
				ticks(2);
		assertThat(jdbc.sql("SELECT code FROM link_fetch").query(String.class).single()).isEqualTo("link_timeout");
		assertThat(metube.entries).isEmpty();

		var bo = user("bo");
		fetch(bo, 2, "sound");
		ticks(1);
		metube.down = true;
		ticks(1);
		pass(Duration.ofSeconds(59));
		ticks(1);
		assertThat(links(bo).getFirst().path("state").asString()).isEqualTo("waiting");
		pass(Duration.ofSeconds(1));
		ticks(1);
		assertThat(links(bo).getFirst().path("code").asString()).isEqualTo("metube_unavailable");
		metube.down = false;
		ticks(2);
		assertThat(metube.entries).isEmpty();
	}

	@Test
	void anEntryThatMetubeLosesIsAddedAgainOnce() {
		fetch(anna, 1, "sound");
		ticks(1);
		metube.forget();
		ticks(1);
		assertThat(metube.added).hasSize(2);
		metube.forget();
		ticks(2);

		assertThat(state()).isEqualTo("failed metube_unavailable");
		assertThat(metube.added).hasSize(2);
	}

	@Test
	void turnedOffOrDeletedNothingStaysInMetube() {
		fetch(anna, 1, "sound");
		var bo = user("bo");
		fetch(bo, 2, "sound");
		ticks(2);
		assertThat(metube.entries).hasSize(2);
		assertThat(bo.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
		ticks(2);
		assertThat(metube.entries).hasSize(1);

		assertThat(administrator().change("PUT", "/api/admin/metube", "{\"on\":false}").statusCode()).isEqualTo(204);

		assertThat(state()).isEqualTo("failed metube_unavailable");
		ticks(2);
		assertThat(metube.entries).isEmpty();
	}

	@Test
	void aFileNameThatLeadsElsewhereEndsTheFetchAtOnce() {
		fetch(anna, 1, "sound");
		ticks(2);
		metube.finish(sound());
		metube.entries.values().forEach(entry -> entry.put("filename", "../secret"));
		ticks(1);

		assertThat(state()).isEqualTo("failed metube_unavailable");
		ticks(2);
		assertThat(metube.entries).isEmpty();
	}

	@Test
	void aDoneFetchWhoseFileIsDeletedLeavesTheList() {
		fetch(anna, 1, "sound");
		ticks(2);
		metube.finish(sound());
		ticks(1);
		String file = links(anna).getFirst().at("/file/file").asString();

		assertThat(anna.change("DELETE", "/api/media/" + file, null).statusCode()).isEqualTo(204);

		assertThat(links(anna)).isEmpty();
	}

	@Test
	void aMetubeThatKeepsFilesIsTold() {
		metube.keepsFiles = true;
		fetch(anna, 1, "sound");
		ticks(2);
		metube.finish(sound());
		ticks(3);

		assertThat(json(administrator().get("/api/admin/metube"), 200).path("keepsFiles").asBoolean()).isTrue();
	}

	/** Where a restart can come: between any two steps, and within the two that write twice. */
	@Test
	void aRestartAtEachStepEndsWithTheFileOnceAndNothingInMetube() {
		fetch(anna, 1, "sound");
		for (int i = 0; i < 8; i++) {
			worker.restart();
			ticks(1);
			if (metube.lists.containsValue("queue")) {
				metube.finish(sound());
			}
		}
		assertThat(state()).isEqualTo("done");
		assertThat(files(anna)).isEqualTo(1);
		assertThat(metube.entries).isEmpty();

		// Stored, but not yet said to be done.
		jdbc.sql("UPDATE link_fetch SET state = 'saving', ended_at = NULL, in_metube = true").update();
		ticks(1);
		jdbc.sql("UPDATE link_fetch SET state = 'saving', ended_at = NULL").update();
		worker.restart();
		ticks(2);
		assertThat(files(anna)).isEqualTo(1);

		// Said to be in MeTube, which never got it.
		pass(Duration.ofSeconds(1));
		fetch(anna, 2, "sound");
		jdbc.sql("UPDATE link_fetch SET in_metube = true, added_at = created_at WHERE state = 'waiting'").update();
		worker.restart();
		ticks(1);
		assertThat(metube.entries).hasSize(1);
		ticks(1);
		metube.finish(sound());
		ticks(3);
		assertThat(files(anna)).isEqualTo(2);
		assertThat(metube.entries).isEmpty();
	}
}
