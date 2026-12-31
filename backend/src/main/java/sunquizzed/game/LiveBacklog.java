package sunquizzed.game;

import java.io.IOException;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.handler.WebSocketHandlerDecoratorFactory;
import org.springframework.web.socket.handler.WebSocketSessionDecorator;

/**
 * Bounds what waits to be written to all live connections together (ADR 0020). Each has a bound of
 * its own, but many that read slowly would hold much between them. Above the total, those with the
 * most waiting are closed; their clients connect again and get the latest state.
 */
@Component
class LiveBacklog implements WebSocketHandlerDecoratorFactory {

	static final long MAX_WAITING = 64L << 20;

	private static final Logger log = LoggerFactory.getLogger(LiveBacklog.class);

	/** What one connection has waiting. Guarded by the backlog. */
	private static final class Share {

		long waiting;
		/** Closed, or about to be: nothing more is counted or sent. */
		boolean left;
		WebSocketSession session;
	}

	private final Map<String, Share> shares = new HashMap<>();
	private final long max;
	private long total;

	LiveBacklog() {
		this(MAX_WAITING);
	}

	private LiveBacklog(long max) {
		this.max = max;
	}

	static LiveBacklog of(long max) {
		return new LiveBacklog(max);
	}

	/** The connection as the broker is to send to it, which may be done by many threads. */
	WebSocketSession counted(WebSocketSession session, int timeLimit, int bufferLimit) {
		var share = new Share();
		var written = new WebSocketSessionDecorator(session) {

			@Override
			public void sendMessage(WebSocketMessage<?> message) throws IOException {
				// Read first: writing may use the message up.
				int length = message.getPayloadLength();
				try {
					super.sendMessage(message);
				}
				finally {
					written(share, length);
				}
			}
		};
		var counted = new ConcurrentWebSocketSessionDecorator(written, timeLimit, bufferLimit) {

			@Override
			public void sendMessage(WebSocketMessage<?> message) throws IOException {
				if (waits(share, message.getPayloadLength())) {
					super.sendMessage(message);
				}
			}
		};
		synchronized (this) {
			share.session = counted;
			shares.put(session.getId(), share);
		}
		return counted;
	}

	@Override
	public WebSocketHandler decorate(WebSocketHandler handler) {
		return new WebSocketHandlerDecorator(handler) {

			@Override
			public void afterConnectionClosed(WebSocketSession session, CloseStatus status) throws Exception {
				closed(session.getId());
				super.afterConnectionClosed(session, status);
			}
		};
	}

	synchronized long waiting() {
		return total;
	}

	/** False if the message is not to be sent, as its connection is closed for its backlog. */
	private synchronized boolean waits(Share share, int length) {
		if (share.left) {
			return false;
		}
		share.waiting += length;
		total += length;
		while (total > max) {
			Share largest = shares.values()
					.stream()
					.max(Comparator.comparingLong((Share each) -> each.waiting))
					.orElseThrow();
			leave(largest);
			shares.values().remove(largest);
			log.debug("Closing a live connection that reads too slowly");
			// Closing may wait for the client.
			Thread.ofVirtual().start(() -> close(largest.session));
		}
		return !share.left;
	}

	private synchronized void written(Share share, int length) {
		if (!share.left) {
			share.waiting -= length;
			total -= length;
		}
	}

	private synchronized void closed(String sessionId) {
		Share share = shares.remove(sessionId);
		if (share != null) {
			leave(share);
		}
	}

	private void leave(Share share) {
		if (!share.left) {
			share.left = true;
			total -= share.waiting;
			share.waiting = 0;
		}
	}

	private static void close(WebSocketSession session) {
		try {
			Connections.drop(session, CloseStatus.SESSION_NOT_RELIABLE);
		}
		catch (IOException failure) {
			log.debug("Could not close a slow connection: {}", failure.toString());
		}
	}
}
