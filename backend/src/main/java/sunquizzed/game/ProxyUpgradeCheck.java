package sunquizzed.game;

import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;

/**
 * Says once, not at each try, that the proxy in front of the app does not pass on WebSocket. nginx
 * sets the header, see {@code frontend/nginx/default.conf.template}.
 */
@Component
class ProxyUpgradeCheck implements HandshakeInterceptor {

	private static final Logger log = LoggerFactory.getLogger(ProxyUpgradeCheck.class);

	private final AtomicBoolean said = new AtomicBoolean();

	@Override
	public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler handler,
			Map<String, Object> attributes) {
		var headers = request.getHeaders();
		if ("1".equals(headers.getFirst("X-From-Proxy")) && !"websocket".equalsIgnoreCase(headers.getUpgrade())
				&& said.compareAndSet(false, true)) {
			log.warn("/api/live was asked for through TRUSTED_PROXY without the upgrade to WebSocket, so live "
					+ "games do not work: the proxy must pass it on, see docs/going-online.md, step 8. "
					+ "This is said once.");
		}
		return true;
	}

	@Override
	public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler handler,
			Exception failure) {
		// Nothing to do.
	}
}
