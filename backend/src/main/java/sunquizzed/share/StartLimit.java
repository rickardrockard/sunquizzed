package sunquizzed.share;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Map;

import org.springframework.stereotype.Component;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/** How many runs one address may start in an hour, of all shares together (ADR 0034). */
@Component
class StartLimit {

	static final int LIMIT = 30;
	static final Duration WINDOW = Duration.ofHours(1);

	/** The times of the starts within the window, oldest first, by address. */
	private final Map<String, Deque<Instant>> started = new HashMap<>();
	private final Clock clock;

	StartLimit(Clock clock) {
		this.clock = clock;
	}

	/** @throws ApiException {@code too_many_attempts}, and then nothing is counted */
	synchronized void count(String address) {
		Instant from = clock.instant().minus(WINDOW);
		started.values().forEach(times -> {
			while (!times.isEmpty() && !times.getFirst().isAfter(from)) {
				times.removeFirst();
			}
		});
		started.values().removeIf(Deque::isEmpty);
		Deque<Instant> times = started.computeIfAbsent(address, key -> new ArrayDeque<>());
		if (times.size() >= LIMIT) {
			throw new ApiException(ErrorCode.TOO_MANY_ATTEMPTS);
		}
		times.add(clock.instant());
	}
}
