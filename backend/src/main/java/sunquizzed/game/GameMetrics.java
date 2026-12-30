package sunquizzed.game;

import org.springframework.stereotype.Component;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.binder.MeterBinder;

/** What is being played right now. */
@Component
class GameMetrics implements MeterBinder {

	private final GameService games;

	GameMetrics(GameService games) {
		this.games = games;
	}

	@Override
	public void bindTo(MeterRegistry registry) {
		Gauge.builder("sunquizzed.games.running", games, service -> service.running().games()).register(registry);
		Gauge.builder("sunquizzed.players", games, service -> service.running().players()).register(registry);
		Gauge.builder("sunquizzed.connections", games, GameService::liveConnections).register(registry);
	}
}
