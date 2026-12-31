package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;

/** The connections that have not shown a token (ADR 0020). */
class SilentConnectionsTest {

	private final MutableClock clock = new MutableClock();
	private final SilentConnections silent = new SilentConnections(clock);
	private final WebSocketHandler handler = silent.decorate(mock(WebSocketHandler.class));
	private int ids;

	private WebSocketSession connect(String address) throws Exception {
		WebSocketSession session = mock(WebSocketSession.class);
		when(session.getId()).thenReturn("s" + ids++);
		when(session.getRemoteAddress()).thenReturn(InetSocketAddress.createUnresolved(address, 1));
		handler.afterConnectionEstablished(session);
		return session;
	}

	private static void assertClosed(WebSocketSession session) throws Exception {
		verify(session, timeout(5000)).close(CloseStatus.POLICY_VIOLATION);
	}

	private static boolean closed(WebSocketSession session) {
		return Mockito.mockingDetails(session)
				.getInvocations()
				.stream()
				.anyMatch(call -> call.getMethod().getName().equals("close"));
	}

	@Test
	void aSchoolThatConnectsAtTheSameTimeGetsIn() throws Exception {
		var school = new ArrayList<WebSocketSession>();
		for (int i = 0; i < 200; i++) {
			school.add(connect("10.0.0.1"));
		}
		school.forEach(session -> silent.accepted(session.getId()));

		assertThat(school).noneMatch(SilentConnectionsTest::closed);
		assertThat(silent.waiting()).isZero();
	}

	@Test
	void anAddressKeepsOnlySoManyWaitingAndItsOldestGiveWay() throws Exception {
		WebSocketSession other = connect("10.0.0.2");
		var first = new ArrayList<WebSocketSession>();
		for (int i = 0; i < SilentConnections.MAX_WAITING_PER_ADDRESS + 2; i++) {
			first.add(connect("10.0.0.1"));
		}

		assertClosed(first.get(0));
		assertClosed(first.get(1));
		assertThat(first.subList(2, first.size())).noneMatch(SilentConnectionsTest::closed);
		assertThat(closed(other)).isFalse();
		assertThat(silent.waiting()).isEqualTo(SilentConnections.MAX_WAITING_PER_ADDRESS + 1);
	}

	@Test
	void onlySoManyWaitInAllAndTheNewestGetIn() throws Exception {
		List<WebSocketSession> all = new ArrayList<>();
		for (int i = 0; i < SilentConnections.MAX_WAITING; i++) {
			all.add(connect("10.0.0." + i % 3));
		}
		WebSocketSession newest = connect("10.0.1.1");

		assertClosed(all.getFirst());
		assertThat(closed(newest)).isFalse();
		assertThat(silent.waiting()).isEqualTo(SilentConnections.MAX_WAITING);
	}

	@Test
	void anAddressWithFewWaitingKeepsThemWhileOthersComeAndGo() throws Exception {
		WebSocketSession player = connect("10.0.2.1");
		for (int i = 0; i < 10 * SilentConnections.MAX_WAITING; i++) {
			connect("10.0.0." + i % 2);
		}

		assertThat(closed(player)).isFalse();
	}

	@Test
	void eachIsClosedAfterAShortTime() throws Exception {
		WebSocketSession session = connect("10.0.0.1");
		clock.advance(SilentConnections.TIME_TO_SHOW_TOKEN.minusMillis(1));
		silent.close();
		assertThat(silent.waiting()).isOne();

		clock.advance(java.time.Duration.ofMillis(1));
		silent.close();
		assertClosed(session);
		assertThat(silent.waiting()).isZero();
	}
}
