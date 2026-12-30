package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import sunquizzed.game.MutableClock;

class InviteRequestLimitTest {

	private final MutableClock clock = new MutableClock();
	private final InviteRequestLimit limit = new InviteRequestLimit(clock);

	@Test
	void tenInAnyDayFromOneAddress() {
		for (int i = 0; i < 10; i++) {
			assertThat(limit.take("203.0.113.1")).isTrue();
			clock.advance(Duration.ofHours(1));
		}
		assertThat(limit.take("203.0.113.1")).isFalse();
		assertThat(limit.take("203.0.113.2")).isTrue();
		// The first is a day old now, the second not.
		clock.advance(Duration.ofHours(14));
		assertThat(limit.take("203.0.113.1")).isTrue();
		assertThat(limit.take("203.0.113.1")).isFalse();
	}

	@Test
	void anIpv6NetworkIsOneAddress() {
		for (int i = 0; i < 10; i++) {
			assertThat(limit.take("2001:db8:1:2::" + i)).isTrue();
		}
		assertThat(limit.take("2001:db8:1:2:ffff::1")).isFalse();
		assertThat(limit.take("2001:db8:1:3::1")).isTrue();
	}

	@Test
	void noMoreThanTenAlsoAtTheSameMoment() {
		try (var threads = Executors.newFixedThreadPool(16)) {
			var taken = IntStream.range(0, 200)
					.mapToObj(i -> CompletableFuture.supplyAsync(() -> limit.take("203.0.113.3"), threads))
					.toList();
			assertThat(taken.stream().filter(CompletableFuture::join)).hasSize(10);
		}
	}
}
