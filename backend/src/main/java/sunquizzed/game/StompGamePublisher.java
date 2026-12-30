package sunquizzed.game;

import org.springframework.context.annotation.Lazy;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.stereotype.Component;

import sunquizzed.error.ErrorCode;

/** Publishes through Spring's STOMP broker. */
@Component
class StompGamePublisher implements GamePublisher {

	/** The one destination that clients may subscribe to is {@code /user} followed by this. */
	static final String QUEUE = "/queue/game";

	private final SimpMessagingTemplate messages;
	private final MessageChannel toClients;
	private final PublicUrl publicUrl;

	// Lazy, because both come from the WebSocket configuration, which needs the game service.
	StompGamePublisher(@Lazy SimpMessagingTemplate messages, @Lazy MessageChannel clientOutboundChannel,
			PublicUrl publicUrl) {
		this.messages = messages;
		this.toClients = clientOutboundChannel;
		this.publicUrl = publicUrl;
	}

	@Override
	public void publish(Participant participant, GameState state) {
		messages.convertAndSendToUser(participant.key, QUEUE, publicUrl.addTo(participant, state));
	}

	@Override
	public void publish(Participant participant, String sessionId, GameState state) {
		var headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
		headers.setSessionId(sessionId);
		headers.setLeaveMutable(true);
		messages.convertAndSendToUser(participant.key, QUEUE, publicUrl.addTo(participant, state),
				headers.getMessageHeaders());
	}

	@Override
	public void refuse(String sessionId, ErrorCode code) {
		// The WebSocket handler closes a connection after sending it an ERROR.
		var headers = StompHeaderAccessor.create(StompCommand.ERROR);
		headers.setSessionId(sessionId);
		headers.setMessage(code.code());
		toClients.send(MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders()));
	}
}
