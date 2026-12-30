package sunquizzed.game;

import java.time.Duration;

import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Lazy;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.stereotype.Component;

/** Lets the games act on the passing of time. Only when to look is real time: see the clock. */
@Component
class GameTicker {

	static final Duration INTERVAL = Duration.ofMillis(200);

	private final GameService games;
	private final TaskScheduler scheduler;
	private final SilentConnections silent;

	GameTicker(GameService games, SilentConnections silent, @Lazy TaskScheduler messageBrokerTaskScheduler) {
		this.games = games;
		this.silent = silent;
		this.scheduler = messageBrokerTaskScheduler;
	}

	@EventListener(ApplicationReadyEvent.class)
	void start() {
		scheduler.scheduleWithFixedDelay(games::tick, INTERVAL);
		scheduler.scheduleWithFixedDelay(silent::close, INTERVAL);
	}
}
