package sunquizzed.link;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.media.MediaLinks;

/** What users and the administrator do with fetches; {@link FetchWorker} carries them out. */
@Service
class FetchService implements MediaLinks {

	private static final Logger log = LoggerFactory.getLogger(FetchService.class);

	static final int MAX_UNDER_WAY = 3;
	static final int MAX_A_DAY = 30;
	static final Duration LISTED = Duration.ofDays(1);

	private final FetchRepository repository;
	private final Metube metube;
	private final Accounts accounts;
	private final Clock clock;
	private final TransactionTemplate transaction;

	FetchService(FetchRepository repository, Metube metube, Accounts accounts, Clock clock,
			TransactionTemplate transaction) {
		this.repository = repository;
		this.metube = metube;
		this.accounts = accounts;
		this.clock = clock;
		this.transaction = transaction;
	}

	@Override
	public boolean offered() {
		return metube.configured() && repository.enabled();
	}

	/** One at a time, so that requests at once cannot pass the limits together. */
	synchronized Fetch create(UUID account, String video, boolean sound, Double from, Double to) {
		if (!offered()) {
			throw new ApiException(ErrorCode.NOT_FOUND);
		}
		var id = UUID.randomUUID();
		return transaction.execute(status -> {
			accounts.hold(account);
			Instant now = now();
			if (repository.underWay(account) >= MAX_UNDER_WAY
					|| repository.createdSince(account, now.minus(Duration.ofDays(1))) >= MAX_A_DAY) {
				throw new ApiException(ErrorCode.TOO_MANY_LINKS);
			}
			repository.insert(id, account, video, sound, from, to, now);
			log.info("Account {} asks for fetch {}: video {} as {}", account, id, video, sound ? "sound" : "video");
			return repository.find(id).orElseThrow();
		});
	}

	List<Fetch> list(UUID account) {
		return repository.list(account, now().minus(LISTED));
	}

	/** Nothing happens if the account has none of this id. */
	void remove(UUID account, UUID id) {
		repository.remove(id, account, now());
	}

	record Setting(boolean on, String version, boolean keepsFiles) {
	}

	Setting setting() {
		return new Setting(repository.enabled(), metube.version().orElse(null), repository.keepsFiles());
	}

	/** Turned off, what is under way fails. */
	void turn(boolean on) {
		transaction.executeWithoutResult(status -> {
			repository.enable(on);
			if (!on) {
				Instant now = now();
				repository.open().forEach(fetch -> repository.fail(fetch.id(), FetchWorker.UNAVAILABLE, null, now));
			}
		});
		log.info("Fetching from links is turned {}", on ? "on" : "off");
	}

	private Instant now() {
		return clock.instant().truncatedTo(ChronoUnit.MILLIS);
	}
}
