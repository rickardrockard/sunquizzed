package sunquizzed.game;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/** How many new players one address may make in a minute, in all games together (ADR 0020). */
class JoinThrottle {

	/** A school's 200 players may share an address. Unless the server is told otherwise. */
	static final int LIMIT = 240;
	static final Duration WINDOW = Duration.ofMinutes(1);

	/** The times of the new players within the window, oldest first, by address. */
	private final Map<String, Deque<Instant>> joined = new ConcurrentHashMap<>();
	private final Clock clock;

	private final int limit;

	JoinThrottle(Clock clock, int limit) {
		this.clock = clock;
		this.limit = limit;
	}

	/**
	 * Counts a new player of the address, as one step, so that joins at the same time cannot get past
	 * the limit.
	 *
	 * @throws ApiException {@code too_many_joins}, and then nothing is counted
	 */
	void count(String address) {
		var refused = new AtomicBoolean();
		joined.compute(address, (key, times) -> {
			Instant now = clock.instant();
			Deque<Instant> recent = times == null ? new ArrayDeque<>() : times;
			forgetOld(recent, now);
			if (recent.size() >= limit) {
				refused.set(true);
			}
			else {
				recent.add(now);
			}
			return recent;
		});
		if (refused.get()) {
			throw new ApiException(ErrorCode.TOO_MANY_JOINS);
		}
	}

	/** Forgets the addresses that have made no player lately. */
	void cleanUp() {
		Instant now = clock.instant();
		for (String address : joined.keySet()) {
			joined.computeIfPresent(address, (key, times) -> {
				forgetOld(times, now);
				return times.isEmpty() ? null : times;
			});
		}
	}

	private static void forgetOld(Deque<Instant> times, Instant now) {
		while (!times.isEmpty() && !times.getFirst().plus(WINDOW).isAfter(now)) {
			times.removeFirst();
		}
	}
}
