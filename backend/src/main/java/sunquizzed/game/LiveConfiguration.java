package sunquizzed.game;

import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Lazy;
import org.springframework.core.task.VirtualThreadTaskExecutor;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;

/** The WebSocket at {@code /api/live}, see "Connection" in {@code docs/contracts/live-game.md}. */
@Configuration(proxyBeanMethods = false)
class LiveConfiguration implements WebSocketMessageBrokerConfigurer {

	private static final long HEARTBEAT_MILLIS = 5000;
	/** Clients send only small frames. */
	private static final int MAX_INCOMING_BYTES = 8 * 1024;
	/** The host gets the list of players at each join, so many joins at once add up. */
	private static final int MAX_WAITING_BYTES = 512 * 1024;

	private final LiveConnectionGuard guard;
	private final TaskScheduler scheduler;

	private final PublicUrl publicUrl;
	private final SilentConnections silent;

	private final LiveBacklog backlog;

	private final ProxyUpgradeCheck upgradeCheck;

	LiveConfiguration(@Lazy LiveConnectionGuard guard, @Lazy TaskScheduler messageBrokerTaskScheduler,
			PublicUrl publicUrl, SilentConnections silent, LiveBacklog backlog, ProxyUpgradeCheck upgradeCheck) {
		this.upgradeCheck = upgradeCheck;
		this.backlog = backlog;
		this.silent = silent;
		this.publicUrl = publicUrl;
		this.guard = guard;
		this.scheduler = messageBrokerTaskScheduler;
	}

	/** Pages of the same origin may connect, and those of {@code PUBLIC_URL}. No others. */
	@Override
	public void registerStompEndpoints(StompEndpointRegistry registry) {
		var endpoint = registry.addEndpoint("/api/live");
		endpoint.addInterceptors(upgradeCheck);
		if (publicUrl.origin() != null) {
			endpoint.setAllowedOrigins(publicUrl.origin());
		}
	}

	@Override
	public void configureMessageBroker(MessageBrokerRegistry registry) {
		// The messages to a connection are written in the order that they were published, although
		// each has a thread of its own. The next is let go once the one before it is queued for
		// writing, so a slow client does not stop its queue from filling up and hitting the limits.
		registry.setPreservePublishOrder(true);
		registry.enableSimpleBroker("/queue")
				.setHeartbeatValue(new long[] { HEARTBEAT_MILLIS, HEARTBEAT_MILLIS })
				.setTaskScheduler(scheduler);
	}

	@Override
	public void configureClientInboundChannel(ChannelRegistration registration) {
		registration.interceptors(guard);
	}

	@Override
	public void configureClientOutboundChannel(ChannelRegistration registration) {
		// A write to a client that does not read blocks its thread until Tomcat gives up. In a pool,
		// a few such clients would hold up every game. The rest of what waits for such a client is
		// only queued, up to the limits below, so each of them blocks one virtual thread.
		registration.executor(new VirtualThreadTaskExecutor("live-out-"));
		registration.interceptors(new ErrorLastInterceptor());
	}

	@Override
	public void configureWebSocketTransport(WebSocketTransportRegistration registration) {
		registration.addDecoratorFactory(silent);
		registration.addDecoratorFactory(backlog);
		registration.setMessageSizeLimit(MAX_INCOMING_BYTES).setSendBufferSizeLimit(MAX_WAITING_BYTES);
	}
}
