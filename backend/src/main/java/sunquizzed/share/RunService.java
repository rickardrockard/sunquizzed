package sunquizzed.share;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;

import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.game.Nicknames;
import sunquizzed.questiontype.Judging;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/**
 * Playing a shared quiz. Each request locks its run, brings it to where it should be, acts and saves
 * it, in one transaction: of requests at the same moment one comes after the other.
 */
@Service
class RunService {

	static final int MAX_RUNS = 1000;
	static final int MOST_ON_BOARD = 100;
	/** A draft every five seconds, and a few at once, as when the page is left just after one. */
	static final Duration DRAFT_EVERY = Duration.ofSeconds(5);
	static final int DRAFTS_AT_ONCE = 3;

	record Board(String title, int questionCount, boolean open, int finished, List<ShareRepository.Row> leaderboard,
			@JsonInclude(JsonInclude.Include.NON_NULL) ShareRepository.Row me) {
	}

	private static final SecureRandom RANDOM = new SecureRandom();

	private final ShareRepository repository;
	private final QuestionTypes types;
	private final Accounts accounts;
	private final Clock clock;
	private final TransactionTemplate transaction;
	private final StartLimit starts;
	private final RunClock course;

	RunService(ShareRepository repository, QuestionTypes types, Accounts accounts, Clock clock,
			TransactionTemplate transaction, StartLimit starts) {
		this.repository = repository;
		this.types = types;
		this.accounts = accounts;
		this.clock = clock;
		this.transaction = transaction;
		this.starts = starts;
		this.course = new RunClock(types);
	}

	Board board(UUID id, String token) {
		ShareRepository.Share share = share(id);
		return new Board(share.title(), share.questionCount(), share.open(), share.finished(),
				repository.board(id, MOST_ON_BOARD),
				token == null ? null : repository.place(id, token).orElse(null));
	}

	/**
	 * Starts a run, or gives the token of the one that the account or the join id already has.
	 *
	 * @param account null for a guest
	 */
	String start(UUID id, UUID joinId, String sentNickname, String address, UUID account) {
		share(id);
		return transaction.execute(status -> {
			accounts.hold(account);
			// Locks the share: runs begin one at a time, so that no limit is passed.
			int number = repository.nextNumber(id).orElseThrow(() -> new ApiException(ErrorCode.SHARE_NOT_FOUND));
			var existing = repository.existing(id, account, joinId);
			if (existing.isPresent()) {
				status.setRollbackOnly();
				if (existing.get().removed()) {
					throw new ApiException(ErrorCode.PLAYER_REMOVED);
				}
				return existing.get().token();
			}
			String nickname = Nicknames.check(sentNickname);
			ShareRepository.Share share = share(id);
			if (!share.open()) {
				throw new ApiException(ErrorCode.SHARE_CLOSED);
			}
			if (repository.runs(id) >= MAX_RUNS) {
				throw new ApiException(ErrorCode.SHARE_FULL);
			}
			String key = TextChecks.caseless(nickname);
			if (repository.nicknameTaken(id, key)) {
				throw new ApiException(ErrorCode.NICKNAME_TAKEN);
			}
			starts.count(address);
			if (account != null) {
				accounts.rememberNickname(account, nickname);
			}
			var run = new Run();
			run.share = id;
			run.number = number;
			run.account = account;
			run.nickname = nickname;
			if (repository.pages(id, 0).isEmpty()) {
				course.begin(run, repository.question(id, 1), 1, now());
			}
			else {
				course.show(run, 1, now());
			}
			var bytes = new byte[32];
			RANDOM.nextBytes(bytes);
			String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
			// Who has logged in since a guest's run has an account's of its own, without the join id.
			repository.insert(run, token, repository.existing(id, null, joinId).isEmpty() ? joinId : null, key);
			return token;
		});
	}

	RunState state(UUID id, String token) {
		return with(id, token, run -> view(run, token, now()));
	}

