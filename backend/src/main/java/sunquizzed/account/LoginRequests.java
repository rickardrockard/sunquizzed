package sunquizzed.account;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.Semaphore;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Predicate;

import org.springframework.security.oauth2.client.web.AuthorizationRequestRepository;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;
import org.springframework.security.oauth2.core.endpoint.OAuth2ParameterNames;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * The logins that have been sent to Keycloak and not yet come back. Spring's own keeps one in the
 * session, so a second tab would break the first one. Here each has its own entry, by its
 * {@code state}, and its own cookie, which proves that this browser started it.
 * <p>
 * For a short while it also knows how those that did come back ended, for a browser with two tabs
 * that logged in at the same moment (ADR 0013).
 */
class LoginRequests implements AuthorizationRequestRepository<OAuth2AuthorizationRequest> {

	/** How long a login may take, from "Log in" to coming back. */
	static final Duration AGE = Duration.ofHours(4);
	/** How long the end of a login is remembered: the other tab returns within seconds. */
	static final Duration REMEMBERED = Duration.ofMinutes(1);
	/** More than any real room of people; the oldest are dropped beyond it. */
	static final int MAX_WAITING = 10_000;
	/** Those of one address (ADR 0020), so that one client cannot push out the logins of others. */
	static final int MAX_WAITING_PER_ADDRESS = 200;

	static final String COOKIE_PREFIX = "sunquizzed-state-";
	/**
	 * Longer than any login is waited for: a page of Keycloak that was left open still logs in, and
	 * the cookie then tells that this browser started it.
	 */
	static final Duration COOKIE_AGE = Duration.ofDays(30);
	/** A browser keeps only this many, or the headers of its requests would grow too large. */
	static final int MAX_COOKIES = 10;
	private static final String COOKIE_PATH = "/api";
	/** Where the request attribute holds the page to return to. */
	static final String RETURN_TO = LoginRequests.class.getName() + ".returnTo";

	/** An attribute of a login: who pressed "Koppla Google" to start it. */
	static final String CONNECT = LoginRequests.class.getName() + ".connect";
	/** The request attribute that holds the {@link Linking}, if the return says that Google was linked. */
	static final String LINKING = LoginRequests.class.getName() + ".linking";

	/** Who pressed "Koppla Google", and when. */
	record Linking(String subject, Instant at) {
	}

	/** How many requests may wait for another one at once, far below the server's threads. */
	private static final int MAX_WAITERS = 50;
	/** The states that this request took, in a request attribute. */
	private static final String TAKEN = LoginRequests.class.getName() + ".taken";

	private static final SecureRandom RANDOM = new SecureRandom();

	private record Waiting(OAuth2AuthorizationRequest request, String secret, String returnTo, String address,
			Instant until) {
	}

	/** A login that has come back. It is not done while the code is being exchanged. */
	private record Taken(String secret, boolean done, boolean succeeded, String session, Instant until) {
	}

	/**
	 * How long to wait for another request: for a return that is being worked on, and for one that
	 * has not arrived yet. Real time, not that of the clock.
	 */
	record Patience(Duration running, Duration notArrived) {

		/** Longer than Keycloak and the database may take; then about two tabs that are just apart. */
		static final Patience DEFAULT = new Patience(Duration.ofSeconds(10), Duration.ofSeconds(3));
	}

	private enum Others {
		SUCCEEDED, RUNNING, NOT_ARRIVED, NONE
	}

	private final Clock clock;
	private final int capacity;
	private final Patience patience;
	private final ReentrantLock lock = new ReentrantLock();
	/** Signalled when a login is taken or done. */
	private final Condition changed = lock.newCondition();
	private final Semaphore waiters = new Semaphore(MAX_WAITERS);
	/** By the name of the login's cookie. Oldest first. Guarded by the lock. */
	private final Map<String, Waiting> waiting = new LinkedHashMap<>();
	/** By the name of the login's cookie. Oldest first. Guarded by the lock. */
	private final Map<String, Taken> taken = new LinkedHashMap<>();

	LoginRequests(Clock clock) {
		this(clock, MAX_WAITING, Patience.DEFAULT);
	}

