package sunquizzed.media;

import java.time.Duration;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import jakarta.annotation.PreDestroy;

/** When to remove files. Only when to look is real time: ages are by the clock. */
@Component
class MediaCleanup {

	private static final Logger log = LoggerFactory.getLogger(MediaCleanup.class);
	private static final Duration INTERVAL = Duration.ofMinutes(1);

	private final MediaService media;
	private final ScheduledExecutorService worker = Executors
			.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("media-cleanup").daemon().factory());

	MediaCleanup(MediaService media) {
		this.media = media;
	}

	@EventListener(ApplicationReadyEvent.class)
	void start() {
		worker.scheduleWithFixedDelay(this::run, 0, INTERVAL.toSeconds(), TimeUnit.SECONDS);
	}

	private void run() {
		// Each on its own: a failure of one must not stop the other.
		attempt(media::removeDoomed);
		attempt(media::removeLeftovers);
	}

	private static void attempt(Runnable task) {
		try {
			task.run();
		}
		catch (RuntimeException failure) {
			// Caught, or the executor would not run it again.
			log.warn("Could not tidy the media files: {}", failure.toString());
		}
	}

	@PreDestroy
	void stop() {
		worker.shutdownNow();
	}
}
