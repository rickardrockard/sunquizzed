package sunquizzed.game;

import java.security.Principal;

import org.springframework.context.event.EventListener;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.simp.user.UserDestinationMessageHandler;
import org.springframework.messaging.support.ExecutorChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.ErrorCounts;

/**
 * Stands between the clients and the broker (ADR 0008). Clients are untrusted: a frame gets through
 * only if it is listed here. In particular they never send, and subscribe only to their own state.
 */
@Component
class LiveConnectionGuard implements ExecutorChannelInterceptor {

	private static final String ALLOWED_DESTINATION = "/user" + StompGamePublisher.QUEUE;

	private final GameService games;
	private final GamePublisher publisher;

	private final SilentConnections silent;

	LiveConnectionGuard(GameService games, GamePublisher publisher, SilentConnections silent) {
		this.silent = silent;
		this.games = games;
		this.publisher = publisher;
	}

	@Override
	public Message<?> preSend(Message<?> message, MessageChannel channel) {
		String sessionId = SimpMessageHeaderAccessor.getSessionId(message.getHeaders());
		SimpMessageType type = SimpMessageHeaderAccessor.getMessageType(message.getHeaders());
		return switch (type) {
			case CONNECT -> connect(message, sessionId);
			case DISCONNECT, UNSUBSCRIBE, HEARTBEAT -> message;
			case SUBSCRIBE -> subscribe(message, sessionId);
			case null, default -> refuse(sessionId);
		};
	}

	private Message<?> connect(Message<?> message, String sessionId) {
		StompHeaderAccessor headers = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
		try {
			String key = games.connect(sessionId, headers.getPasscode()).key;
			Principal user = () -> key;
			headers.setUser(user);
			silent.accepted(sessionId);
			return message;
		}
		catch (ApiException refused) {
			ErrorCounts.count(refused.code());
			publisher.refuse(sessionId, refused.code());
			return null;
		}
	}

	private Message<?> subscribe(Message<?> message, String sessionId) {
		// A connection that has been refused gets nothing more, not even another error.
		if (!games.isConnected(sessionId)) {
			return null;
		}
		boolean own = ALLOWED_DESTINATION.equals(SimpMessageHeaderAccessor.getDestination(message.getHeaders()));
		return own && isFirstSubscription(message) ? message : refuse(sessionId);
	}

	/**
	 * A connection gets one subscription, also if it unsubscribes: every one would get its own copy
	 * of every state. Unsubscribing cannot be counted on to free it for another, because the two
	 * frames are handled by different threads and may take effect in either order.
	 */
	private static boolean isFirstSubscription(Message<?> message) {
		return SimpMessageHeaderAccessor.getSessionAttributes(message.getHeaders())
				.putIfAbsent("subscribed", true) == null;
	}

	private Message<?> refuse(String sessionId) {
		if (games.isConnected(sessionId)) {
			games.disconnected(sessionId);
			ErrorCounts.count(ErrorCode.NOT_ALLOWED);
			publisher.refuse(sessionId, ErrorCode.NOT_ALLOWED);
		}
		return null;
	}

	/**
	 * Sends the first state once the subscription is in place. Sent any earlier, such as when the
	 * subscribe event is published, it is sometimes lost.
	 */
	@Override
	public void afterMessageHandled(Message<?> message, MessageChannel channel, MessageHandler handler,
			Exception failure) {
		if (handler instanceof UserDestinationMessageHandler && SimpMessageType.SUBSCRIBE
				.equals(SimpMessageHeaderAccessor.getMessageType(message.getHeaders()))) {
			games.subscribed(SimpMessageHeaderAccessor.getSessionId(message.getHeaders()));
		}
	}

	@EventListener
	void disconnected(SessionDisconnectEvent event) {
		games.disconnected(event.getSessionId());
	}
}
