package sunquizzed.game;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ExecutorChannelInterceptor;

/**
 * Makes sure that an {@code ERROR} reaches its client. Spring closes the connection right after
 * handing an {@code ERROR} over, and if another message to the same connection is still being
 * written then, the {@code ERROR} is only queued, and thrown away by the close. So an {@code ERROR}
 * waits here until nothing else is being sent to its connection, and nothing is sent after it. No
 * thread waits.
 */
class ErrorLastInterceptor implements ExecutorChannelInterceptor {

	/** The connections that are being sent to right now, or have an error waiting. */
	private final Map<String, Outgoing> connections = new ConcurrentHashMap<>();

	/** Changed only within {@code compute} of the map. */
	private static final class Outgoing {

		int sending;
		Message<?> error;
	}

	@Override
	public Message<?> beforeHandle(Message<?> message, MessageChannel channel, MessageHandler handler) {
		String sessionId = SimpMessageHeaderAccessor.getSessionId(message.getHeaders());
		if (sessionId == null) {
			return message;
		}
		boolean error = StompCommand.ERROR.equals(StompHeaderAccessor.wrap(message).getCommand());
		var send = new AtomicBoolean();
		connections.compute(sessionId, (id, known) -> {
			Outgoing outgoing = known == null ? new Outgoing() : known;
			if (error) {
				if (outgoing.error == null) {
					outgoing.error = message;
				}
				// Comes back here once the others are done.
				send.set(outgoing.error == message && outgoing.sending == 0);
			}
			else {
				send.set(outgoing.error == null);
			}
			if (send.get()) {
				outgoing.sending++;
			}
			return outgoing;
		});
		return send.get() ? message : null;
	}

	@Override
	public void afterMessageHandled(Message<?> message, MessageChannel channel, MessageHandler handler,
			Exception failure) {
		String sessionId = SimpMessageHeaderAccessor.getSessionId(message.getHeaders());
		if (sessionId == null) {
			return;
		}
		var waiting = new AtomicReference<Message<?>>();
		connections.compute(sessionId, (id, outgoing) -> {
			// Nothing to do after the error itself: the connection is closed.
			if (outgoing == null || outgoing.error == message) {
				return null;
			}
			if (--outgoing.sending > 0) {
				return outgoing;
			}
			waiting.set(outgoing.error);
			return outgoing.error == null ? null : outgoing;
		});
		if (waiting.get() != null) {
			channel.send(waiting.get());
		}
	}

	int connections() {
		return connections.size();
	}
}
