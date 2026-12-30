package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

/** What waits to be sent to all connections together is bounded (ADR 0020). */
class LiveBacklogTest {

	private static final int KB = 1024;
	private static final TextMessage MESSAGE = new TextMessage("x".repeat(100 * KB));

	private final LiveBacklog backlog = LiveBacklog.of(1000 * KB);
	private final CountDownLatch read = new CountDownLatch(1);
	private final ArrayList<Thread> writing = new ArrayList<>();
	private int ids;

	private WebSocketSession raw(boolean reads) throws Exception {
		WebSocketSession session = mock(WebSocketSession.class);
		when(session.getId()).thenReturn("s" + ids++);
		when(session.isOpen()).thenReturn(true);
		if (!reads) {
			doAnswer(call -> read.await(30, TimeUnit.SECONDS)).when(session).sendMessage(any());
		}
		return session;
	}

	/** A connection with that many messages sent to it. */
	private WebSocketSession stalled(WebSocketSession raw, int messages) throws Exception {
		WebSocketSession counted = backlog.counted(raw, 60_000, 512 * KB);
		writing.add(Thread.ofVirtual().start(() -> send(counted)));
		verify(raw, timeout(5000)).sendMessage(any());
		for (int i = 1; i < messages; i++) {
			send(counted);
		}
		return counted;
	}

	private static void send(WebSocketSession session) {
		try {
			session.sendMessage(MESSAGE);
		}
		catch (Exception failure) {
			throw new AssertionError(failure);
		}
	}

	@AfterEach
	void end() throws InterruptedException {
		read.countDown();
		for (Thread thread : writing) {
			thread.join(5000);
		}
	}

	@Test
	void aboveTheTotalThoseWithTheMostWaitingAreClosedAndOthersGetOn() throws Exception {
		WebSocketSession most = raw(false);
		stalled(most, 5);
		var others = new ArrayList<WebSocketSession>();
		for (int i = 0; i < 5; i++) {
			others.add(raw(false));
			stalled(others.getLast(), 1);
		}
		assertThat(backlog.waiting()).isEqualTo(1000 * KB);

		WebSocketSession fast = raw(true);
		send(backlog.counted(fast, 60_000, 512 * KB));

		verify(fast).sendMessage(MESSAGE);
		verify(most, timeout(5000)).close(CloseStatus.SESSION_NOT_RELIABLE);
		assertThat(backlog.waiting()).isEqualTo(500 * KB);
	}

	@Test
	void whatHasBeenWrittenIsNoLongerCounted() throws Exception {
		WebSocketSession raw = raw(true);
		WebSocketSession counted = backlog.counted(raw, 60_000, 512 * KB);
		for (int i = 0; i < 100; i++) {
			send(counted);
		}
		assertThat(backlog.waiting()).isZero();
	}
}
