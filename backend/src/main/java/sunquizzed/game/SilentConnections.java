package sunquizzed.game;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.handler.WebSocketHandlerDecoratorFactory;

/**
 * Keeps few the live connections that have not shown a valid token (ADR 0020), which would otherwise
 * take up places that players need: each is closed after a short time, and only so many of them wait
 * at once, per address and in all. A new one beyond that closes the oldest of its address, or, when
 * all together are too many, of the address that has the most waiting: those of an address with few,
 * as one player has, stay however fast others come and go.
 */
@Component
class SilentConnections implements WebSocketHandlerDecoratorFactory {

	static final Duration TIME_TO_SHOW_TOKEN = Duration.ofSeconds(5);
	/** A school's 200 players may share an address, and all connect at once after a restart. */
	static final int MAX_WAITING_PER_ADDRESS = 250;
	static final int MAX_WAITING = 400;
	private static final Logger log = LoggerFactory.getLogger(SilentConnections.class);

	private final Clock clock;
	/** By session id, which is that of the STOMP session too. In the order that they came. */
	private final Map<String, Waiting> waiting = new LinkedHashMap<>();
	private final Map<String, Integer> byAddress = new HashMap<>();

	private record Waiting(WebSocketSession session, String address, Instant since) {
	}

	SilentConnections(Clock clock) {
		this.clock = clock;
	}

	@Override
	public WebSocketHandler decorate(WebSocketHandler handler) {
		return new WebSocketHandlerDecorator(handler) {

			@Override
			public void afterConnectionEstablished(WebSocketSession session) throws Exception {
				// First, so that the one that is added can take it on.
				super.afterConnectionEstablished(session);
				Connections.limitTimeToClose(session);
				add(session).forEach(SilentConnections.this::closeAside);
			}

			@Override
			public void afterConnectionClosed(WebSocketSession session, CloseStatus status) throws Exception {
				forget(session.getId());
				super.afterConnectionClosed(session, status);
			}
		};
	}

	/** Returns those that are to be closed to make room. */
	private synchronized List<WebSocketSession> add(WebSocketSession session) {
		InetSocketAddress remote = session.getRemoteAddress();
		String address = remote == null ? "" : remote.getHostString();
		var closed = new ArrayList<WebSocketSession>();
		if (byAddress.getOrDefault(address, 0) >= MAX_WAITING_PER_ADDRESS) {
			closed.add(forgetOldest(address));
		}
		if (waiting.size() >= MAX_WAITING) {
			closed.add(forgetOldest(Collections.max(byAddress.entrySet(), Map.Entry.comparingByValue()).getKey()));
		}
		waiting.put(session.getId(), new Waiting(session, address, clock.instant()));
		byAddress.merge(address, 1, Integer::sum);
		return closed;
	}

	/** The address has at least one waiting. */
	private WebSocketSession forgetOldest(String address) {
		String oldest = waiting.entrySet()
				.stream()
				.filter(one -> one.getValue().address().equals(address))
				.findFirst()
				.orElseThrow()
				.getKey();
		return forget(oldest);
	}

	/** Returns the connection, or null if it was not waiting. */
	private synchronized WebSocketSession forget(String sessionId) {
		Waiting one = waiting.remove(sessionId);
		if (one == null) {
			return null;
		}
		byAddress.computeIfPresent(one.address(), (address, count) -> count == 1 ? null : count - 1);
		return one.session();
	}

	synchronized int waiting() {
		return waiting.size();
	}

	/** The connection has shown a valid token, and may stay. */
	void accepted(String sessionId) {
		forget(sessionId);
	}

	/** Called often by {@link GameTicker}. */
	void close() {
		Instant limit = clock.instant().minus(TIME_TO_SHOW_TOKEN);
		List<String> late;
		synchronized (this) {
			late = waiting.entrySet()
					.stream()
					.filter(one -> !one.getValue().since().isAfter(limit))
					.map(Map.Entry::getKey)
					.toList();
		}
		for (String id : late) {
			WebSocketSession session = forget(id);
			if (session != null) {
				closeAside(session);
			}
		}
	}

	/** Closing may wait for a client that does not read, and no caller must. */
	private void closeAside(WebSocketSession session) {
		Thread.ofVirtual().start(() -> {
			try {
				Connections.drop(session, CloseStatus.POLICY_VIOLATION);
			}
			catch (IOException failure) {
				log.debug("Could not close a silent connection: {}", failure.toString());
			}
		});
	}
}
