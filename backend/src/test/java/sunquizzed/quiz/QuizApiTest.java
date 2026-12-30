package sunquizzed.quiz;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.io.IOException;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.account.TestHost;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Testcontainers
@ExtendWith(OutputCaptureExtension.class)
@Import(QuizApiTest.Time.class)
class QuizApiTest extends PostgresTest {

	private static final String MULTIPLE = "0d7835a3-52f2-4291-9a76-09498e903d3f";
	private static final String TRUE_OR_FALSE = "aa69e2f4-b35f-41c8-ab8b-4b4d17367812";
	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
		TestHost.settings(registry);
	}

	@TestConfiguration(proxyBeanMethods = false)
	static class Time {

		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock();
		}
	}

	static class MutableClock extends Clock {

		volatile Instant now = Instant.parse("2026-12-27T10:15:30Z");

		@Override
		public Instant instant() {
			return now;
		}

		@Override
		public ZoneId getZone() {
			return ZoneOffset.UTC;
		}

		@Override
		public Clock withZone(ZoneId zone) {
			return this;
		}
	}

	private TestHost host;

	@Autowired
	private QuizCopies copies;

	@Autowired
	private JdbcClient jdbc;

	@Autowired
	private MutableClock clock;

	@BeforeEach
	void empty() {
		jdbc.sql("DELETE FROM quiz").update();
		clock.now = Instant.parse("2026-12-27T10:15:30Z");
		host = TestHost.logIn(port(), clock);
	}

	@Test
	void theBuiltInTypesAreListedAsDocumented() throws Exception {
		var response = call("GET", "/api/question-types", null);

		assertThat(response.statusCode()).isEqualTo(200);
		assertThat(JSON.readTree(response.body())).isEqualTo(JSON.readTree("""
				{"questionTypes":[
				 {"id":"0d7835a3-52f2-4291-9a76-09498e903d3f","name":"Multiple choice","own":false,"hidden":false,
				  "content":[{"block":"text"}],
				  "input":{"block":"choice","multiple":true},
				  "scoring":{"block":"choice-match"}},
				 {"id":"aa69e2f4-b35f-41c8-ab8b-4b4d17367812","name":"True or false","own":false,"hidden":false,
				  "content":[{"block":"text"}],
				  "input":{"block":"choice","multiple":false,
				   "options":[{"id":"true","text":"True"},{"id":"false","text":"False"}]},
				  "scoring":{"block":"choice-match"}},
				 {"id":"5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25","name":"Pick one","own":false,"hidden":false,
				  "content":[{"block":"text"}],
				  "input":{"block":"choice","multiple":false},
				  "scoring":{"block":"choice-match"}},
				 {"id":"c4f2a9d6-3b71-4e58-9a0c-7d15e8b2f634","name":"Free text","own":false,"hidden":false,
				  "content":[{"block":"text"}],
				  "input":{"block":"free-text"},
				  "scoring":{"block":"text-match"}},
				 {"id":"5b0e6a41-9d2c-4f6e-b1a7-3c8d2e9f4a10","name":"Multiple choice with a file","own":false,"hidden":false,
				  "content":[{"block":"text"},{"block":"media"}],
				  "input":{"block":"choice","multiple":true},
				  "scoring":{"block":"choice-match"}},
				 {"id":"7a3f1c58-2e94-4b07-9c6d-1f5a8b0d3e72","name":"True or false with a file","own":false,"hidden":false,
				  "content":[{"block":"text"},{"block":"media"}],
				  "input":{"block":"choice","multiple":false,
				   "options":[{"id":"true","text":"True"},{"id":"false","text":"False"}]},
				  "scoring":{"block":"choice-match"}},
				 {"id":"9d4b2e07-6c1a-43f8-a5e2-8b7c0d1f6a35","name":"Pick one with a file","own":false,"hidden":false,
				  "content":[{"block":"text"},{"block":"media"}],
				  "input":{"block":"choice","multiple":false},
				  "scoring":{"block":"choice-match"}},
				 {"id":"e1c7a930-4f5b-4d26-8e1b-6a2f9c3d5b84","name":"Free text with a file","own":false,"hidden":false,
				  "content":[{"block":"text"},{"block":"media"}],
				  "input":{"block":"free-text"},
				  "scoring":{"block":"text-match"}},
				 {"id":"3e9a6b12-8d45-4c7f-9a21-5f0b7c3e8d64","name":"Pairing","own":false,"hidden":false,
				  "content":[{"block":"text"}],
				  "input":{"block":"pairing"},
				  "scoring":{"block":"pair-match"}},
				 {"id":"b84d1f07-2a6c-4e93-8c5a-91d7e0a4f23b","name":"Pairing with a file","own":false,"hidden":false,
				  "content":[{"block":"text"},{"block":"media"}],
				  "input":{"block":"pairing"},
				  "scoring":{"block":"pair-match"}},
				 {"id":"7c1e5a90-3b64-4d2f-9e18-a05d6f2b8c31","name":"True or false","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"media"}]}],[{"id":"a3","blocks":[{"id":"b3","block":"text","text":"True"},{"id":"b4","block":"text","text":"False"}]}]],"asks":[{"id":"k1","do":"click","blocks":["b3","b4"],"pick":"one"}]}},
				 {"id":"d2f80b47-6a1c-4e95-8b73-1c9e4a7f5d62","name":"Pick the right answer","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"text"},{"id":"b3","block":"text"},{"id":"b4","block":"text"},{"id":"b5","block":"text"}]}]],"asks":[{"id":"k1","do":"click","blocks":["b2","b3","b4","b5"],"pick":"one"}]}},
				 {"id":"4b96e3d8-0f52-47ac-a6c1-e83b7d15f9a0","name":"Pick the right picture","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"media"},{"id":"b3","block":"media"},{"id":"b4","block":"media"},{"id":"b5","block":"media"}]}]],"asks":[{"id":"k1","do":"click","blocks":["b2","b3","b4","b5"],"pick":"one"}]}},
				 {"id":"f05a7c26-91de-4b38-b4f7-52d8c06e3a19","name":"Picture beside the answers","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"media"}]},{"id":"a3","blocks":[{"id":"b3","block":"text"},{"id":"b4","block":"text"},{"id":"b5","block":"text"}]}]],"asks":[{"id":"k1","do":"click","blocks":["b3","b4","b5"],"pick":"one"}]}},
				 {"id":"6bb34e90-1363-486d-a292-ede9e9421bfa","name":"Pin on the map","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"map","view":{"west":-180.0,"south":-60.0,"east":180.0,"north":80.0},"layers":["borders"]}]}]],"asks":[{"id":"k1","do":"pin","blocks":["b2"]}]}},
				 {"id":"597ea1de-b2e1-47f0-8bc0-26ff50c78802","name":"Name on the map","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"map","view":{"west":-180.0,"south":-60.0,"east":180.0,"north":80.0},"layers":["borders"]}]}]],"asks":[{"id":"k1","do":"name","blocks":["b2"]}]}},
				 {"id":"faddf717-1524-4554-9bb6-dc9a24a08fbd","name":"Write the answer","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"field"}]}]],"asks":[{"id":"k1","do":"type","blocks":["b2"]}]}},
				 {"id":"7c2a35f5-2903-402c-aaaa-d74e5609bdaf","name":"Place on a scale","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"scale","min":0.0,"max":100.0},{"id":"b3","block":"text"},{"id":"b4","block":"text"},{"id":"b5","block":"text"}]}]],"asks":[{"id":"k1","do":"place","blocks":["b3","b4","b5"],"rule":"near","on":"b2"}]}},
				 {"id":"84a175a1-edf5-4947-80e9-331dd3987e9d","name":"Clues","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"},{"id":"b2","block":"text","step":2},{"id":"b3","block":"text","step":3}]}],[{"id":"a2","blocks":[{"id":"b4","block":"field"}]}]],"asks":[{"id":"k1","do":"type","blocks":["b4"]}]}},
				 {"id":"d82a8edc-3885-496b-83fa-496eb8167181","name":"Make pairs","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"text"},{"id":"b3","block":"text"},{"id":"b4","block":"text"}]},{"id":"a3","blocks":[{"id":"b5","block":"text"},{"id":"b6","block":"text"},{"id":"b7","block":"text"}]}]],"asks":[{"id":"k1","do":"drag","blocks":["b5","b6","b7"],"to":["b2","b3","b4"]}]}},
				 {"id":"ce04529c-84e7-40cf-80e6-fc73316a634a","name":"Sort into groups","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"text"}]},{"id":"a3","blocks":[{"id":"b3","block":"text"}]}],[{"id":"a4","blocks":[{"id":"b4","block":"text"},{"id":"b5","block":"text"},{"id":"b6","block":"text"},{"id":"b7","block":"text"}]}]],"asks":[{"id":"k1","do":"drag","blocks":["b4","b5","b6","b7"],"to":["a2","a3"]}]}},
				 {"id":"82d5acdf-f82c-44ff-b99f-14a6cc9a1ab5","name":"Listen and answer","own":false,"hidden":false,
				  "design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],[{"id":"a2","blocks":[{"id":"b2","block":"media","kind":"sound"}]}],[{"id":"a3","blocks":[{"id":"b3","block":"field"}]}]],"asks":[{"id":"k1","do":"type","blocks":["b3"]}]}}]}"""));
	}

	@Test
	void aPickOneQuestionHasExactlyOneCorrectOption() throws Exception {
		String quiz = create("q");
		String question = """
				{"id":"%s","typeId":"5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25","timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1000,
				 "content":[{"text":"Capital of Norway?"}],
				 "input":{"options":[{"id":"a","text":"Oslo"},{"id":"b","text":"Bergen"}]},
				 "scoring":{"correct":%%s}}""".formatted(UUID.randomUUID());

		assertFaults(add(quiz, 1, question.formatted("[]")),
				"{\"pointer\":\"/scoring/correct\",\"code\":\"too_few\",\"params\":{\"min\":1}}");
		assertFaults(add(quiz, 1, question.formatted("[\"a\",\"b\"]")),
				"{\"pointer\":\"/scoring/correct\",\"code\":\"too_many\",\"params\":{\"max\":1}}");
		var added = add(quiz, 1, question.formatted("[\"a\"]"));
		assertThat(added.statusCode()).as(added.body()).isEqualTo(201);
	}

	@Test
	void theDatabaseRefusesAnotherFormatAndTheDeletionOfAUsedType() throws Exception {
		assertThatThrownBy(() -> jdbc.sql("""
				INSERT INTO question_type VALUES (gen_random_uuid(), 'x', '{}', 2, now())""").update())
				.isInstanceOf(DataIntegrityViolationException.class);

		add(create("q"), 1, question(UUID.randomUUID()));

		assertThatThrownBy(() -> jdbc.sql("UPDATE question SET format = 2").update())
				.isInstanceOf(DataIntegrityViolationException.class);
		assertThatThrownBy(() -> jdbc.sql("DELETE FROM question_type WHERE id = ?::uuid").param(MULTIPLE).update())
				.isInstanceOf(DataIntegrityViolationException.class);
	}

	@Test
	void aQuizIsCreatedReadRenamedListedAndDeleted() throws Exception {
		var created = call("POST", "/api/quizzes", "{\"title\":\"Huvudstäder\"}");
		assertThat(created.statusCode()).isEqualTo(201);
		String id = json(created).path("id").asString();
		assertThat(json(created)).isEqualTo(JSON.readTree("""
				{"id":"%s","title":"Huvudstäder","timing":"speed","playback":"host","version":1,"updatedAt":"2026-12-27T10:15:30Z","questions":[]}"""
				.formatted(id)));

		clock.now = clock.now.plusSeconds(10);
		String other = create("other");
		assertThat(json(get("/api/quizzes")).at("/quizzes/0/id").asString()).isEqualTo(other);

		clock.now = clock.now.plusSeconds(10);
		var renamed = call("PATCH", "/api/quizzes/" + id + "?version=1", "{\"title\":\"  New  \"}");
		assertThat(renamed.statusCode()).isEqualTo(200);
		assertThat(json(renamed).path("title").asString()).isEqualTo("  New  ");
		assertThat(json(renamed).path("version").asInt()).isEqualTo(2);
		assertThat(json(get("/api/quizzes/" + id))).isEqualTo(json(renamed));
		assertThat(json(get("/api/quizzes"))).isEqualTo(JSON.readTree("""
				{"quizzes":[
				 {"id":"%s","title":"  New  ","version":2,"updatedAt":"2026-12-27T10:15:50Z","questionCount":0},
				 {"id":"%s","title":"other","version":1,"updatedAt":"2026-12-27T10:15:40Z","questionCount":0}]}"""
				.formatted(id, other)));

		var deleted = call("DELETE", "/api/quizzes/" + id + "?version=2", null);
		assertThat(deleted.statusCode()).isEqualTo(204);
		assertThat(deleted.body()).isEmpty();
		assertQuizNotFound(get("/api/quizzes/" + id));
		assertQuizNotFound(call("DELETE", "/api/quizzes/" + id + "?version=2", null));
	}

	@Test
	void questionsAreAddedReplacedAndDeletedAndKeepTheirValues() throws Exception {
		String quiz = create("q");
		UUID first = UUID.randomUUID();
		UUID second = UUID.randomUUID();

		var added = add(quiz, 1, """
				{"id":"%s","typeId":"%s","timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1000,"extra":1,
				 "content":[{"text":"Which are capitals? \\ud83d\\ude00","extra":1}],
				 "input":{"options":[{"id":"b","text":"Oslo"},{"id":"a","text":"Bergen"}]},
				 "scoring":{"correct":["b"]}}""".formatted(first, MULTIPLE));
		assertThat(added.statusCode()).as(added.body()).isEqualTo(201);
		var both = add(quiz, 2, """
				{"id":"%s","typeId":"%s","timeLimitSeconds":5,"readingTimeSeconds":0,"maxPoints":0,
				 "content":[{"text":"Oslo is in Norway"}],
				 "input":{"options":[]},"scoring":{"correct":["true"]}}""".formatted(second, TRUE_OR_FALSE));
		assertThat(json(both)).isEqualTo(JSON.readTree("""
				{"id":"%s","title":"q","timing":"speed","playback":"host","version":3,"updatedAt":"2026-12-27T10:15:30Z","questions":[
				 {"id":"%s","typeId":"%s","timing":null,"timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1000,
				  "content":[{"text":"Which are capitals? \\ud83d\\ude00"}],
				  "input":{"options":[{"id":"b","text":"Oslo"},{"id":"a","text":"Bergen"}]},
				  "scoring":{"correct":["b"]}},
				 {"id":"%s","typeId":"%s","timing":null,"timeLimitSeconds":5,"readingTimeSeconds":0,"maxPoints":0,
				  "content":[{"text":"Oslo is in Norway"}],
				  "input":{},"scoring":{"correct":["true"]}}]}"""
				.formatted(quiz, first, MULTIPLE, second, TRUE_OR_FALSE)));
		assertThat(json(get("/api/quizzes/" + quiz))).isEqualTo(json(both));
		assertThat(json(get("/api/quizzes")).at("/quizzes/0/questionCount").asInt()).isEqualTo(2);

		// Another type, and an id in the body that is ignored whatever it holds.
		var replaced = call("PUT", "/api/quizzes/" + quiz + "/questions/" + first + "?version=3", """
				{"id":7,"typeId":"%s","timeLimitSeconds":120,"readingTimeSeconds":60,"maxPoints":2000,
				 "content":[{"text":"Changed"}],"input":{},"scoring":{"correct":["false"]}}"""
				.formatted(TRUE_OR_FALSE));
		assertThat(replaced.statusCode()).as(replaced.body()).isEqualTo(200);
		assertThat(json(replaced).path("version").asInt()).isEqualTo(4);
		assertThat(ids(json(replaced))).containsExactly(first, second);
		assertThat(json(replaced).at("/questions/0/typeId").asString()).isEqualTo(TRUE_OR_FALSE);
		assertThat(json(replaced).at("/questions/0/content/0/text").asString()).isEqualTo("Changed");
		assertThat(json(replaced).at("/questions/0/readingTimeSeconds").asInt()).isEqualTo(60);

		var removed = call("DELETE", "/api/quizzes/" + quiz + "/questions/" + first + "?version=4", null);
		assertThat(removed.statusCode()).isEqualTo(200);
		assertThat(ids(json(removed))).containsExactly(second);

		// A new question is still last after a deletion.
		UUID third = UUID.randomUUID();
		assertThat(ids(json(add(quiz, 5, question(third))))).containsExactly(second, third);

		assertThat(call("DELETE", "/api/quizzes/" + quiz + "?version=6", null).statusCode()).isEqualTo(204);
		assertThat(jdbc.sql("SELECT count(*) FROM question").query(Integer.class).single()).isZero();
	}

	@Test
	void aQuizAndItsQuestionsHaveATiming() throws Exception {
		String quiz = create("q");
		String path = "/api/quizzes/" + quiz;
		UUID follows = UUID.randomUUID();
		UUID own = UUID.randomUUID();
		add(quiz, 1, question(follows));
		add(quiz, 2, withTiming(question(own), "\"limit\""));

		var changed = call("PATCH", path + "?version=3", "{\"timing\":\"none\"}");

		assertThat(changed.statusCode()).as(changed.body()).isEqualTo(200);
		assertThat(json(changed).path("title").asString()).isEqualTo("q");
		assertThat(json(changed).path("timing").asString()).isEqualTo("none");
		assertThat(json(changed).path("version").asInt()).isEqualTo(4);
		// The question that follows the quiz stays null: it is not given a copy of the default.
		assertThat(json(changed).at("/questions/0/timing").isNull()).isTrue();
		assertThat(json(changed).at("/questions/1/timing").asString()).isEqualTo("limit");
		assertThat(json(get(path))).isEqualTo(json(changed));
		assertThat(playedTimings(quiz)).containsExactly(Timing.NONE, Timing.LIMIT);

		// A title alone keeps the timing, and both may be changed at once.
		var renamed = call("PATCH", path + "?version=4", "{\"title\":\"t\",\"timing\":null}");
		assertThat(json(renamed).path("timing").asString()).isEqualTo("none");
		var both = call("PATCH", path + "?version=5", "{\"title\":\"u\",\"timing\":\"limit\"}");
		assertThat(json(both).path("title").asString()).isEqualTo("u");
		assertThat(json(both).path("timing").asString()).isEqualTo("limit");

		// Replacing sets the question's own timing, or takes it away again.
		call("PUT", path + "/questions/" + follows + "?version=6", withTiming(question(follows), "\"speed\""));
		var replaced = call("PUT", path + "/questions/" + own + "?version=7", withTiming(question(own), "null"));
		assertThat(json(replaced).at("/questions/0/timing").asString()).isEqualTo("speed");
		assertThat(json(replaced).at("/questions/1/timing").isNull()).isTrue();
		call("PATCH", path + "?version=8", "{\"timing\":\"none\"}");
		assertThat(playedTimings(quiz)).containsExactly(Timing.SPEED, Timing.NONE);
		var unset = call("PUT", path + "/questions/" + follows + "?version=9", question(follows));
		assertThat(json(unset).at("/questions/0/timing").isNull()).isTrue();
	}

	@ParameterizedTest
	@ValueSource(strings = { "\"fast\"", "\"SPEED\"", "\"\"", "0", "true", "[]", "{}" })
	void anyOtherTimingIsMalformed(String timing) throws Exception {
		String quiz = create("q");
		UUID id = UUID.randomUUID();
		add(quiz, 1, question(id));
		String path = "/api/quizzes/" + quiz;

		assertMalformed(call("PATCH", path + "?version=2", "{\"timing\":%s}".formatted(timing)));
		assertMalformed(call("PATCH", path + "?version=2", "{\"title\":\"t\",\"timing\":%s}".formatted(timing)));
		assertMalformed(add(quiz, 2, withTiming(question(UUID.randomUUID()), timing)));
		assertMalformed(call("PUT", path + "/questions/" + id + "?version=2", withTiming(question(id), timing)));
		assertThat(json(get(path)).path("version").asInt()).isEqualTo(2);
	}

	@Test
	void aChangeOfNothingNeedsATitle() throws Exception {
		String path = "/api/quizzes/" + create("q");

		for (String body : List.of("{}", "{\"title\":null,\"timing\":null}", "{\"title\":\" \",\"timing\":\"none\"}")) {
			assertFaults(call("PATCH", path + "?version=1", body), "{\"pointer\":\"/title\",\"code\":\"required\"}");
		}
		assertThat(json(get(path)).path("timing").asString()).isEqualTo("speed");
	}

	@Test
	void theTimeLimitIsRequiredAlsoWithoutOne() throws Exception {
		String quiz = create("q");

		assertFaults(add(quiz, 1, withTiming(question(UUID.randomUUID()), "\"none\"")
				.replace("\"timeLimitSeconds\":20,", "")),
				"{\"pointer\":\"/timeLimitSeconds\",\"code\":\"required\"}");
	}

	@Test
	void theDatabaseRefusesAnotherTiming() throws Exception {
		add(create("q"), 1, question(UUID.randomUUID()));

		for (String sql : List.of("UPDATE quiz SET timing = 'fast'", "UPDATE quiz SET timing = NULL",
				"UPDATE question SET timing = 'fast'")) {
			assertThatThrownBy(() -> jdbc.sql(sql).update()).as(sql)
					.isInstanceOf(DataIntegrityViolationException.class);
		}
	}

	@Test
	void aChangeOfTheTimeBonusMovesTheQuestionsThatHaveTheDefaultPoints() throws Exception {
		String quiz = create("q");
		String path = "/api/quizzes/" + quiz;
		add(quiz, 1, question(UUID.randomUUID()));
		add(quiz, 2, withTiming(question(UUID.randomUUID()).replace("1000", "500"), "\"speed\""));
		add(quiz, 3, withTiming(question(UUID.randomUUID()), "\"speed\""));
		add(quiz, 4, question(UUID.randomUUID()).replace("1000", "1"));

		// Whatever a question's own timing is: the quiz decides.
		assertThat(points(call("PATCH", path + "?version=5", "{\"timing\":\"limit\"}"))).containsExactly(1, 500, 1, 1);
		// No change of the bonus, so none of the points.
		call("PUT", path + "/questions/" + ids(json(get(path))).get(3) + "?version=6",
				question(ids(json(get(path))).get(3)));
		assertThat(points(call("PATCH", path + "?version=7", "{\"timing\":\"none\"}"))).containsExactly(1, 500, 1, 1000);
		assertThat(points(call("PATCH", path + "?version=8", "{\"title\":\"t\"}"))).containsExactly(1, 500, 1, 1000);
		assertThat(points(call("PATCH", path + "?version=9", "{\"timing\":\"speed\"}")))
				.containsExactly(1000, 500, 1000, 1000);
	}

	private static List<Integer> points(HttpResponse<String> response) {
		return json(response).path("questions").valueStream().map(question -> question.path("maxPoints").asInt()).toList();
	}

	private List<Timing> playedTimings(String quiz) {
		UUID owner = jdbc.sql("SELECT owner_id FROM quiz WHERE id = ?::uuid").param(quiz).query(UUID.class).single();
		return copies.playableCopy(UUID.fromString(quiz), owner).questions().stream()
				.map(QuizCopy.Question::timing)
				.toList();
	}

	private static String withTiming(String question, String timing) {
		return question.replaceFirst("\\{", "{\"timing\":" + timing + ",");
	}

	@Test
	void reorderingKeepsEveryQuestionExactlyOnce() throws Exception {
		String quiz = create("q");
		List<UUID> ids = IntStream.range(0, 4).mapToObj(i -> UUID.randomUUID()).toList();
		for (int i = 0; i < 4; i++) {
			add(quiz, i + 1, question(ids.get(i)));
		}
		List<UUID> reversed = ids.reversed();

		var response = order(quiz, 5, reversed);

		assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
		assertThat(ids(json(response))).containsExactlyElementsOf(reversed);
		assertThat(json(response).path("version").asInt()).isEqualTo(6);

		var repeated = new ArrayList<>(ids);
		repeated.set(3, ids.get(0));
		var extra = new ArrayList<>(ids);
		extra.add(ids.get(0));
		var foreign = new ArrayList<>(ids);
		foreign.set(3, UUID.randomUUID());
		for (List<UUID> wrong : List.of(ids.subList(0, 3), repeated, extra, foreign, List.<UUID>of())) {
			assertFaults(order(quiz, 6, wrong), "{\"pointer\":\"/questionIds\",\"code\":\"mismatch\"}");
		}
		var after = json(get("/api/quizzes/" + quiz));
		assertThat(ids(after)).containsExactlyElementsOf(reversed);
		assertThat(after.path("version").asInt()).isEqualTo(6);
	}

	@Test
	void aQuizHoldsAtMost100Questions() throws Exception {
		String quiz = create("q");
		for (int i = 0; i < 99; i++) {
			assertThat(add(quiz, i + 1, question(UUID.randomUUID())).statusCode()).isEqualTo(201);
		}
		UUID last = UUID.randomUUID();
		assertThat(add(quiz, 100, question(last)).statusCode()).isEqualTo(201);

		assertFaults(add(quiz, 101, question(UUID.randomUUID())),
				"{\"pointer\":\"\",\"code\":\"too_many\",\"params\":{\"max\":100}}");
		assertFaults(add(quiz, 101, question(last)),
				"{\"pointer\":\"\",\"code\":\"too_many\",\"params\":{\"max\":100}}",
				"{\"pointer\":\"/id\",\"code\":\"duplicate\"}");
		assertThat(json(get("/api/quizzes/" + quiz)).path("questions").size()).isEqualTo(100);
	}

	@Test
	void anIdIsNeverStoredTwice() throws Exception {
		String quiz = create("q");
		String other = create("other");
		UUID id = UUID.randomUUID();
		add(quiz, 1, question(id));

		assertFaults(add(quiz, 2, question(id)), "{\"pointer\":\"/id\",\"code\":\"duplicate\"}");
		assertFaults(add(other, 1, question(id)), "{\"pointer\":\"/id\",\"code\":\"duplicate\"}");
		assertFaults(add(other, 1, question(id).replace(id.toString(), id.toString().toUpperCase())),
				"{\"pointer\":\"/id\",\"code\":\"duplicate\"}");
		// The retry of a request whose response was lost.
		assertChanged(add(quiz, 1, question(id)));

		assertThat(json(get("/api/quizzes/" + quiz)).path("version").asInt()).isEqualTo(2);
		assertThat(json(get("/api/quizzes/" + other)).path("version").asInt()).isEqualTo(1);
		assertThat(jdbc.sql("SELECT count(*) FROM question").query(Integer.class).single()).isEqualTo(1);
	}

	@Test
	void errorsAreReportedInTheOrderOfTheContract() throws Exception {
		String quiz = create("q");
		UUID id = UUID.randomUUID();
		add(quiz, 1, question(id));
		String missing = "/api/quizzes/" + UUID.randomUUID();
		String invalid = "{}";

		// The request comes before the quiz.
		assertThat(json(call("POST", missing + "/questions?version=1", invalid)).path("code").asString())
				.isEqualTo("validation_failed");
		assertThat(json(call("PATCH", missing + "?version=1", invalid)).path("code").asString())
				.isEqualTo("validation_failed");
		// The quiz comes before its version and its questions.
		assertQuizNotFound(call("POST", missing + "/questions?version=9", question(id)));
		assertQuizNotFound(call("PUT", missing + "/questions/" + id + "?version=9", question(id)));
		assertQuizNotFound(call("PUT", missing + "/question-order?version=9", "{\"questionIds\":[]}"));
		// The version comes before what depends on stored questions.
		assertChanged(order(quiz, 1, List.of()));
		assertChanged(add(quiz, 1, question(id)));
		assertChanged(call("PUT", "/api/quizzes/" + quiz + "/questions/" + UUID.randomUUID() + "?version=1",
				question(id)));
		assertChanged(call("DELETE", "/api/quizzes/" + quiz + "/questions/" + UUID.randomUUID() + "?version=1",
				null));
		assertChanged(call("PATCH", "/api/quizzes/" + quiz + "?version=1", "{\"title\":\"t\"}"));
		assertChanged(call("DELETE", "/api/quizzes/" + quiz + "?version=3", null));

		String notFound = "/api/quizzes/" + quiz + "/questions/" + UUID.randomUUID() + "?version=2";
		assertProblem(call("PUT", notFound, question(id)), 404, "Not Found", "question_not_found");
		assertProblem(call("DELETE", notFound, null), 404, "Not Found", "question_not_found");
		assertThat(json(get("/api/quizzes/" + quiz)).path("version").asInt()).isEqualTo(2);
	}

	@Test
	void aQuestionOfAnotherQuizCannotBeReached() throws Exception {
		String quiz = create("q");
		String other = create("other");
		UUID id = UUID.randomUUID();
		add(quiz, 1, question(id));
		String path = "/api/quizzes/" + other + "/questions/" + id + "?version=1";

		assertProblem(call("PUT", path, question(id)), 404, "Not Found", "question_not_found");
		assertProblem(call("DELETE", path, null), 404, "Not Found", "question_not_found");
		assertThat(ids(json(get("/api/quizzes/" + quiz)))).containsExactly(id);
	}

	@Test
	void everyFaultOfAQuestionIsListed() throws Exception {
		String quiz = create("q");

		assertFaults(add(quiz, 1, """
				{"typeId":"%s","timeLimitSeconds":4,"content":[{"text":" "}],
				 "input":{"options":[{"id":"a","text":"A"}]},"scoring":{"correct":["z"]}}""".formatted(MULTIPLE)),
				"{\"pointer\":\"/id\",\"code\":\"required\"}",
				"{\"pointer\":\"/timeLimitSeconds\",\"code\":\"out_of_range\",\"params\":{\"min\":5,\"max\":120}}",
				"{\"pointer\":\"/readingTimeSeconds\",\"code\":\"required\"}",
				"{\"pointer\":\"/maxPoints\",\"code\":\"required\"}",
				"{\"pointer\":\"/content/0/text\",\"code\":\"required\"}",
				"{\"pointer\":\"/input/options\",\"code\":\"too_few\",\"params\":{\"min\":2}}",
				"{\"pointer\":\"/scoring/correct/0\",\"code\":\"unknown\"}");
		assertFaults(add(quiz, 1, "{\"id\":\"\",\"typeId\":\"" + UUID.randomUUID()
				+ "\",\"timeLimitSeconds\":20,\"readingTimeSeconds\":0,\"maxPoints\":1,\"content\":[null],\"input\":5}"),
				"{\"pointer\":\"/id\",\"code\":\"required\"}",
				"{\"pointer\":\"/typeId\",\"code\":\"unknown\"}",
				"{\"pointer\":\"/content/0\",\"code\":\"required\"}",
				"{\"pointer\":\"/scoring\",\"code\":\"required\"}");
		// Neither a design nor a type.
		assertFaults(add(quiz, 1, "{}"),
				"{\"pointer\":\"/id\",\"code\":\"required\"}",
				"{\"pointer\":\"/design\",\"code\":\"invalid\"}",
				"{\"pointer\":\"/timeLimitSeconds\",\"code\":\"required\"}",
				"{\"pointer\":\"/readingTimeSeconds\",\"code\":\"required\"}",
				"{\"pointer\":\"/maxPoints\",\"code\":\"required\"}");
		assertFaults(call("POST", "/api/quizzes", "{\"title\":\"a\\u0000\"}"),
				"{\"pointer\":\"/title\",\"code\":\"invalid\"}");
		assertThat(jdbc.sql("SELECT count(*) FROM question").query(Integer.class).single()).isZero();
	}

	@ParameterizedTest
	@ValueSource(strings = { "", "null", "[]", "5", "\"\"", "{", "{}x", "{\"id\":5}", "{\"id\":\"x\"}",
			"{\"id\":\"1-1-1-1-1\"}", "{\"id\":{}}", "{\"typeId\":\"x\"}", "{\"typeId\":[]}",
			"{\"timeLimitSeconds\":20.5}", "{\"timeLimitSeconds\":\"20\"}", "{\"timeLimitSeconds\":true}",
			"{\"readingTimeSeconds\":1.5}", "{\"readingTimeSeconds\":\"3\"}",
			"{\"maxPoints\":99999999999}", "{\"maxPoints\":1e400}", "{\"content\":{}}", "{\"content\":\"x\"}",
			"{\"typeId\":\"0d7835a3-52f2-4291-9a76-09498e903d3f\",\"content\":[5]}",
			"{\"typeId\":\"0d7835a3-52f2-4291-9a76-09498e903d3f\",\"content\":[{\"text\":5}]}",
			"{\"typeId\":\"0d7835a3-52f2-4291-9a76-09498e903d3f\",\"content\":[\"\"]}",
			"{\"typeId\":\"0d7835a3-52f2-4291-9a76-09498e903d3f\",\"input\":\"\"}",
			"{\"typeId\":\"0d7835a3-52f2-4291-9a76-09498e903d3f\",\"input\":[]}",
			"{\"typeId\":\"aa69e2f4-b35f-41c8-ab8b-4b4d17367812\",\"input\":[]}",
			"{\"typeId\":\"aa69e2f4-b35f-41c8-ab8b-4b4d17367812\",\"input\":5}",
			"{\"typeId\":\"0d7835a3-52f2-4291-9a76-09498e903d3f\",\"scoring\":{\"correct\":\"a\"}}",
			"{\"typeId\":\"0d7835a3-52f2-4291-9a76-09498e903d3f\",\"scoring\":{\"correct\":[1]}}" })
	void aMalformedQuestionIsNeverAServerError(String body) throws Exception {
		assertMalformed(add(create("q"), 1, body));
	}

	@ParameterizedTest
	@ValueSource(strings = { "abc", "1-1-1-1-1", "0d7835a3-52f2-4291-9a76-09498e903d3", "%200d7835a3-52f2-4291-9a76-09498e903d3f",
			"0d7835a352f242919a7609498e903d3f" })
	void aBadIdInAPathIsMalformed(String id) throws Exception {
		String quiz = create("q");

		assertMalformed(get("/api/quizzes/" + id));
		assertMalformed(call("DELETE", "/api/quizzes/" + id + "?version=1", null));
		assertMalformed(call("DELETE", "/api/quizzes/" + quiz + "/questions/" + id + "?version=1", null));
		assertMalformed(call("PUT", "/api/quizzes/" + quiz + "/questions/" + id + "?version=1",
				question(UUID.randomUUID())));
	}

	@Test
	void anIdInAPathMayBeInUpperCase() throws Exception {
		assertThat(get("/api/quizzes/" + create("q").toUpperCase()).statusCode()).isEqualTo(200);
	}

	/** Every list in a request: a large one gets one fault, not one for each element. */
	@Test
	void aListOverItsLimitGetsOneFault() throws Exception {
		String quiz = create("q");
		String nulls = "[" + "null,".repeat(100_000) + "null]";

		assertFaults(add(quiz, 1, """
				{"id":"%s","typeId":"%s","timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1,"content":%s,
				 "input":{"options":%s},"scoring":{"correct":%s}}"""
				.formatted(UUID.randomUUID(), MULTIPLE, nulls, nulls, nulls)),
				"{\"pointer\":\"/content\",\"code\":\"too_many\",\"params\":{\"max\":1}}",
				"{\"pointer\":\"/input/options\",\"code\":\"too_many\",\"params\":{\"max\":6}}",
				"{\"pointer\":\"/scoring/correct\",\"code\":\"too_many\",\"params\":{\"max\":6}}");
		assertFaults(add(quiz, 1, """
				{"id":"%s","typeId":"%s","timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1,"content":%s,"input":{},"scoring":{}}"""
				.formatted(UUID.randomUUID(), UUID.randomUUID(), nulls)),
				"{\"pointer\":\"/typeId\",\"code\":\"unknown\"}",
				"{\"pointer\":\"/content\",\"code\":\"too_many\",\"params\":{\"max\":10}}");
		assertFaults(call("PUT", "/api/quizzes/" + quiz + "/question-order?version=1",
				"{\"questionIds\":" + nulls + "}"),
				"{\"pointer\":\"/questionIds\",\"code\":\"too_many\",\"params\":{\"max\":100}}");
	}

	@Test
	void aBrokenStoredTypeIsOurErrorAndIsLogged(CapturedOutput output) throws Exception {
		String quiz = create("q");
		UUID type = UUID.randomUUID();
		jdbc.sql("""
				INSERT INTO question_type VALUES (?, 'broken',
						'{"content":[{"block":"text"}],"input":{"block":"choice"},"scoring":{"block":"choice-match"}}',
						1, now())""").param(type).update();
		try {
			var response = add(quiz, 1, question(UUID.randomUUID()).replace(MULTIPLE, type.toString()));

			assertProblem(response, 500, "Internal Server Error", "internal_error");
			assertThat(output).contains("Broken settings of a stored choice block");
		}
		finally {
			jdbc.sql("DELETE FROM question_type WHERE id = ?").param(type).update();
		}
	}

	@Test
	void otherMalformedRequests() throws Exception {
		String quiz = create("q");
		String path = "/api/quizzes/" + quiz;

		assertMalformed(get("/api/quizzes/abc"));
		assertMalformed(call("DELETE", path, null));
		assertMalformed(call("DELETE", path + "?version=", null));
		assertMalformed(call("DELETE", path + "?version=x", null));
		assertMalformed(call("DELETE", path + "?version=1.5", null));
		assertMalformed(call("DELETE", path + "?version=99999999999", null));
		assertMalformed(call("DELETE", path + "/questions/abc?version=1", null));
		assertMalformed(call("POST", "/api/quizzes", "{\"title\":5}"));
		assertMalformed(call("POST", "/api/quizzes", "[".repeat(100_000)));
		assertMalformed(call("POST", "/api/quizzes", "{\"x\":" + "1".repeat(100_000) + "}"));
		assertMalformed(call("PUT", path + "/question-order?version=1", "{\"questionIds\":\"\"}"));
		assertMalformed(call("PUT", path + "/question-order?version=1", "{\"questionIds\":[\"x\"]}"));
		assertMalformed(call("PUT", path + "/question-order?version=1", "{\"questionIds\":[5]}"));
		assertFaults(call("PUT", path + "/question-order?version=1", "{}"),
				"{\"pointer\":\"/questionIds\",\"code\":\"required\"}");
		assertFaults(call("PUT", path + "/question-order?version=1", "{\"questionIds\":[null,\"\"]}"),
				"{\"pointer\":\"/questionIds/0\",\"code\":\"required\"}",
				"{\"pointer\":\"/questionIds/1\",\"code\":\"required\"}");
		assertThat(json(get(path)).path("version").asInt()).isEqualTo(1);
	}

	/**
	 * Another transaction holds the quiz: the request waits for it, and is then refused. This is
	 * run for every change of a stored quiz, without depending on timing.
	 */
	@ParameterizedTest
	@ValueSource(strings = { "rename", "delete quiz", "add question", "replace question", "delete question",
			"reorder" })
	void aChangeThatMeetsAnUncommittedChangeIsRefused(String change) throws Exception {
		String quiz = create("q");
		UUID question = UUID.randomUUID();
		add(quiz, 1, question(question));
		JsonNode before = json(get("/api/quizzes/" + quiz));
		try (Connection other = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var executor = Executors.newSingleThreadExecutor()) {
			other.setAutoCommit(false);
			try (var update = other.createStatement()) {
				update.executeUpdate("UPDATE quiz SET version = version + 1, title = 'theirs'");
			}
			Future<HttpResponse<String>> mine = executor.submit(() -> change(change, quiz, question));
			awaitLockWait();
			assertThat(mine.isDone()).isFalse();
			other.commit();

			assertChanged(mine.get(10, TimeUnit.SECONDS));
		}
		JsonNode after = json(get("/api/quizzes/" + quiz));
		assertThat(after.path("title").asString()).isEqualTo("theirs");
		assertThat(after.path("version").asInt()).isEqualTo(3);
		assertThat(after.path("questions")).isEqualTo(before.path("questions"));
	}

	/** A change that would succeed on the quiz at version 2 with this one question. */
	private HttpResponse<String> change(String change, String quiz, UUID question) throws Exception {
		String path = "/api/quizzes/" + quiz;
		return switch (change) {
			case "rename" -> call("PATCH", path + "?version=2", "{\"title\":\"mine\"}");
			case "delete quiz" -> call("DELETE", path + "?version=2", null);
			case "add question" -> add(quiz, 2, question(UUID.randomUUID()));
			case "replace question" -> call("PUT", path + "/questions/" + question + "?version=2",
					question(question).replace("\"Q\"", "\"mine\""));
			case "delete question" -> call("DELETE", path + "/questions/" + question + "?version=2", null);
			case "reorder" -> order(quiz, 2, List.of(question));
			default -> throw new IllegalArgumentException(change);
		};
	}

	@Test
	void ofSimultaneousChangesFromTheSameVersionExactlyOneSucceeds() throws Exception {
		for (int round = 0; round < 5; round++) {
			String quiz = create("q");
			var responses = simultaneously(20, i -> add(quiz, 1, question(UUID.randomUUID())));

			assertThat(responses).extracting(HttpResponse::statusCode).containsOnly(201, 409).containsOnlyOnce(201);
			var stored = json(get("/api/quizzes/" + quiz));
			assertThat(stored.path("version").asInt()).isEqualTo(2);
			assertThat(stored.path("questions").size()).isEqualTo(1);
		}
	}

	@Test
	void noChangeIsLostWhenEveryClientRetries() throws Exception {
		String quiz = create("q");

		simultaneously(10, i -> {
			String question = question(UUID.randomUUID());
			HttpResponse<String> response;
			do {
				int version = json(get("/api/quizzes/" + quiz)).path("version").asInt();
				response = add(quiz, version, question);
			}
			while (response.statusCode() == 409);
			assertThat(response.statusCode()).isEqualTo(201);
			return response;
		});

		var stored = json(get("/api/quizzes/" + quiz));
		assertThat(stored.path("version").asInt()).isEqualTo(11);
		assertThat(stored.path("questions").size()).isEqualTo(10);
	}

	@Test
	void simultaneousAdditionsOfOneIdToManyQuizzesStoreOneQuestion() throws Exception {
		for (int round = 0; round < 5; round++) {
			var quizzes = new ArrayList<String>();
			for (int i = 0; i < 8; i++) {
				quizzes.add(create("q"));
			}
			String question = question(UUID.randomUUID());

			var responses = simultaneously(8, i -> add(quizzes.get(i), 1, question));

			assertThat(responses).extracting(HttpResponse::statusCode).containsOnly(201, 400).containsOnlyOnce(201);
			responses.stream()
					.filter(response -> response.statusCode() == 400)
					.forEach(response -> assertFaults(response, "{\"pointer\":\"/id\",\"code\":\"duplicate\"}"));
		}
		assertThat(jdbc.sql("SELECT count(*) FROM question").query(Integer.class).single()).isEqualTo(5);
	}

	@Test
	void deletingWhileAddingLeavesNoQuestionBehind() throws Exception {
		for (int round = 0; round < 10; round++) {
			String quiz = create("q");

			var responses = simultaneously(2,
					i -> i == 0 ? call("DELETE", "/api/quizzes/" + quiz + "?version=1", null)
							: add(quiz, 1, question(UUID.randomUUID())));

			// Either the deletion came first, or the addition did and the deletion was outdated.
			assertThat(responses).extracting(HttpResponse::statusCode)
					.isIn(List.of(204, 404), List.of(409, 201));
		}
		assertThat(jdbc.sql("""
				SELECT count(*) FROM question WHERE quiz_id NOT IN (SELECT id FROM quiz)""")
				.query(Integer.class)
				.single()).isZero();
	}

	private interface Call {

		HttpResponse<String> run(int number) throws Exception;
	}

	private static List<HttpResponse<String>> simultaneously(int count, Call call) throws Exception {
		var start = new CountDownLatch(1);
		try (var executor = Executors.newFixedThreadPool(count)) {
			var futures = new ArrayList<Future<HttpResponse<String>>>();
			for (int i = 0; i < count; i++) {
				int number = i;
				futures.add(executor.submit(() -> {
					start.await();
					return call.run(number);
				}));
			}
			start.countDown();
			var responses = new ArrayList<HttpResponse<String>>();
			for (var future : futures) {
				responses.add(future.get(60, TimeUnit.SECONDS));
			}
			return responses;
		}
	}

	private void awaitLockWait() throws InterruptedException {
		Instant deadline = Instant.now().plus(Duration.ofSeconds(10));
		while (jdbc.sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'")
				.query(Integer.class)
				.single() == 0) {
			assertThat(Instant.now()).as("the request waits for the lock").isBefore(deadline);
			Thread.sleep(20);
		}
	}

	/** As the logged-in host, who owns the quizzes of these tests. */
	private HttpResponse<String> call(String method, String path, String body) throws Exception {
		return send(request(method, path, body).headers(host.headers()));
	}

	@Override
	protected HttpResponse<String> get(String path) throws IOException, InterruptedException {
		return send(request("GET", path, null).headers(host.headers()));
	}

	private String create(String title) throws Exception {
		var response = call("POST", "/api/quizzes", "{\"title\":\"%s\"}".formatted(title));
		assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
		return json(response).path("id").asString();
	}

	private HttpResponse<String> add(String quiz, int version, String question) throws Exception {
		return call("POST", "/api/quizzes/" + quiz + "/questions?version=" + version, question);
	}

	private HttpResponse<String> order(String quiz, int version, List<UUID> ids) throws Exception {
		return call("PUT", "/api/quizzes/" + quiz + "/question-order?version=" + version,
				"{\"questionIds\":" + JSON.writeValueAsString(ids) + "}");
	}

	private static String question(UUID id) {
		return """
				{"id":"%s","typeId":"%s","timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1000,"content":[{"text":"Q"}],
				 "input":{"options":[{"id":"a","text":"A"},{"id":"b","text":"B"}]},"scoring":{"correct":["a"]}}"""
				.formatted(id, MULTIPLE);
	}

	private static JsonNode json(HttpResponse<String> response) {
		return JSON.readTree(response.body());
	}

	private static List<UUID> ids(JsonNode quiz) {
		return quiz.path("questions").valueStream().map(q -> UUID.fromString(q.path("id").asString())).toList();
	}

	private static void assertFaults(HttpResponse<String> response, String... faults) {
		assertProblem(response, 400,
				"{\"status\":400,\"title\":\"Bad Request\",\"code\":\"validation_failed\",\"errors\":["
						+ String.join(",", faults) + "]}");
	}

	private static void assertMalformed(HttpResponse<String> response) {
		assertProblem(response, 400, "Bad Request", "malformed_request");
	}

	private static void assertQuizNotFound(HttpResponse<String> response) {
		assertProblem(response, 404, "Not Found", "quiz_not_found");
	}

	private static void assertChanged(HttpResponse<String> response) {
		assertProblem(response, 409, "Conflict", "quiz_changed");
	}
}
