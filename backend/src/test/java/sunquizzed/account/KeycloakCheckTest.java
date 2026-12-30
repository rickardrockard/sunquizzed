package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import sunquizzed.Logged;

/** When a fault is logged, and how often: a round every {@link KeycloakCheck#RETRY}. */
@ExtendWith(OutputCaptureExtension.class)
class KeycloakCheckTest {

	private Instant now = Instant.parse("2026-12-30T10:00:00Z");
	private final Clock clock = new Clock() {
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
	};
	private KeycloakDiagnosis.Fault fault;
	private int diagnosed;
	private final KeycloakCheck check = new KeycloakCheck(() -> {
		diagnosed++;
		return Optional.ofNullable(fault);
	}, clock);

	private void rounds(Duration time) {
		for (Instant end = now.plus(time); now.isBefore(end); now = now.plus(KeycloakCheck.RETRY)) {
			check.check();
		}
	}

	private static int count(CapturedOutput output, String text) {
		return Logged.here(output).split(text, -1).length - 1;
	}

	@Test
	void noAnswerIsNotReportedWhileEverythingStarts(CapturedOutput output) {
		fault = new KeycloakDiagnosis.Fault(true, "cannot be reached");

		rounds(KeycloakCheck.SILENT_AFTER);
		assertThat(Logged.here(output)).doesNotContain("cannot be reached");

		rounds(Duration.ofHours(1));
		assertThat(count(output, "Keycloak check: cannot be reached")).isOne();
	}

	@Test
	void aFaultThatPassesSoonIsNotReported(CapturedOutput output) {
		fault = new KeycloakDiagnosis.Fault(false, "wrong secret");
		rounds(KeycloakCheck.ANSWERED_AFTER);
		fault = null;
		rounds(Duration.ofMinutes(1));

		assertThat(Logged.here(output)).doesNotContain("wrong secret", "right again")
				.contains("all is as the app needs it");
	}

	@Test
	void eachFaultHasOneLineAndSoHasBeingRightAgain(CapturedOutput output) {
		fault = new KeycloakDiagnosis.Fault(false, "no realm");
		rounds(Duration.ofMinutes(10));
		fault = new KeycloakDiagnosis.Fault(false, "wrong secret");
		rounds(Duration.ofMinutes(10));
		fault = null;
		rounds(Duration.ofMinutes(10));

		assertThat(count(output, "no realm")).isOne();
		assertThat(count(output, "wrong secret")).isOne();
		assertThat(count(output, "Keycloak check: right again")).isOne();
		// Once a minute after a fault is reported, and not at all once it is right.
		assertThat(diagnosed).isBetween(20, 30);
	}
}