	void answer(UUID id, String token, int questionNumber, JsonNode sent) {
		with(id, token, run -> {
			Instant now = now();
			if (run.question == questionNumber && run.answer != null) {
				Asked asked = repository.question(id, run.question);
				// Null for an invalid answer, which is then another one than the stored.
				JsonNode value = types.asks().checkAnswer(asked.design(), sent, new ArrayList<>());
				if (value != null && types.asks().same(asked.design(), run.answer.value(), value)) {
					return null;
				}
				throw new ApiException(
						run.phase == Run.Phase.PAGE ? ErrorCode.QUESTION_CLOSED : ErrorCode.ALREADY_ANSWERED);
			}
			if (run.question != questionNumber || run.phase != Run.Phase.QUESTION_OPEN) {
				throw new ApiException(ErrorCode.QUESTION_CLOSED);
			}
			Asked asked = repository.question(id, run.question);
			var errors = new ArrayList<FieldError>();
			JsonNode value = types.asks().checkAnswer(asked.design(), sent, errors);
			ValidationFailedException.throwIfAny(errors);
			run.answer = new Run.Sent(value, elapsed(run, now), run.step);
			course.close(run, asked, now);
			return null;
		});
	}

	void draft(UUID id, String token, int questionNumber, JsonNode sent) {
		with(id, token, run -> {
			Instant now = now();
			if (run.phase == Run.Phase.PAGE) {
				throw new ApiException(ErrorCode.QUESTION_CLOSED);
			}
			if (run.question == questionNumber && run.answer != null) {
				throw new ApiException(ErrorCode.ALREADY_ANSWERED);
			}
			if (run.question != questionNumber || run.phase != Run.Phase.QUESTION_OPEN) {
				throw new ApiException(ErrorCode.QUESTION_CLOSED);
			}
			Asked asked = repository.question(id, run.question);
			var errors = new ArrayList<FieldError>();
			JsonNode value = types.asks().checkDraft(asked.design(), sent, errors);
			ValidationFailedException.throwIfAny(errors);
			Instant after = run.draftAfter == null || run.draftAfter.isBefore(now) ? now : run.draftAfter;
			if (after.isAfter(now.plus(DRAFT_EVERY.multipliedBy(DRAFTS_AT_ONCE - 1)))) {
				throw new ApiException(ErrorCode.TOO_MANY_ATTEMPTS);
			}
			run.draftAfter = after.plus(DRAFT_EVERY);
			run.draft = value.isEmpty() ? null : value;
			return null;
		});
	}

	/** As a host goes on in a live game, but from a closed question straight to what comes next. */
	void advance(UUID id, String token, String from, int questionNumber, Integer step, Integer page) {
		with(id, token, run -> {
			Instant now = now();
			if (!run.phase.name().equals(from) || run.question != questionNumber) {
				throw new ApiException(ErrorCode.GAME_MOVED_ON);
			}
			switch (run.phase) {
				case QUESTION_OPEN -> {
					Asked asked = repository.question(id, run.question);
					if (step == null && types.asks().steps(asked.design()) > 1) {
						throw new ValidationFailedException(List.of(FieldError.required("/step")));
					}
					if (step != null && step != run.step) {
						throw new ApiException(ErrorCode.GAME_MOVED_ON);
					}
					course.onward(run, asked, now);
				}
				case QUESTION_CLOSED -> {
					if (repository.pages(id, run.question).isEmpty()) {
						nextQuestion(run, now);
					}
					else {
						course.show(run, 1, now);
					}
				}
				case PAGE -> {
					if (page == null) {
						throw new ValidationFailedException(List.of(FieldError.required("/page")));
					}
					// A press that arrives twice takes one step.
					if (page != run.page) {
						throw new ApiException(ErrorCode.GAME_MOVED_ON);
					}
					if (run.page < repository.pages(id, run.question).size()) {
						course.show(run, run.page + 1, now);
					}
					else {
						nextQuestion(run, now);
					}
				}
				// Only time ends the reading.
				case QUESTION_READING, FINISHED -> throw new ApiException(ErrorCode.GAME_MOVED_ON);
			}
			return null;
		});
	}

	/** Shows the question after the latest one, or ends the run if there is none. */
	private void nextQuestion(Run run, Instant now) {
		if (run.question < share(run.share).questionCount()) {
			course.begin(run, repository.question(run.share, run.question + 1), run.question + 1, now);
		}
		else {
			course.finish(run, now);
		}
	}

