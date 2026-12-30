package sunquizzed.game;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.handler.WebSocketHandlerDecoratorFactory;

/**
 * Closes the live connections that have not shown a valid token in time (ADR 0020): they would
 * otherwise take up places that players need, for as long as they like.
 */
@Component
class SilentConnections implements WebSocketHandlerDecoratorFactory {

	static final Duration TIME_TO_SHOW_TOKEN = Duration.ofSeconds(10);
	private static final Logger log = LoggerFactory.getLogger(SilentConnections.class);

	private record Waiting(WebSocketSession session, Instant since) {
	}

	private final Clock clock;
	/** By session id, which is that of the STOMP session too. */
	private final Map<String, Waiting> waiting = new ConcurrentHashMap<>();

	SilentConnections(Clock clock) {
		this.clock = clock;
	}

	@Override
	public WebSocketHandler decorate(WebSocketHandler handler) {
		return new WebSocketHandlerDecorator(handler) {

			@Override
			public void afterConnectionEstablished(WebSocketSession session) throws Exception {
				waiting.put(session.getId(), new Waiting(session, clock.instant()));
				super.afterConnectionEstablished(session);
			}

			@Override
			public void afterConnectionClosed(WebSocketSession session, CloseStatus status) throws Exception {
				waiting.remove(session.getId());
				super.afterConnectionClosed(session, status);
			}
		};
	}

	/** The connection has shown a valid token, and may stay. */
	void accepted(String sessionId) {
		waiting.remove(sessionId);
	}

	/** Called often by {@link GameTicker}. */
	void close() {
		Instant limit = clock.instant().minus(TIME_TO_SHOW_TOKEN);
		waiting.forEach((id, one) -> {
			if (!one.since().isAfter(limit) && waiting.remove(id, one)) {
				// Closing may wait for a client that does not read, and the games must not.
				Thread.ofVirtual().start(() -> close(one.session()));
			}
		});
	}

	private static void close(WebSocketSession session) {
		try {
			session.close(CloseStatus.POLICY_VIOLATION);
		}
		catch (IOException failure) {
			log.debug("Could not close a silent connection: {}", failure.toString());
		}
	}
}
