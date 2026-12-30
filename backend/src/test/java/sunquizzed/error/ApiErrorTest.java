package sunquizzed.error;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import static java.nio.charset.StandardCharsets.US_ASCII;
import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.IOException;
import java.net.Socket;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import jakarta.servlet.Filter;
import sunquizzed.Logged;
import sunquizzed.PostgresTest;
import sunquizzed.account.AccessRule;

@Testcontainers
@ExtendWith(OutputCaptureExtension.class)
@Import(ApiErrorTest.Endpoints.class)
@TestPropertySource(properties = "logging.level.sunquizzed.error=debug")
class ApiErrorTest extends PostgresTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@Autowired
	private JdbcClient jdbc;

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	@BeforeEach
	void emptyTable() {
		jdbc.sql("CREATE TABLE IF NOT EXISTS error_test (id int UNIQUE DEFERRABLE INITIALLY DEFERRED)").update();
		jdbc.sql("TRUNCATE error_test").update();
	}

	@Test
	void everyFieldErrorIsReported() throws Exception {
		assertProblem(post("/api/test/invalid", null), 400, """
				{"status":400,"title":"Bad Request","code":"validation_failed","errors":[
				 {"pointer":"","code":"too_many","params":{"max":100}},
				 {"pointer":"/title","code":"required"},
				 {"pointer":"/input/options/1/text","code":"too_long","params":{"max":100}},
				 {"pointer":"/timeLimitSeconds","code":"out_of_range","params":{"min":5,"max":120}},
				 {"pointer":"/input/options","code":"too_few","params":{"min":2}},
				 {"pointer":"/input/options/1/id","code":"duplicate"},
				 {"pointer":"/type","code":"unknown"},
				 {"pointer":"/input/options/0/id","code":"invalid"},
				 {"pointer":"/questionIds","code":"mismatch"}]}
				""");
	}

	@Test
	void aBodyOfTheRightTypesIsAccepted() throws Exception {
		var response = post("/api/test/body", "{\"text\":\"a\",\"number\":20,\"extra\":true}");

		assertThat(response.body()).isEqualTo("{\"text\":\"a\",\"number\":20}");
	}

	@ParameterizedTest
	@ValueSource(strings = { "{\"text\":", "not json", "", "[]", "{} {}", "{\"number\":20.7}", "{\"number\":\"20\"}",
			"{\"number\":true}", "{\"number\":99999999999}", "{\"text\":5}", "{\"text\":5.5}", "{\"text\":true}",
			"{\"text\":{}}" })
	void badJsonAndWrongTypesAreMalformed(String json) throws Exception {
		assertProblem(post("/api/test/body", json), 400, "Bad Request", "malformed_request");
	}

	@ParameterizedTest
	@ValueSource(strings = { "/api/test/id/abc?version=1",
			"/api/test/id/00000000-0000-0000-0000-000000000000?version=x",
			"/api/test/id/00000000-0000-0000-0000-000000000000" })
	void badIdOrVersionIsMalformed(String path) throws Exception {
		assertProblem(get(path), 400, "Bad Request", "malformed_request");
	}

	@Test
	void otherRequestFaultsKeepTheirStatus() throws Exception {
		assertProblem(send(request("POST", "/api/test/body", "{}").setHeader("Content-Type", "text/plain")), 415,
				"Unsupported Media Type", "malformed_request");
		assertProblem(send(request("GET", "/api/info", null).header("Accept", "text/xml")), 406, "Not Acceptable",
				"malformed_request");
	}

	@ParameterizedTest
	@ValueSource(strings = { "/api", "/api/nothing", "/api/info/", "/api/openapi/nothing", "/error" })
	void unknownPathsAreNotFound(String path) throws Exception {
		assertProblem(get(path), 404, "Not Found", "not_found");
		assertProblem(send(request("GET", path, null).header("Accept", "text/html")), 404, "Not Found", "not_found");
	}

	/** Refused by Tomcat itself, before Spring sees the request. */
	@ParameterizedTest
	@ValueSource(strings = { "/api/a%2Fb", "/api/../.." })
	void pathsThatTomcatRefusesAreMalformed(String path) throws Exception {
		assertTomcatProblem(get(path), 400, "Bad Request", "malformed_request");
	}

	@ParameterizedTest
	@ValueSource(strings = { "version=%zz", "version=%", "version=1&other=%zz" })
	void anUndecodableParameterIsMalformed(String query) throws Exception {
		// Sent by hand: the Java HTTP client refuses to build such a URI.
		var response = raw("GET /api/test/id/00000000-0000-0000-0000-000000000000?" + query + " HTTP/1.1");

		assertRawProblem(response, 400, "Bad Request", "malformed_request");
	}

	/** Tomcat answers these with 505 and 501, which are not errors that the contract has. */
	@Test
	void unsupportedProtocolFeaturesGiveAStatusThatMatchesTheBody() throws Exception {
		assertRawProblem(raw("GET /api/info HTTP/1.2"), 500, "Internal Server Error", "internal_error");
		assertRawProblem(raw("POST /api/info HTTP/1.1", "Transfer-Encoding: nonsense"), 500,
				"Internal Server Error", "internal_error");
	}

	@Test
	void aClientThatDisconnectsIsNotLoggedAsAFailure(CapturedOutput output) throws Exception {
		try (var socket = new Socket("localhost", port())) {
			socket.getOutputStream()
					.write("GET /api/test/large HTTP/1.1\r\nHost: localhost\r\n\r\n".getBytes(US_ASCII));
			assertThat(socket.getInputStream().readNBytes(100)).hasSize(100);
			// Closing now resets the connection instead of ending it politely.
			socket.setSoLinger(true, 0);
		}

		var deadline = Instant.now().plusSeconds(10);
		while (!output.getAll().contains("The client disconnected") && Instant.now().isBefore(deadline)) {
			Thread.sleep(20);
		}
		// Of the threads that answer requests: others write what has nothing to do with this one.
		assertThat(Logged.by(output, thread -> thread.contains("-exec-"))).contains("The client disconnected")
				.doesNotContain(" ERROR ", "ClientAbort");
	}

	@Test
	void anOversizedHeaderIsMalformed() throws Exception {
		assertTomcatProblem(send(request("GET", "/api/info", null).header("X-Big", "a".repeat(20_000))), 400,
				"Bad Request", "malformed_request");
	}

	@ParameterizedTest
	@ValueSource(strings = { "POST", "PUT", "PATCH", "DELETE" })
	void wrongMethodIsNotAllowed(String method) throws Exception {
		var response = send(request(method, "/api/info", null));

		assertProblem(response, 405, "Method Not Allowed", "method_not_allowed");
		assertThat(response.headers().firstValue("allow")).hasValue("GET");
	}

	@Test
	void anApiExceptionGivesItsStatusAndCode() throws Exception {
		assertProblem(get("/api/test/changed"), 409, "Conflict", "quiz_changed");
	}

	@ParameterizedTest
	@ValueSource(strings = { "exception", "error", "no-row", "duplicate-key", "duplicate-at-commit", "bad-sql",
			"filter", "unsupported-in-transaction" })
	void unexpectedFailuresAreInternalErrorsWithoutDetails(String failure) throws Exception {
		assertProblem(get("/api/test/" + failure), 500, "Internal Server Error", "internal_error");
	}

	@ParameterizedTest
	@ValueSource(strings = { "exception", "filter" })
	void aServerErrorIsInTheLogUnderTheIdOfTheResponse(String failure, CapturedOutput output) throws Exception {
		String body = get("/api/test/" + failure).body();

		var id = Pattern.compile("\"id\":\"([0-9a-f-]{36})\"").matcher(body);
		assertThat(id.find()).as(body).isTrue();
		assertThat(output.getAll()).containsPattern("ERROR .*Error " + id.group(1) + ": internal_error")
				.contains("IllegalStateException: secret detail");
	}

	/** Tomcat adds the charset to the content type. */
	private static void assertTomcatProblem(HttpResponse<String> response, int status, String title, String code) {
		assertThat(response.statusCode()).isEqualTo(status);
		assertThat(response.headers().firstValue("content-type"))
				.hasValue("application/problem+json;charset=UTF-8");
		assertThat(response.body())
				.matches(body(status, title, code));
	}

	/** The body as sent, where a server error has an id too. */
	private static String body(int status, String title, String code) {
		return Pattern.quote("{\"status\":%d,\"title\":\"%s\",\"code\":\"%s\"".formatted(status, title, code))
				+ (status < 500 ? "" : ",\"id\":\"[0-9a-f-]{36}\"") + "\\}";
	}

	/** The whole response to a request that is written to the socket as it is. */
	private String raw(String requestLine, String... headers) throws IOException {
		var request = new StringBuilder(requestLine).append("\r\nHost: localhost\r\nConnection: close\r\n");
		for (String header : headers) {
			request.append(header).append("\r\n");
		}
		try (var socket = new Socket("localhost", port())) {
			socket.setSoTimeout(10_000);
			socket.getOutputStream().write(request.append("\r\n").toString().getBytes(US_ASCII));
			return new String(socket.getInputStream().readAllBytes(), UTF_8);
		}
	}

	private static void assertRawProblem(String response, int status, String title, String code) {
		assertThat(response).startsWith("HTTP/1.1 " + status)
				.containsIgnoringCase("content-type: application/problem+json")
				.containsPattern(body(status, title, code));
	}

	private HttpResponse<String> post(String path, String json) throws IOException, InterruptedException {
		return send(request("POST", path, json));
	}

	@TestConfiguration(proxyBeanMethods = false)
	@Import(FailingController.class)
	static class Endpoints {

		/** Without a rule, the endpoints below would not be found. */
		@Bean
		List<AccessRule> testRules() {
			return List.of(AccessRule.open(null, "/api/test/**"));
		}

		@Bean
		FilterRegistrationBean<Filter> failingFilter() {
			var registration = new FilterRegistrationBean<Filter>((request, response, chain) -> {
				throw new IllegalStateException("secret detail from a filter");
			});
			registration.addUrlPatterns("/api/test/filter");
			return registration;
		}
	}

	record Body(String text, Integer number) {
	}

	@RestController
	static class FailingController {

		private final JdbcClient jdbc;

		FailingController(JdbcClient jdbc) {
			this.jdbc = jdbc;
		}

		@PostMapping("/api/test/body")
		Body body(@RequestBody Body body) {
			return body;
		}

		@GetMapping("/api/test/id/{id}")
		void id(@PathVariable UUID id, @RequestParam int version) {
		}

		@PostMapping("/api/test/invalid")
		void invalid() {
			var errors = new ArrayList<FieldError>();
			errors.add(FieldError.tooMany("", 100));
			errors.add(FieldError.required("/title"));
			errors.add(FieldError.tooLong("/input/options/1/text", 100));
			errors.add(FieldError.outOfRange("/timeLimitSeconds", 5, 120));
			errors.add(FieldError.tooFew("/input/options", 2));
			errors.add(FieldError.duplicate("/input/options/1/id"));
			errors.add(FieldError.unknown("/type"));
			errors.add(FieldError.invalid("/input/options/0/id"));
			errors.add(FieldError.mismatch("/questionIds"));
			ValidationFailedException.throwIfAny(errors);
		}

		@GetMapping("/api/test/changed")
		void changed() {
			throw new ApiException(ErrorCode.QUIZ_CHANGED);
		}

		@GetMapping("/api/test/exception")
		void exception() {
			throw new IllegalStateException("secret detail");
		}

		@GetMapping("/api/test/error")
		void error() {
			throw new StackOverflowError("secret detail");
		}

		@GetMapping("/api/test/no-row")
		void noRow() {
			jdbc.sql("SELECT id FROM error_test").query(Integer.class).single();
		}

		@GetMapping("/api/test/duplicate-key")
		void duplicateKey() {
			jdbc.sql("INSERT INTO app_info (message) VALUES ('second')").update();
		}

		/** The constraint is deferred, so the statements succeed and the commit fails. */
		@Transactional
		@GetMapping("/api/test/duplicate-at-commit")
		public void duplicateAtCommit() {
			jdbc.sql("INSERT INTO error_test VALUES (1), (1)").update();
		}

		/** SQLState 0A000, on which the pool closes the connection, so that the rollback fails too. */
		@Transactional
		@GetMapping("/api/test/unsupported-in-transaction")
		public void unsupportedInTransaction() {
			jdbc.sql("SELECT count(*) FROM app_info FOR UPDATE").query().listOfRows();
		}

		/** Far more than the socket buffers hold, so that writing it outlasts the client. */
		@GetMapping("/api/test/large")
		List<String> large() {
			return Collections.nCopies(200_000, "x".repeat(100));
		}

		@GetMapping("/api/test/bad-sql")
		void badSql() {
			jdbc.sql("SELECT nothing FROM nowhere").query().listOfRows();
		}
	}
}
