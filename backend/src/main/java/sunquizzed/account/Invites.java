package sunquizzed.account;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import jakarta.annotation.PreDestroy;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/**
 * The module's public service: requests for an invite, and invites (ADR 0025). The log names the
 * id of one, never its address or its token.
 */
@Service
public class Invites {

	/** No more are requested while this many rows began as requests. */
	static final int MAX_REQUESTED = 100;
	static final Duration LIFE = Duration.ofDays(14);

	private static final int TOKEN_BYTES = 32;
	/** As the tokens made here are written. */
	private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_-]{43}");
	private static final Logger log = LoggerFactory.getLogger(Invites.class);

	/** An invite that a token opens. */
	record Invite(UUID id, String email, UUID maker) {
	}

	/** A user's own invite, as it is listed. */
	record Own(UUID id, Instant expiresAt) {
	}

	/** What a user has: how many more they can make, and those that work. */
	record Owned(int left, List<Own> invites) {
	}

	/** A new link: the token is in no other place than this. */
	record Link(UUID id, String token, Instant expiresAt) {
	}

	private final InviteRepository repository;
	private final Accounts accounts;
	private final TransactionTemplate transaction;
	private final Clock clock;
	private final Duration cleanUp;
	private final SecureRandom random = new SecureRandom();
	/** When to delete again is real time. What has run out goes by the clock. */
	private final ScheduledExecutorService worker = Executors
			.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("invites").daemon().factory());

	Invites(InviteRepository repository, Accounts accounts, TransactionTemplate transaction, Clock clock,
			@Value("${sunquizzed.invite-cleanup}") Duration cleanUp) {
		this.repository = repository;
		this.accounts = accounts;
		this.transaction = transaction;
		this.clock = clock;
		this.cleanUp = cleanUp;
	}

	@EventListener(ApplicationReadyEvent.class)
	void start() {
		worker.scheduleWithFixedDelay(this::forgetExpired, 0, cleanUp.toMillis(), TimeUnit.MILLISECONDS);
	}

	@PreDestroy
	void stop() {
		worker.shutdownNow();
	}

	/** Deletes those that have run out. */
	void forgetExpired() {
		try {
			repository.deleteExpired(clock.instant());
		}
		catch (RuntimeException failure) {
			// Caught, or the executor would not run it again.
			log.warn("Could not delete the invites that have run out: {}", failure.toString());
		}
	}

	/** Whether there is room for another request. */
	boolean roomForRequests() {
		return repository.countRequested(clock.instant()) < MAX_REQUESTED;
	}

	/** How many requests wait for a link. */
	public int requests() {
		return repository.countWaiting();
	}

	/**
	 * Notes that the address asks for an invite. Nothing tells whether it was known.
	 *
	 * @throws ApiException {@code registration_closed} while there is no room
	 */
	void request(String email) {
		transaction.executeWithoutResult(status -> {
			// Requests are counted and added one at a time.
			repository.lock();
			Instant now = clock.instant();
			repository.deleteExpired(now);
			if (repository.countRequested(now) >= MAX_REQUESTED) {
				throw new ApiException(ErrorCode.REGISTRATION_CLOSED);
			}
			repository.request(email, now);
		});
	}

	/**
	 * A new invite with a link.
	 *
	 * @param email null for one without
	 * @throws ApiException {@code invite_exists} if the address has a row
	 */
	Link create(String email) {
		var link = new Link(UUID.randomUUID(), token(), expiry());
		transaction.executeWithoutResult(status -> {
			repository.lock();
			repository.deleteExpired(clock.instant());
			if (!repository.insert(link.id(), email, hash(link.token()), link.expiresAt())) {
				throw new ApiException(ErrorCode.INVITE_EXISTS);
			}
		});
		log.info("The administrator made the invite {}", link.id());
		return link;
	}

	/**
	 * A new link, which approves a request and ends an earlier link.
	 *
	 * @throws ApiException {@code invite_not_found}
	 */
	Link link(UUID id) {
		var link = new Link(id, token(), expiry());
		if (!repository.link(id, hash(link.token()), link.expiresAt(), clock.instant())) {
			throw new ApiException(ErrorCode.INVITE_NOT_FOUND);
		}
		return link;
	}

	/** @throws ApiException {@code login_required} if the account is gone */
	Owned owned(UUID account) {
		Instant now = clock.instant();
		int left = repository.left(account, now).orElseThrow(() -> new ApiException(ErrorCode.LOGIN_REQUIRED));
		return new Owned(left, repository.listOf(account, now));
	}

	/**
	 * A user's new invite, which takes 1 from what is left.
	 *
	 * @throws ApiException {@code no_invites_left}
	 */
	Link createOwn(UUID account) {
		var link = new Link(UUID.randomUUID(), token(), expiry());
		transaction.executeWithoutResult(status -> {
			// One at a time for a user, so that the count holds until the invite is in. This comes
			// before the hold: a lock that is made stronger later can deadlock with a deletion that
			// waits in between.
			repository.lockAccount(account);
			accounts.hold(account);
			if (repository.left(account, clock.instant()).orElse(0) == 0) {
				throw new ApiException(ErrorCode.NO_INVITES_LEFT);
			}
			repository.insertOwn(link.id(), account, hash(link.token()), link.expiresAt());
		});
		log.info("A user made the invite {}", link.id());
		return link;
	}

	/**
	 * Cancels one of the user's own, which gives it back.
	 *
	 * @throws ApiException {@code invite_not_found}, also for one that is someone else's
	 */
	void cancel(UUID account, UUID id) {
		transaction.executeWithoutResult(status -> {
			accounts.hold(account);
			if (!repository.cancel(id, account, clock.instant())) {
				throw new ApiException(ErrorCode.INVITE_NOT_FOUND);
			}
		});
		log.info("A user cancelled the invite {}", id);
	}

	/** How many more the user can make from now on. False if there is no such account. */
	boolean setLeft(UUID account, int left) {
		return transaction.execute(status -> {
			if (!repository.lockAccount(account)) {
				return false;
			}
			repository.setLeft(account, left, clock.instant());
			return true;
		});
	}

	List<InviteRepository.Row> list() {
		return repository.list(clock.instant());
	}

	/**
	 * Refuses requests and cancels invites. It passes over ids that there are none of. A user does not
	 * get back one that is cancelled here.
	 */
	void remove(Collection<UUID> ids) {
		List<UUID> removed = transaction.execute(status -> {
			repository.lockMakers(ids);
			// Read with the accounts locked, as in take.
			Instant now = clock.instant();
			List<InviteRepository.Deleted> deleted = repository.delete(ids);
			// One that has run out is back with its user already.
			deleted.stream()
					.filter(invite -> invite.account() != null && invite.expiresAt().isAfter(now))
					.forEach(invite -> repository.useUp(invite.account()));
			return deleted.stream().map(InviteRepository.Deleted::id).toList();
		});
		if (!removed.isEmpty()) {
			log.info("The administrator removed the invites {}", removed);
		}
	}

	/** Empty if the token, which may be null or anything, opens nothing. */
	Optional<Invite> find(String token) {
		return isToken(token) ? repository.find(hash(token), clock.instant()) : Optional.empty();
	}

	/** As {@link #find}, and uses the invite up, in the transaction of the caller. */
	Optional<Invite> take(String token) {
		if (!isToken(token)) {
			return Optional.empty();
		}
		byte[] hash = hash(token);
		repository.lockMaker(hash);
		// The time only now: who counted the maker's invites before has not seen a later one.
		Optional<Invite> taken = repository.take(hash, clock.instant());
		taken.map(Invite::maker).ifPresent(repository::useUp);
		return taken;
	}

	private Instant expiry() {
		return clock.instant().truncatedTo(ChronoUnit.SECONDS).plus(LIFE);
	}

	private String token() {
		var bytes = new byte[TOKEN_BYTES];
		random.nextBytes(bytes);
		return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
	}

	private static boolean isToken(String token) {
		return token != null && TOKEN.matcher(token).matches();
	}

	private static byte[] hash(String token) {
		try {
			return MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII));
		}
		catch (NoSuchAlgorithmException missing) {
			throw new IllegalStateException(missing);
		}
	}
}