	/**
	 * Runs {@code action} with the run of the token, locked and brought up to date, and saves it. A
	 * refusal keeps what time had done, as that is not the request's.
	 */
	private <T> T with(UUID id, String token, Function<Run, T> action) {
		var refused = new RuntimeException[1];
		T result = transaction.execute(status -> {
			share(id);
			Run run = (token == null ? Optional.<Run>empty() : repository.lock(id, token))
					.filter(found -> !found.removed)
					.orElseThrow(() -> new ApiException(ErrorCode.PLAYER_REMOVED));
			Instant now = now();
			// Only these move with time; on an info page there may be no question to read.
			if (run.phase == Run.Phase.QUESTION_READING || run.phase == Run.Phase.QUESTION_OPEN) {
				course.bringTo(run, repository.question(id, run.question), now);
			}
			T value = null;
			try {
				value = action.apply(run);
			}
			catch (ApiException refusal) {
				// The action has changed nothing when it refuses.
				refused[0] = refusal;
			}
			repository.save(run, now);
			return value;
		});
		if (refused[0] != null) {
			throw refused[0];
		}
		return result;
	}

	private RunState view(Run run, String token, Instant now) {
		ShareRepository.Share share = share(run.share);
		Integer rank = run.phase == Run.Phase.FINISHED
				? repository.place(run.share, token).map(ShareRepository.Row::rank).orElse(null)
				: null;
		var me = new RunState.Me(run.nickname, run.points, rank);
		if (run.phase == Run.Phase.FINISHED) {
			return new RunState("player", run.phase, share.title(), run.question, share.questionCount(), null, null, me,
					null, null, null, null, null, null, null);
		}
		if (run.phase == Run.Phase.PAGE) {
			List<JsonNode> pages = repository.pages(run.share, run.question);
			var page = new RunState.Page(run.page, pages.size(), "players",
					types.asks().shown(pages.get(run.page - 1), false, false, 1));
			return new RunState("player", run.phase, share.title(), run.question, share.questionCount(), null, null, me,
					null, null, null, null, null, page, run.page < pages.size() ? true : null);
		}
		Asked asked = repository.question(run.share, run.question);
		var design = asked.design();
		boolean reading = run.phase == Run.Phase.QUESTION_READING;
		boolean closed = run.phase == Run.Phase.QUESTION_CLOSED;
		boolean limited = asked.timing() != Timing.NONE;
		int steps = types.asks().steps(design);
		int step = reading ? 1 : run.step;
		Duration limit = course.stepTime(asked, step);
		var question = new RunState.Question(asked.timing(), limited ? limit.toMillis() : null,
				limited && run.phase == Run.Phase.QUESTION_OPEN ? left(now, run.since.plus(limit)) : null,
				reading ? asked.readingTime().toMillis() : null,
				reading ? left(now, run.since.plus(asked.readingTime())) : null,
				Judging.maxPoints(design, asked.maxPoints(), step), steps > 1 ? step : null,
				steps > 1 ? steps : null, "players", types.asks().shown(design, reading, closed, step));
		JsonNode answer = run.answer == null ? null : run.answer.value();
		JsonNode draft = run.phase != Run.Phase.QUESTION_OPEN ? null : run.draft;
		Boolean fromDraft = closed && run.draft != null ? true : null;
		JsonNode solution = null;
		if (closed) {
			solution = types.asks().solution(design);
		}
		else {
			// As the marks of the question are named while it is open.
			answer = types.asks().shownAnswer(design, answer);
			draft = types.asks().shownAnswer(design, draft);
		}
		return new RunState("player", run.phase, share.title(), run.question, share.questionCount(), question, solution,
				me, true, answer, draft, fromDraft,
				closed ? run.result : null, null,
				closed && !repository.pages(run.share, run.question).isEmpty() ? true : null);
	}

	private ShareRepository.Share share(UUID id) {
		return repository.find(id).orElseThrow(() -> new ApiException(ErrorCode.SHARE_NOT_FOUND));
	}

	private static long left(Instant now, Instant then) {
		return Math.max(0, Duration.between(now, then).toMillis());
	}

	private static long elapsed(Run run, Instant now) {
		return Math.max(0, Duration.between(run.openedAt, now).toMillis());
	}

	private Instant now() {
		return clock.instant().truncatedTo(ChronoUnit.MILLIS);
	}
}
