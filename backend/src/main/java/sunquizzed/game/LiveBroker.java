package sunquizzed.game;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.support.AbstractSubscribableChannel;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.DelegatingWebSocketMessageBrokerConfiguration;
import org.springframework.web.socket.messaging.SubProtocolWebSocketHandler;

/**
 * Spring's WebSocket broker, as {@code @EnableWebSocketMessageBroker} would set it up, but with what
 * waits to be sent counted by {@link LiveBacklog}. {@link LiveConfiguration} configures it.
 */
@Configuration(proxyBeanMethods = false)
class LiveBroker extends DelegatingWebSocketMessageBrokerConfiguration {

	private final LiveBacklog backlog;

	LiveBroker(LiveBacklog backlog) {
		this.backlog = backlog;
	}

	@Bean
	@Override
	public WebSocketHandler subProtocolWebSocketHandler(AbstractSubscribableChannel clientInboundChannel,
			AbstractSubscribableChannel clientOutboundChannel) {
		var handler = new SubProtocolWebSocketHandler(clientInboundChannel, clientOutboundChannel) {

			@Override
			protected WebSocketSession decorateSession(WebSocketSession session) {
				return backlog.counted(session, getSendTimeLimit(), getSendBufferSizeLimit());
			}
		};
		handler.setPhase(getPhase());
		return handler;
	}
}