	LoginRequests(Clock clock, int capacity) {
		this(clock, capacity, Patience.DEFAULT);
	}

	LoginRequests(Clock clock, int capacity, Patience patience) {
		this.clock = clock;
		this.capacity = capacity;
		this.patience = patience;
	}

	/** Whether this browser started the login that it now comes back from, also if it is forgotten. */
	static boolean startedHere(HttpServletRequest request) {
		String state = request.getParameter(OAuth2ParameterNames.STATE);
		return state != null && Cookies.get(request, cookieName(state)) != null;
	}

	@Override
	public void saveAuthorizationRequest(OAuth2AuthorizationRequest login, HttpServletRequest request,
			HttpServletResponse response) {
		byte[] bytes = new byte[32];
		RANDOM.nextBytes(bytes);
		// The time, by which the oldest cookie is found, and the proof.
		String secret = clock.instant().toEpochMilli() + "."
				+ Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
		var entry = new Waiting(login, secret, ReturnTo.path(request.getParameter("returnTo")),
				request.getRemoteAddr(), clock.instant().plus(AGE));
		lock.lock();
		try {
			waiting.put(cookieName(login.getState()), entry);
			keepWithinShare(entry.address());
			var oldest = waiting.values().iterator();
			while (waiting.size() > capacity) {
				oldest.next();
				oldest.remove();
			}
		}
		finally {
			lock.unlock();
		}
		removeOldestCookies(request, response);
		// Not only for the way back: a new login must see the earlier ones to remove the oldest.
		Cookies.set(request, response, cookieName(login.getState()), secret, COOKIE_PATH, COOKIE_AGE);
	}

	/** Forgets the oldest login of this address if it has too many. Holding the lock. */
	private void keepWithinShare(String address) {
		Predicate<Waiting> same = login -> Objects.equals(address, login.address());
		if (waiting.values().stream().filter(same).count() > MAX_WAITING_PER_ADDRESS) {
			waiting.values().stream().filter(same).findFirst().ifPresent(waiting.values()::remove);
		}
	}

	/** Makes room for one more. */
	private static void removeOldestCookies(HttpServletRequest request, HttpServletResponse response) {
		Cookie[] sent = request.getCookies();
		if (sent == null) {
			return;
		}
		var states = Arrays.stream(sent)
				.filter(cookie -> cookie.getName().startsWith(COOKIE_PREFIX))
				.sorted(Comparator.comparingLong(cookie -> startedAt(cookie.getValue())))
				.toList();
		for (int i = 0; i <= states.size() - MAX_COOKIES; i++) {
			Cookies.set(request, response, states.get(i).getName(), "", COOKIE_PATH, Duration.ZERO);
		}
	}

	private static long startedAt(String value) {
		try {
			return Long.parseLong(value.substring(0, Math.max(value.indexOf('.'), 0)));
		}
		catch (NumberFormatException unknown) {
			return 0;
		}
	}

	@Override
	public OAuth2AuthorizationRequest loadAuthorizationRequest(HttpServletRequest request) {
		Waiting entry = find(request, false);
		return entry == null ? null : entry.request();
	}

	/** Takes the login that this return is for, once. */
	@Override
	public OAuth2AuthorizationRequest removeAuthorizationRequest(HttpServletRequest request,
			HttpServletResponse response) {
		Waiting entry = find(request, true);
		if (startedHere(request)) {
			Cookies.set(request, response, cookieName(request.getParameter(OAuth2ParameterNames.STATE)), "",
					COOKIE_PATH, Duration.ZERO);
		}
		if (entry == null) {
			return null;
		}
		request.setAttribute(RETURN_TO, entry.returnTo());
		if (entry.request().getAttribute(CONNECT) instanceof String subject
				&& "success".equals(request.getParameter("kc_action_status"))) {
			request.setAttribute(LINKING, new Linking(subject, entry.until().minus(AGE)));
		}
		return entry.request();
	}

