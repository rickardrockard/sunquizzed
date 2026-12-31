package sunquizzed.account;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

import sunquizzed.Secrets;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/**
 * The administrator (ADR 0024): a name and password from the environment, the sessions of those who
 * gave them, and the lock against guessing. All in memory, so a restart, which a change of the
 * password needs, ends every session. The administrator is no account.
 */
@Component
class Administrator {

	static final int MIN_PASSWORD = 15;
	static final int MAX_WRONG = 5;
	static final Duration LOCK = Duration.ofMinutes(15);
	static final Duration IDLE = Duration.ofMinutes(30);
	static final Duration LIFE = Duration.ofHours(12);

	private static final Logger log = LoggerFactory.getLogger(Administrator.class);

	/** Who is logged in, as the security context holds it. */
	private static final class Login extends AbstractAuthenticationToken {

		private static final long serialVersionUID = 1L;

		/** Whether it is a user's own login, of an account with the mark (ADR 0031). */
		private final boolean ofAccount;

		private Login(boolean ofAccount) {
			super(AuthorityUtils.NO_AUTHORITIES);
			this.ofAccount = ofAccount;
			setAuthenticated(true);
		}

		@Override
		public Object getCredentials() {
			return "";
		}

		@Override
		public Object getPrincipal() {
			return "administrator";
		}
	}

	private record Session(Instant since, Instant used) {

		boolean isOver(Instant now) {
			return !now.isBefore(used.plus(IDLE)) || !now.isBefore(since.plus(LIFE));
		}
	}

	/** For each address, the lock of which a refusal has been logged: the time it began. */
	private final Map<String, Instant> refusedInLock = new ConcurrentHashMap<>();
	/** Null if there is no administrator, and so for {@code password}. Hashes, of equal length. */
	private final byte[] username;
	private final byte[] password;
	private final Clock clock;
	private final SecureRandom random = new SecureRandom();
	private final Map<String, Session> sessions = new ConcurrentHashMap<>();
	/** The times of the latest wrong passwords of each address, oldest first. */
	private final Map<String, Deque<Instant>> wrong = new ConcurrentHashMap<>();

	@Autowired
	Administrator(ConfigurableEnvironment environment, Clock clock) {
		this(Secrets.read(environment, "ADMIN_USERNAME"), Secrets.read(environment, "ADMIN_PASSWORD"), clock);
	}

	Administrator(String username, String password, Clock clock) {
		this.clock = clock;
		boolean setUp = false;
		if (username.isBlank() || password.isBlank()) {
			log.info("There is no administrator: ADMIN_USERNAME and ADMIN_PASSWORD are not both set");
		}
		else if (password.codePointCount(0, password.length()) < MIN_PASSWORD) {
			log.warn("There is no administrator: ADMIN_PASSWORD has fewer than {} characters", MIN_PASSWORD);
		}
		else {
			setUp = true;
		}
		this.username = setUp ? hash(username) : null;
		this.password = setUp ? hash(password) : null;
	}

	boolean isSetUp() {
		return password != null;
	}

	/** Whether the current request is the administrator's. */
	static boolean loggedIn() {
		return SecurityContextHolder.getContext().getAuthentication() instanceof Login;
	}

	/** Whether the current request is an administrator's by a user's own login. */
	static boolean byAccount() {
		return SecurityContextHolder.getContext().getAuthentication() instanceof Login login && login.ofAccount;
	}

	static Authentication login(boolean ofAccount) {
		return new Login(ofAccount);
	}

	/**
	 * A new session. The check of the lock, the password and the count are one step for each
	 * address, so that guesses sent at the same time cannot get past the lock.
	 *
	 * @param address the client's
	 * @return the secret of the session
	 * @throws ApiException {@code too_many_attempts} while the address is locked, or
	 * {@code wrong_password}
	 */
	String logIn(String name, String word, String address) {
		forgetOld();
		var refusal = new ErrorCode[1];
		var quiet = new boolean[1];
		wrong.compute(group(address), (key, times) -> {
			Instant now = clock.instant();
			Deque<Instant> recent = times == null ? new ArrayDeque<>() : times;
			if (recent.size() >= MAX_WRONG && now.isBefore(recent.getLast().plus(LOCK))) {
				refusal[0] = ErrorCode.TOO_MANY_ATTEMPTS;
				quiet[0] = recent.getLast().equals(refusedInLock.put(key, recent.getLast()));
				return recent;
			}
			while (!recent.isEmpty() && !now.isBefore(recent.getFirst().plus(LOCK))) {
				recent.removeFirst();
			}
			// A lock that has passed starts the count anew.
			if (recent.size() >= MAX_WRONG) {
				recent.clear();
			}
			// Both are compared, so that the time taken does not tell which was wrong.
			if (MessageDigest.isEqual(username, hash(name)) & MessageDigest.isEqual(password, hash(word))) {
				return null;
			}
			refusal[0] = ErrorCode.WRONG_PASSWORD;
			recent.add(now);
			return recent;
		});
		if (refusal[0] != null) {
			// Refusals of a locked address are many: the first of each lock is enough.
			if (!quiet[0]) {
				// Not the name that was given: it may be a password in the wrong field.
				log.warn("An administrator login from {} failed: {}", SecurityConfiguration.forLog(address),
						refusal[0].code());
			}
			throw new ApiException(refusal[0]);
		}
		var secret = new byte[32];
		random.nextBytes(secret);
		String session = Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
		Instant now = clock.instant();
		sessions.put(session, new Session(now, now));
		return session;
	}

	/** Whether the secret is of a session that goes on, which this use keeps from idling. */
	boolean use(String session) {
		Instant now = clock.instant();
		return session != null && sessions.computeIfPresent(session,
				(key, found) -> found.isOver(now) ? null : new Session(found.since(), now)) != null;
	}

	void logOut(String session) {
		if (session != null) {
			sessions.remove(session);
		}
	}

	private void forgetOld() {
		Instant now = clock.instant();
		sessions.values().removeIf(session -> session.isOver(now));
		for (String address : wrong.keySet()) {
			wrong.computeIfPresent(address,
					(key, times) -> now.isBefore(times.getLast().plus(LOCK)) ? times : null);
		}
		refusedInLock.keySet().retainAll(wrong.keySet());
	}

	/** An IPv6 address counts as its /64, which one client has all of (ADR 0020). */
	static String group(String address) {
		if (address.indexOf(':') < 0) {
			return address;
		}
		try {
			// A literal address, so nothing is looked up.
			byte[] bytes = InetAddress.getByName(address).getAddress();
			return bytes.length == 16 ? java.util.HexFormat.of().formatHex(bytes, 0, 8) + "/64" : address;
		}
		catch (UnknownHostException invalid) {
			return address;
		}
	}

	private static byte[] hash(String text) {
		try {
			return MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
		}
		catch (NoSuchAlgorithmException missing) {
			throw new IllegalStateException(missing);
		}
	}
}
