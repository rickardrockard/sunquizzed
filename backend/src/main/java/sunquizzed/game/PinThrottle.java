package sunquizzed.game;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import org.springframework.stereotype.Component;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/** Slows down the guessing of PINs: counts joins with a wrong one, by the client's address. */
@Component
class PinThrottle {

	static final int LIMIT = 100;
	static final Duration WINDOW = Duration.ofMinutes(1);

	/** The times of the wrong PINs within the window, oldest first, by address. */
	private final Map<String, Deque<Instant>> wrong = new ConcurrentHashMap<>();
	private final Clock clock;

	PinThrottle(Clock clock) {
		this.clock = clock;
	}

	/**
	 * Looks a game up for a join. The check, the lookup and the count are one step for each
	 * address, so that guesses sent at the same time cannot get past the limit.
	 *
	 * @throws ApiException {@code too_many_attempts} without looking anything up, or
	 * {@code game_not_found}
	 */
	<T> T lookUp(String address, Supplier<Optional<T>> lookup) {
		var found = new AtomicReference<T>();
		var blocked = new AtomicBoolean();
		wrong.compute(address, (key, times) -> {
			Instant now = clock.instant();
			Deque<Instant> recent = times == null ? new ArrayDeque<>() : times;
			forgetOld(recent, now);
			if (recent.size() >= LIMIT) {
				blocked.set(true);
			}
			else {
				lookup.get().ifPresentOrElse(found::set, () -> recent.add(now));
			}
			return recent.isEmpty() ? null : recent;
		});
		if (blocked.get()) {
			throw new ApiException(ErrorCode.TOO_MANY_ATTEMPTS);
		}
		if (found.get() == null) {
			throw new ApiException(ErrorCode.GAME_NOT_FOUND);
		}
		return found.get();
	}

	/** Forgets the addresses that have no recent wrong PIN. */
	void cleanUp() {
		Instant now = clock.instant();
		for (String address : wrong.keySet()) {
			wrong.computeIfPresent(address, (key, times) -> {
				forgetOld(times, now);
				return times.isEmpty() ? null : times;
			});
		}
	}

	int addresses() {
		return wrong.size();
	}

	private static void forgetOld(Deque<Instant> times, Instant now) {
		while (!times.isEmpty() && !times.getFirst().plus(WINDOW).isAfter(now)) {
			times.removeFirst();
		}
	}
}
