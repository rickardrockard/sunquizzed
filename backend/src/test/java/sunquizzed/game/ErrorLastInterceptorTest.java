package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;

class ErrorLastInterceptorTest {

	private final ErrorLastInterceptor interceptor = new ErrorLastInterceptor();
	/** What is put on the channel again. */
	private final List<Message<?>> resent = new ArrayList<>();
	private final MessageChannel channel = (message, timeout) -> resent.add(message);

	private static Message<?> state(String sessionId) {
		var headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
		headers.setSessionId(sessionId);
		return MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
	}

	private static Message<?> error(String sessionId) {
		var headers = StompHeaderAccessor.create(StompCommand.ERROR);
		headers.setSessionId(sessionId);
		return MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
	}

	private boolean starts(Message<?> message) {
		return interceptor.beforeHandle(message, channel, null) != null;
	}

	private void done(Message<?> message) {
		interceptor.afterMessageHandled(message, channel, null, null);
	}

	@Test
	void anErrorWaitsForWhatIsBeingSentAndIsTheLast() {
		Message<?> first = state("a");
		Message<?> second = state("a");
		Message<?> error = error("a");
		assertThat(starts(first)).isTrue();
		assertThat(starts(second)).isTrue();

		assertThat(starts(error)).isFalse();
		assertThat(starts(state("a"))).isFalse();
		assertThat(starts(error("a"))).isFalse();
		assertThat(starts(state("b"))).isTrue();
		done(first);
		assertThat(resent).isEmpty();
		done(second);
		assertThat(resent).containsExactly(error);

		assertThat(starts(error)).isTrue();
		assertThat(starts(state("a"))).isFalse();
		done(error);
		assertThat(interceptor.connections()).isEqualTo(1);
	}

	@Test
	void anErrorOnAnIdleConnectionGoesAtOnceAndNothingIsKept() {
		Message<?> state = state("a");
		assertThat(starts(state)).isTrue();
		done(state);
		Message<?> error = error("a");

		assertThat(starts(error)).isTrue();
		done(error);

		assertThat(resent).isEmpty();
		assertThat(interceptor.connections()).isZero();
	}
}
