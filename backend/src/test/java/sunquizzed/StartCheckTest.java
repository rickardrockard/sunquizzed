package sunquizzed;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ApplicationListener;
import org.springframework.context.ConfigurableApplicationContext;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** What a start refuses, and its last line when it fails, as the program prints it. */
@Testcontainers
@ExtendWith(OutputCaptureExtension.class)
class StartCheckTest {

	/** Looks like a placeholder of Spring's, which a password may. */
	private static final String PASSWORD = "p ${HOME} ${x} w";

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(PostgresTest.IMAGE);

	@TempDir
	static Path media;

	@BeforeAll
	static void users() throws Exception {
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var statement = connection.createStatement()) {
			statement.execute("CREATE ROLE owner LOGIN PASSWORD '" + PASSWORD + "'");
			statement.execute("CREATE DATABASE owned OWNER owner");
			statement.execute("CREATE ROLE stranger LOGIN PASSWORD '" + PASSWORD + "'");
		}
	}

	/** Starts with these settings over those of a database that works, and stops again. */
	private static boolean starts(String... settings) {
		var args = new ArrayList<>(List.of("--server.port=0", "--MEDIA_PATH=" + media,
				"--DB_HOST=" + postgres.getHost(), "--DB_PORT=" + postgres.getMappedPort(5432), "--DB_NAME=owned",
				"--DB_USER=owner", "--DB_PASSWORD=" + PASSWORD));
		for (String setting : settings) {
			String name = setting.substring(0, setting.indexOf('=') + 1);
			args.removeIf(arg -> arg.startsWith("--" + name));
			args.add("--" + setting);
		}
		var application = new SpringApplication(SunquizzedApplication.class);
		var context = new ConfigurableApplicationContext[1];
		application.addListeners((ApplicationListener<ApplicationReadyEvent>) ready -> context[0] = ready
				.getApplicationContext());
		boolean started = SunquizzedApplication.start(application, args.toArray(String[]::new));
		if (context[0] != null) {
			context[0].close();
		}
		return started;
	}

	private static String lastLine(CapturedOutput output) {
		var lines = Logged.here(output).strip().split("\n");
		return lines[lines.length - 1];
	}

	@Test
	void startsWithAPasswordAsItIsWritten() {
		assertThat(starts()).isTrue();
		assertThat(starts("PUBLIC_URL=https://quiz.example.com", "KEYCLOAK_CLIENT_SECRET=${HOME}")).isTrue();
	}

	@Test
	void atHomeTheDevelopmentSecretsDo(CapturedOutput output) {
		starts("PUBLIC_URL=http://quiz.lan", "DB_PASSWORD=sunquizzed-dev-only");
		// It reached the database, which has another password.
		assertThat(lastLine(output)).contains("refuses the password");
		// Which is how a start that reaches the database shows.
		assertThat(Logged.here(output)).contains("HikariPool");
	}

	@ParameterizedTest
	@ValueSource(strings = { "https://quiz.example.com", "HTTPS://Quiz.Example.Com/", "  Https://quiz.example.com " })
	void onlineTheSecretsMustBeSetBeforeTheDatabaseIsReached(String url, CapturedOutput output) {
		assertThat(starts("PUBLIC_URL=" + url, "DB_HOST=no-such-host.invalid", "DB_PASSWORD=",
				"KEYCLOAK_CLIENT_SECRET=sunquizzed-dev-only")).isFalse();

		assertThat(lastLine(output)).contains("The app does not start", "DB_PASSWORD, KEYCLOAK_CLIENT_SECRET");
		assertThat(Logged.here(output)).doesNotContain("Exception", "HikariPool");
	}

	@Test
	void onlyWhatIsWrongIsNamed(CapturedOutput output) {
		assertThat(starts("PUBLIC_URL=https://quiz.example.com", "DB_PASSWORD=sunquizzed-dev-only",
				"KEYCLOAK_CLIENT_SECRET=real")).isFalse();
		assertThat(lastLine(output)).contains("DB_PASSWORD").doesNotContain("KEYCLOAK");
	}

	@Test
	void aWrongPassword(CapturedOutput output) {
		assertThat(starts("DB_PASSWORD=not-this-one")).isFalse();
		assertThat(lastLine(output)).contains("refuses the password of the user owner", "check DB_PASSWORD")
				.doesNotContain("not-this-one");
	}

	@Test
	void noPassword(CapturedOutput output) {
		assertThat(starts("DB_PASSWORD=")).isFalse();
		assertThat(lastLine(output)).contains("DB_PASSWORD is not set");
	}

	@Test
	void aMissingDatabase(CapturedOutput output) {
		assertThat(starts("DB_NAME=nothing")).isFalse();
		assertThat(lastLine(output)).contains("there is no such database", "/nothing", "owner");
	}

	@Test
	void aUserWithoutRights(CapturedOutput output) {
		assertThat(starts("DB_USER=stranger")).isFalse();
		assertThat(lastLine(output)).contains("the user stranger lacks rights", "owner of the database");
	}

	@Test
	void aDatabaseThatCannotBeReached(CapturedOutput output) {
		assertThat(starts("DB_PORT=1")).isFalse();
		assertThat(lastLine(output)).contains("cannot be reached", ":1/owned", "DB_PORT");

		assertThat(starts("DB_HOST=no-such-host.invalid")).isFalse();
		assertThat(lastLine(output)).contains("no such host", "no-such-host.invalid");
	}
}
