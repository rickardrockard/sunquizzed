package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;

import jakarta.servlet.http.Cookie;
import sunquizzed.game.MutableClock;

class LoginRequestsTest {

	private final MutableClock clock = new MutableClock();

	/** Saves a login and returns the request that Keycloak's return for it would be. */
	private static MockHttpServletRequest save(LoginRequests logins, String state) {
		return save(logins, state, new MockHttpServletRequest());
	}

	private static MockHttpServletRequest save(LoginRequests logins, String state, MockHttpServletRequest request) {
		var response = new MockHttpServletResponse();
		logins.saveAuthorizationRequest(OAuth2AuthorizationRequest.authorizationCode()
				.authorizationUri("/auth")
				.clientId("sunquizzed")
				.state(state)
				.build(), request, response);
		String cookie = response.getHeader("Set-Cookie").split(";")[0];
		var back = new MockHttpServletRequest();
		back.setParameter("state", state);
		back.setCookies(new Cookie(cookie.split("=")[0], cookie.split("=")[1]));
		return back;
	}

	@Test
	void theOldestIsForgottenWhenTooManyWait() {
		var logins = new LoginRequests(clock, 3);
		var returns = IntStream.range(0, 4).mapToObj(i -> save(logins, "state" + i)).toList();

		assertThat(logins.loadAuthorizationRequest(returns.get(0))).isNull();
		assertThat(returns.subList(1, 4))
				.allSatisfy(back -> assertThat(logins.loadAuthorizationRequest(back)).isNotNull());
	}

	private static MockHttpServletRequest save(LoginRequests logins, String state, String address) {
		var request = new MockHttpServletRequest();
		request.setRemoteAddr(address);
		return save(logins, state, request);
	}

	@Test
	void anAddressWithTooManyLoginsUnderWayLosesItsOwnOldest() {
		var logins = new LoginRequests(clock);
		var other = save(logins, "other", "203.0.113.2");
		var returns = IntStream.rangeClosed(0, LoginRequests.MAX_WAITING_PER_ADDRESS)
				.mapToObj(i -> save(logins, "state" + i, "203.0.113.1"))
				.toList();

		assertThat(logins.loadAuthorizationRequest(other)).isNotNull();
		assertThat(logins.loadAuthorizationRequest(returns.get(0))).isNull();
		assertThat(returns.subList(1, returns.size()))
				.allSatisfy(back -> assertThat(logins.loadAuthorizationRequest(back)).isNotNull());
	}

	@Test
	void aLoginNeedsTheCookieThatWasSetForIt() {
		var logins = new LoginRequests(clock);
		var one = save(logins, "one=");
		var two = save(logins, "two=");

		var forged = new MockHttpServletRequest();
		forged.setParameter("state", "one=");
		forged.setCookies(new Cookie("sunquizzed-state-one", two.getCookies()[0].getValue()));

		assertThat(logins.removeAuthorizationRequest(forged, new MockHttpServletResponse())).isNull();
		assertThat(logins.removeAuthorizationRequest(one, new MockHttpServletResponse())).isNotNull();
	}

	@Test
	void oneOfManyReturnsAtOnceGetsTheLogin() throws Exception {
		var logins = new LoginRequests(clock);
		for (int round = 0; round < 50; round++) {
			var back = save(logins, "state" + round);
			try (var threads = Executors.newFixedThreadPool(8)) {
				var taken = threads.invokeAll(IntStream.range(0, 8)
						.<java.util.concurrent.Callable<Object>>mapToObj(i -> () -> logins
								.removeAuthorizationRequest(back, new MockHttpServletResponse()))
						.toList());
				assertThat(taken.stream().map(future -> future.resultNow()).filter(result -> result != null))
						.hasSize(1);
			}
		}
	}

	/** A second request of the same browser for the same login, sent before the first was answered. */
	private static MockHttpServletRequest again(MockHttpServletRequest back) {
		var again = new MockHttpServletRequest();
		again.setParameter("state", back.getParameter("state"));
		again.setCookies(back.getCookies());
		return again;
	}

	@Test
	void whatALoginEndedInIsKnownForAMinuteToTheBrowserThatMadeIt() {
		var logins = new LoginRequests(clock);
		var back = save(logins, "done");
		var other = again(back);
		var forged = again(back);
		forged.setCookies(new Cookie("sunquizzed-state-done", "guessed"));
		logins.removeAuthorizationRequest(back, new MockHttpServletResponse());
		logins.succeeded(back, "session");

		assertThat(logins.loggedInByAnother(other, "session")).isTrue();
		assertThat(logins.loggedInByAnother(other, null)).isTrue();
		assertThat(logins.loggedInByAnother(other, "another session")).isFalse();
		assertThat(logins.loggedInByAnother(forged, "session")).isFalse();
		// Not by itself.
		assertThat(logins.loggedInByAnother(back, "session")).isFalse();
		clock.advance(LoginRequests.REMEMBERED);
		assertThat(logins.loggedInByAnother(other, "session")).isFalse();
	}

	@Test
	void manyRequestsWaitingForOneLoginAreAllToldWhenItIsDone() throws Exception {
		var logins = new LoginRequests(clock);
		for (boolean works : new boolean[] { true, false }) {
			var back = save(logins, "state" + works);
			logins.removeAuthorizationRequest(back, new MockHttpServletResponse());
			try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
				var waiting = IntStream.range(0, 40)
						.mapToObj(i -> threads.submit(() -> logins.loggedInByAnother(again(back), null)))
						.toList();
				if (works) {
					logins.succeeded(back, "session");
				}
				else {
					logins.failed(back);
				}

				for (var one : waiting) {
					assertThat(one.get(5, TimeUnit.SECONDS)).isEqualTo(works);
				}
			}
		}
	}

	@Test
	void aLoginThatDoesNotEndIsNotWaitedForForEver() {
		var logins = new LoginRequests(clock, 10,
				new LoginRequests.Patience(Duration.ofMillis(100), Duration.ofMillis(100)));
		var taken = save(logins, "stuck");
		var never = save(logins, "never");
		logins.removeAuthorizationRequest(taken, new MockHttpServletResponse());

		assertThat(logins.loggedInByAnother(again(taken), null)).isFalse();
		assertThat(logins.loggedInByAnother(again(never), null)).isFalse();
	}

	@Test
	void manyLoginsStartingAtOnceAreAllKept() throws Exception {
		var logins = new LoginRequests(clock);
		List<MockHttpServletRequest> returns;
		try (var threads = Executors.newFixedThreadPool(16)) {
			returns = threads.invokeAll(IntStream.range(0, 500)
					.<java.util.concurrent.Callable<MockHttpServletRequest>>mapToObj(
							i -> () -> save(logins, "s" + i, "203.0.113." + i % 5))
					.toList()).stream().map(future -> future.resultNow()).toList();
		}

		assertThat(returns).allSatisfy(back -> assertThat(logins.loadAuthorizationRequest(back)).isNotNull());
	}
}
