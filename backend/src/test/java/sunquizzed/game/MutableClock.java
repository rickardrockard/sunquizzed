package sunquizzed.game;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicReference;

public class MutableClock extends Clock {

	private volatile Instant now = Instant.parse("2026-12-27T10:00:00Z");

	/** Run once, on the thread of the next request that asks for the time, before it is told. */
	private final AtomicReference<Runnable> atNextRequest = new AtomicReference<>();

	/** So that a test can hold a request where it is. */
	public void atNextRequest(Runnable action) {
		atNextRequest.set(action);
	}

	public void advance(Duration time) {
		now = now.plus(time);
	}

	@Override
	public Instant instant() {
		// Threads of the server, not those that work in the background.
		if (atNextRequest.get() != null && Thread.currentThread().getName().startsWith("http-")) {
			Runnable action = atNextRequest.getAndSet(null);
			if (action != null) {
				action.run();
			}
		}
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
}