	private Waiting find(HttpServletRequest request, boolean remove) {
		String state = request.getParameter(OAuth2ParameterNames.STATE);
		if (state == null) {
			return null;
		}
		String name = cookieName(state);
		String secret = Cookies.get(request, name);
		lock.lock();
		try {
			Waiting entry = waiting.get(name);
			if (entry == null || secret == null || !same(secret, entry.secret())
					|| !clock.instant().isBefore(entry.until())) {
				return null;
			}
			if (remove) {
				waiting.remove(name);
				remember(name, new Taken(entry.secret(), false, false, null, clock.instant().plus(REMEMBERED)));
				request.setAttribute(TAKEN, name);
			}
			return entry;
		}
		finally {
			lock.unlock();
		}
	}

	/** Holding the lock. */
	private void remember(String name, Taken login) {
		var oldest = taken.values().iterator();
		while (oldest.hasNext() && (taken.size() >= capacity || !clock.instant().isBefore(oldest.next().until()))) {
			if (taken.size() >= capacity) {
				oldest.next();
			}
			oldest.remove();
		}
		taken.put(name, login);
		changed.signalAll();
	}

	/**
	 * The login that this request took has ended. Call it when the answer has been sent, so that a
	 * request that waits for it is answered later.
	 *
	 * @param session the session of Keycloak that the browser is now logged in by
	 */
	void succeeded(HttpServletRequest request, String session) {
		done(request, true, session);
	}

	void failed(HttpServletRequest request) {
		done(request, false, null);
	}

	private void done(HttpServletRequest request, boolean succeeded, String session) {
		if (!(request.getAttribute(TAKEN) instanceof String name)) {
			return;
		}
		lock.lock();
		try {
			taken.computeIfPresent(name, (key, login) -> new Taken(login.secret(), true, succeeded, session,
					clock.instant().plus(REMEMBERED)));
			changed.signalAll();
		}
		finally {
			lock.unlock();
		}
	}

	/**
	 * Whether another request of this browser has logged it in, or does so while this one waits:
	 * one for a login whose cookie this request still carries, so it was sent before the browser
	 * had that answer.
	 *
	 * @param session the session of Keycloak that this return names, or null if it names none
	 */
	boolean loggedInByAnother(HttpServletRequest request, String session) {
		if (!waiters.tryAcquire()) {
			return false;
		}
		lock.lock();
		try {
			long running = patience.running().toNanos();
			long notArrived = patience.notArrived().toNanos();
			while (true) {
				Others others = others(request, session);
				if (others == Others.RUNNING && running > 0) {
					running = changed.awaitNanos(running);
				}
				else if (others == Others.NOT_ARRIVED && notArrived > 0) {
					notArrived = changed.awaitNanos(notArrived);
				}
				else {
					return others == Others.SUCCEEDED;
				}
			}
		}
		catch (InterruptedException interrupted) {
			Thread.currentThread().interrupt();
			return false;
		}
		finally {
			lock.unlock();
			waiters.release();
		}
	}

	/** Holding the lock. */
	private Others others(HttpServletRequest request, String session) {
		Cookie[] sent = request.getCookies();
		Others found = Others.NONE;
		for (Cookie cookie : sent == null ? new Cookie[0] : sent) {
			String name = cookie.getName();
			if (!name.startsWith(COOKIE_PREFIX) || name.equals(request.getAttribute(TAKEN))) {
				continue;
			}
			Taken login = taken.get(name);
			if (login != null && same(cookie.getValue(), login.secret())
					&& clock.instant().isBefore(login.until())) {
				if (login.succeeded() && (session == null || session.equals(login.session()))) {
					return Others.SUCCEEDED;
				}
				if (!login.done()) {
					found = Others.RUNNING;
				}
			}
			Waiting coming = waiting.get(name);
			if (found == Others.NONE && coming != null && same(cookie.getValue(), coming.secret())
					&& clock.instant().isBefore(coming.until())) {
				found = Others.NOT_ARRIVED;
			}
		}
		return found;
	}

	private static boolean same(String a, String b) {
		return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
	}

	/** Without the padding of Base64, which a cookie name may not hold. */
	private static String cookieName(String state) {
		return COOKIE_PREFIX + state.replace("=", "");
	}
}
