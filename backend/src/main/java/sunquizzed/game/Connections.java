package sunquizzed.game;

import java.io.IOException;

import org.apache.tomcat.websocket.WsSession;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.adapter.NativeWebSocketSession;
import org.springframework.web.socket.handler.WebSocketSessionDecorator;

import jakarta.websocket.CloseReason;

/** What this module asks of Tomcat that Spring has no way to ask for. */
final class Connections {

	/** How long a connection that has been closed waits for the client to close it too. */
	private static final long TIME_TO_ANSWER_A_CLOSE_MILLIS = 5000;

	private Connections() {
	}

	static void limitTimeToClose(WebSocketSession session) {
		WsSession tomcat = tomcat(session);
		if (tomcat != null) {
			tomcat.getUserProperties()
					.put("org.apache.tomcat.websocket.SESSION_CLOSE_TIMEOUT", TIME_TO_ANSWER_A_CLOSE_MILLIS);
		}
	}

	/** Closes at once, without waiting for the client, so that its place is free right away. */
	static void drop(WebSocketSession session, CloseStatus status) throws IOException {
		WsSession tomcat = tomcat(session);
		if (tomcat != null) {
			tomcat.closeImmediately(new CloseReason(CloseReason.CloseCodes.getCloseCode(status.getCode()), ""));
		}
		else {
			session.close(status);
		}
	}

	private static WsSession tomcat(WebSocketSession session) {
		return WebSocketSessionDecorator.unwrap(session) instanceof NativeWebSocketSession wrapper
				? wrapper.getNativeSession(WsSession.class)
				: null;
	}
}
