package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.game.MutableClock;

@ExtendWith(OutputCaptureExtension.class)
class AdministratorTest {

	private static final String PASSWORD = "fifteen-letters";

	private final MutableClock clock = new MutableClock();

	@Test
	void thereIsNoneWithoutBothOrWithAShortPasswordAndTheLogSaysWhy(CapturedOutput output) {
		assertThat(new Administrator("", PASSWORD, clock).isSetUp()).isFalse();
		assertThat(new Administrator("root", "", clock).isSetUp()).isFalse();
		assertThat(output.getAll()).contains("ADMIN_USERNAME and ADMIN_PASSWORD are not both set")
				.doesNotContain(PASSWORD);

		assertThat(new Administrator("root", "fourteen-lette", clock).isSetUp()).isFalse();
		assertThat(output.getAll()).contains("ADMIN_PASSWORD has fewer than 15 characters")
				.doesNotContain("fourteen-lette");

		assertThat(new Administrator("root", PASSWORD, clock).isSetUp()).isTrue();
		// Characters, not the two of each that Java counts for these.
		assertThat(new Administrator("root", "\uD83D\uDE00".repeat(14), clock).isSetUp()).isFalse();
	}

	@Test
	void onlyTheNameAndThePasswordTogetherLogIn() {
		var administrator = new Administrator("root", PASSWORD, clock);

		assertRefused(() -> administrator.logIn("Root", PASSWORD, "a"), ErrorCode.WRONG_PASSWORD);
		assertRefused(() -> administrator.logIn("root", PASSWORD + " ", "a"), ErrorCode.WRONG_PASSWORD);

		String session = administrator.logIn("root", PASSWORD, "a");
		assertThat(administrator.use(session)).isTrue();
		assertThat(administrator.use(session + "x")).isFalse();
		assertThat(administrator.use(null)).isFalse();
		administrator.logOut(session);
		assertThat(administrator.use(session)).isFalse();
	}

	@Test
	void guessesSentAtOnceCannotPassTheLock() throws Exception {
		var administrator = new Administrator("root", PASSWORD, clock);
		var start = new CountDownLatch(1);
		var guesses = new ArrayList<Future<ErrorCode>>();
		try (var threads = Executors.newFixedThreadPool(32)) {
			for (int i = 0; i < 32; i++) {
				guesses.add(threads.submit(() -> {
					start.await();
					try {
						administrator.logIn("root", "guess", "a");
						return null;
					}
					catch (ApiException refused) {
						return refused.code();
					}
				}));
			}
			start.countDown();
		}
		var codes = new ArrayList<ErrorCode>();
		for (var guess : guesses) {
			codes.add(guess.get());
		}

		assertThat(codes).filteredOn(ErrorCode.WRONG_PASSWORD::equals).hasSize(5);
		assertThat(codes).filteredOn(ErrorCode.TOO_MANY_ATTEMPTS::equals).hasSize(27);
		// Others are not locked out.
		administrator.logIn("root", PASSWORD, "b");
	}

	@Test
	void theLockLastsAQuarterAndTheCountThenStartsAnew() {
		var administrator = new Administrator("root", PASSWORD, clock);
		for (int i = 0; i < 5; i++) {
			assertRefused(() -> administrator.logIn("root", "guess", "a"), ErrorCode.WRONG_PASSWORD);
			clock.advance(Duration.ofMinutes(1));
		}
		// Tries while locked do not make it longer.
		clock.advance(Duration.ofMinutes(13));
		assertRefused(() -> administrator.logIn("root", PASSWORD, "a"), ErrorCode.TOO_MANY_ATTEMPTS);
		clock.advance(Duration.ofMinutes(1));
		for (int i = 0; i < 5; i++) {
			assertRefused(() -> administrator.logIn("root", "guess", "a"), ErrorCode.WRONG_PASSWORD);
		}
		assertRefused(() -> administrator.logIn("root", PASSWORD, "a"), ErrorCode.TOO_MANY_ATTEMPTS);
	}

	@Test
	void anIpv6ClientHasItsWholeNetworkOfAddresses() {
		assertThat(Administrator.group("2001:db8:1:2:3:4:5:6")).isEqualTo(Administrator.group("2001:db8:1:2::9"));
		assertThat(Administrator.group("2001:db8:1:3::9")).isNotEqualTo(Administrator.group("2001:db8:1:2::9"));
		assertThat(Administrator.group("192.0.2.1")).isEqualTo("192.0.2.1");
	}

	private static void assertRefused(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOfSatisfying(ApiException.class,
				refused -> assertThat(refused.code()).isEqualTo(code));
	}
}
