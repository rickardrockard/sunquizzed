package sunquizzed;

import java.net.UnknownHostException;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import org.springframework.boot.SpringBootExceptionReporter;
import org.springframework.boot.context.event.ApplicationEnvironmentPreparedEvent;
import org.springframework.context.ApplicationListener;
import org.springframework.core.env.ConfigurableEnvironment;

/**
 * What a start refuses, and what it says when it fails. An app that is online, with an https
 * {@code PUBLIC_URL}, does not start with a secret that is missing or that anyone can read in the
 * code (ADR 0026): this is checked once Spring has read all its settings, and before anything
 * reaches the database.
 */
class StartCheck implements ApplicationListener<ApplicationEnvironmentPreparedEvent> {

	private static final String DEVELOPMENT = "sunquizzed-dev-only";

	/** The settings are refused. Its message is the whole of what there is to say. */
	static final class Refused extends RuntimeException {

		private static final long serialVersionUID = 1L;

		Refused(String message) {
			super(message);
		}
	}

	/** Keeps Spring from logging a stack trace of a refusal. Named in spring.factories. */
	static final class Quiet implements SpringBootExceptionReporter {

		@Override
		public boolean reportException(Throwable failure) {
			return failure instanceof Refused;
		}
	}

	private ConfigurableEnvironment environment;

	@Override
	public void onApplicationEvent(ApplicationEnvironmentPreparedEvent event) {
		environment = event.getEnvironment();
		// The setting that the app uses, however it was given, and read as Registration reads it.
		String publicUrl = environment.getProperty("sunquizzed.public-url", "");
		if (!publicUrl.strip().toLowerCase(Locale.ROOT).startsWith("https:")) {
			return;
		}
		var names = new ArrayList<String>();
		for (String name : List.of("DB_PASSWORD", "KEYCLOAK_CLIENT_SECRET")) {
			String value = Secrets.read(environment, name);
			if (value.isBlank() || value.strip().equals(DEVELOPMENT)) {
				names.add(name);
			}
		}
		if (!names.isEmpty()) {
			throw new Refused("PUBLIC_URL is https, and these are not set, or have the development password, which"
					+ " anyone can read in the code: " + String.join(", ", names));
		}
	}

	/** The line that says why the app did not start, or null if there is nothing to add. */
	String lineFor(Throwable failure) {
		for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
			if (cause instanceof Refused) {
				return "The app does not start: " + cause.getMessage();
			}
		}
		String fault = environment == null ? null : databaseFault(failure);
		return fault == null ? null : "The app does not start: " + fault;
	}

	private String databaseFault(Throwable failure) {
		SQLException database = null;
		boolean unknownHost = false;
		// The last one in the chain is the driver's own.
		for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
			if (cause instanceof SQLException sql && sql.getSQLState() != null) {
				database = sql;
			}
			unknownHost |= cause instanceof UnknownHostException;
		}
		if (database == null) {
			return null;
		}
		// Such as "host:5432/sunquizzed", without parameters or a user, which might hold a secret.
		String address = environment.getProperty("spring.datasource.url", "")
				.replaceFirst("^jdbc:postgresql://", "")
				.replaceFirst("\\?.*", "")
				.replaceFirst("^[^/]*@", "");
		String user = environment.getProperty("spring.datasource.username", "");
		String state = database.getSQLState();
		String message = String.valueOf(database.getMessage());
		if (message.contains("no password was provided")) {
			return "the database at " + address + " asks for a password, and DB_PASSWORD is not set";
		}
		return switch (state) {
			case "28P01" -> "the database at " + address + " refuses the password of the user " + user
					+ ": check DB_PASSWORD and DB_USER";
			case "28000" -> "the database at " + address + " refuses the user " + user + ": "
					+ message.replaceAll("\\s+", " ");
			case "3D000" -> "there is no such database as " + address
					+ ": check DB_NAME, or create it with the user " + user + " as its owner";
			case "42501" -> "the user " + user + " lacks rights in the database " + address
					+ ": make it the owner of the database";
			case "57P03" -> "the database at " + address + " is not ready yet: it is starting up or shutting down";
			default -> {
				if (!state.startsWith("08")) {
					yield null;
				}
				yield "the database at " + address + " cannot be reached: "
						+ (unknownHost ? "there is no such host. Check DB_HOST, that PostgreSQL is running and that the"
								+ " containers share a network"
								: "check DB_HOST, DB_PORT and that PostgreSQL is running");
			}
		};
	}
}
