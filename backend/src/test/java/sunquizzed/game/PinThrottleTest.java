package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.Optional;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

class PinThrottleTest {

	private final MutableClock clock = new MutableClock();
	private final PinThrottle throttle = new PinThrottle(clock);

	private String guess(String address, Optional<String> game) {
		try {
			return throttle.lookUp(address, () -> game);
		}
		catch (ApiException refused) {
			return refused.code().code();
		}
	}

	private String wrong(String address) {
		return guess(address, Optional.empty());
	}

	private String right(String address) {
		return guess(address, Optional.of("game"));
	}

	@Test
	void afterAHundredWrongPinsInAMinuteTheAddressGetsNoMoreJoins() {
		for (int i = 0; i < 100; i++) {
			assertThat(wrong("a")).isEqualTo("game_not_found");
		}

		assertThat(wrong("a")).isEqualTo("too_many_attempts");
		Supplier<Optional<String>> lookup = () -> {
			throw new AssertionError("Looked up although blocked");
		};
		assertThatThrownBy(() -> throttle.lookUp("a", lookup)).isInstanceOfSatisfying(ApiException.class,
				refused -> assertThat(refused.code()).isEqualTo(ErrorCode.TOO_MANY_ATTEMPTS));
		assertThat(right("b")).isEqualTo("game");
	}

	@Test
	void theBlockEndsWhenFewerThanAHundredRemainInTheLastMinute() {
		wrong("a");
		clock.advance(Duration.ofSeconds(30));
		IntStream.range(1, 100).forEach(i -> wrong("a"));

		clock.advance(Duration.ofSeconds(30).minusMillis(1));
		// Refused joins are not counted, so asking does not prolong the block.
		assertThat(right("a")).isEqualTo("too_many_attempts");
		clock.advance(Duration.ofMillis(1));
		assertThat(wrong("a")).isEqualTo("game_not_found");
		assertThat(right("a")).isEqualTo("too_many_attempts");
	}

	@Test
	void rightPinsDoNotCount() {
		IntStream.range(0, 1000).forEach(i -> assertThat(right("a")).isEqualTo("game"));

		assertThat(throttle.addresses()).isZero();
	}

	@Test
	void guessesAtTheSameInstantDoNotGetPastTheLimit() {
		var looked = new AtomicInteger();
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			IntStream.range(0, 500).forEach(i -> threads.submit(() -> throttle.lookUp("a", () -> {
				looked.incrementAndGet();
				return Optional.empty();
			})));
		}

		assertThat(looked).hasValue(100);
	}

	@Test
	void addressesAreForgottenAfterAMinute() {
		wrong("a");
		wrong("b");
		clock.advance(Duration.ofMinutes(1));

		throttle.cleanUp();

		assertThat(throttle.addresses()).isZero();
	}
}
