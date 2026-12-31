package sunquizzed.share;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.media.MediaLibrary;
import sunquizzed.questiontype.Judging;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopies;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.quiz.Which;

/** What a host does with shares of quizzes. */
@Service
class ShareService {

	static final int MAX_SHARES = 20;

	/** @param changed whether the quiz is another than the share holds, or gone */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Listed(UUID id, String title, UUID quizId, String readyId, boolean changed, boolean open,
			Instant createdAt, int runs, int finished) {
	}

	private final ShareRepository repository;
	private final QuizCopies quizzes;
	private final QuestionTypes types;
	private final MediaLibrary media;
	private final Accounts accounts;
	private final Clock clock;
	private final TransactionTemplate transaction;

	ShareService(ShareRepository repository, QuizCopies quizzes, QuestionTypes types, MediaLibrary media,
			Accounts accounts, Clock clock, TransactionTemplate transaction) {
		this.repository = repository;
		this.quizzes = quizzes;
		this.types = types;
		this.media = media;
		this.accounts = accounts;
		this.clock = clock;
		this.transaction = transaction;
	}

	/**
	 * Copies a quiz into a new share. One at a time, so that requests at once cannot pass the limit.
	 *
	 */
	synchronized Listed create(UUID account, Which which) {
		var id = UUID.randomUUID();
		// Until the share is there to say that it holds them, no file of the quiz may be removed.
		return media.holding(() -> {
			QuizCopy copy = which.quizId() != null ? quizzes.playableCopy(which.quizId(), account)
					: quizzes.readyCopy(which.readyId(), which.language(), which.smallIslands());
			var questions = questions(copy);
			var files = new LinkedHashSet<String>();
			questions.forEach(question -> files.addAll(types.asks().files(question.design()).values()));
			return transaction.execute(status -> {
				accounts.hold(account);
				if (repository.count(account) >= MAX_SHARES) {
					throw new ApiException(ErrorCode.TOO_MANY_SHARES);
				}
				repository.insert(id, account, which, copy.version(), copy.title(), questions, files,
						clock.instant().truncatedTo(ChronoUnit.MILLIS));
				return listed(repository.find(id).orElseThrow(), account);
			});
		});
	}

	private List<Asked> questions(QuizCopy copy) {
		var questions = new ArrayList<Asked>();
		var faults = new ArrayList<FieldError>();
		for (int i = 0; i < copy.questions().size(); i++) {
			QuizCopy.Question question = copy.questions().get(i);
			// Only designs are shared: the older questions are gone in the same release.
			if (question.design() == null) {
				throw new ApiException(ErrorCode.QUIZ_NOT_PLAYABLE);
			}
			if (!Judging.unjudgeable(question.design()).isEmpty()) {
				faults.add(FieldError.invalid("/questions/" + i));
			}
			Timing timing = question.timing();
			// With several parts, or with clues, speed gives nothing (ADR 0029).
			if (timing == Timing.SPEED && (types.asks().parts(question.design()) > 1
					|| types.asks().steps(question.design()) > 1)) {
				timing = Timing.LIMIT;
			}
			questions.add(new Asked(timing, question.timeLimitSeconds(), question.readingTimeSeconds(),
					question.maxPoints(), question.design()));
		}
		if (!faults.isEmpty()) {
			throw new ApiException(ErrorCode.QUIZ_NOT_SHAREABLE, faults);
		}
		return questions;
	}

	List<Listed> list(UUID account) {
		return repository.list(account).stream().map(share -> listed(share, account)).toList();
	}

	Listed open(UUID account, UUID id, boolean open) {
		if (!repository.open(id, account, open)) {
			throw new ApiException(ErrorCode.SHARE_NOT_FOUND);
		}
		return listed(repository.find(id).orElseThrow(() -> new ApiException(ErrorCode.SHARE_NOT_FOUND)), account);
	}

	/** Nothing happens if the account has no such share. */
	void delete(UUID account, UUID id) {
		repository.delete(id, account);
	}

	void removeRun(UUID account, UUID id, int number) {
		if (repository.find(id).filter(share -> share.account().equals(account)).isEmpty()) {
			throw new ApiException(ErrorCode.SHARE_NOT_FOUND);
		}
		repository.remove(id, number);
	}

	private Listed listed(ShareRepository.Share share, UUID account) {
		return new Listed(share.id(), share.title(), share.quizId(), share.readyId(), changed(share, account),
				share.open(), share.createdAt(), share.runs(), share.finished());
	}

	private boolean changed(ShareRepository.Share share, UUID account) {
		try {
			int now = share.quizId() != null ? quizzes.playableCopy(share.quizId(), account).version()
					: quizzes.readyCopy(share.readyId(), share.language(), share.smallIslands()).version();
			return now != share.version();
		}
		catch (ApiException gone) {
			// Deleted, or no longer playable.
			return true;
		}
	}
}
