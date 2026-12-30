package sunquizzed.account;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

/**
 * How many requests for an invite a client address may send (ADR 0020 and 0025), counted in memory,
 * so a restart starts anew.
 */
@Component
class InviteRequestLimit {

	static final int MAX = 10;
	static final Duration WINDOW = Duration.ofHours(24);

	private final Clock clock;
	/** The times of the latest requests of each address, oldest first. */
	private final Map<String, Deque<Instant>> sent = new ConcurrentHashMap<>();

	InviteRequestLimit(Clock clock) {
		this.clock = clock;
	}

	/** Counts a request, or returns false if the address has sent all that it may. */
	boolean take(String address) {
		forgetOld();
		var taken = new boolean[1];
		// The check and the count are one step for each address.
		sent.compute(Administrator.group(address), (key, times) -> {
			Instant now = clock.instant();
			Deque<Instant> recent = times == null ? new ArrayDeque<>() : times;
			while (!recent.isEmpty() && !now.isBefore(recent.getFirst().plus(WINDOW))) {
				recent.removeFirst();
			}
			taken[0] = recent.size() < MAX;
			if (taken[0]) {
				recent.add(now);
			}
			return recent;
		});
		return taken[0];
	}

	private void forgetOld() {
		Instant now = clock.instant();
		for (String address : sent.keySet()) {
			sent.computeIfPresent(address,
					(key, times) -> now.isBefore(times.getLast().plus(WINDOW)) ? times : null);
		}
	}
}
