package sunquizzed.practice;

import java.time.Clock;
import java.time.Duration;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.questiontype.Answer;
import sunquizzed.questiontype.Asks;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Tally;
import sunquizzed.questiontype.Timing;
import sunquizzed.questiontype.Verdict;
import sunquizzed.quiz.QuizCopies;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Judges as a live game does, but without a clock and without keeping anything of a round: only the
 * best result is stored. What is right leaves this class only from {@link #check}.
 */
@Service
class PracticeService {

	/** A question as while it is open in a live game, without time limit. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Question(JsonNode design, Timing timing, int maxPoints, QuizCopy.Playback playback, Integer step,
			Integer stepCount) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Quiz(int version, String title, Result best, List<Question> questions) {
	}

	/** As the result of a player in a live game. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Judged(double share, int points, Integer right, Integer wrong, Integer missed, JsonNode shares,
			int maxPoints) {
	}

	/** With {@code result}, or with {@code unruled}: the asks whose typed text is to be ruled on. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Checked(JsonNode design, JsonNode solution, Judged result, List<String> unruled) {
	}

	record Kept(Result latest, Result best, boolean better) {
	}

	private record Loaded(int version, QuizCopy copy) {
	}

	/**
	 * One answer, checked.
	 *
	 * @param value empty if there is none
	 * @param rulings by the keys of {@link Asks#keys}
	 * @param unruled the asks that wait for a ruling
	 * @param texts the accepted texts, by key
	 */
	private record Given(JsonNode value, int step, Map<String, Boolean> rulings, List<String> unruled,
			Map<String, String> texts) {
	}

	private final QuizCopies quizzes;
	private final QuestionTypes types;
	private final PracticeRepository repository;
	private final Accounts accounts;
	private final Clock clock;
	private final TransactionTemplate transaction;
	private final JsonMapper json;

	PracticeService(QuizCopies quizzes, QuestionTypes types, PracticeRepository repository, Accounts accounts,
			Clock clock, TransactionTemplate transaction, JsonMapper json) {
		this.quizzes = quizzes;
		this.types = types;
		this.repository = repository;
		this.accounts = accounts;
		this.clock = clock;
		this.transaction = transaction;
		this.json = json;
	}

	Quiz quiz(Which which, UUID account) {
		Loaded loaded = load(which, account);
		QuizCopy copy = loaded.copy();
		return new Quiz(loaded.version(), copy.title(), repository.find(account, which).orElse(null),
				copy.questions().stream().map(question -> shown(question, 1)).toList());
	}

	Question question(Which which, UUID account, Integer version, Integer number, Integer step) {
		require(version, "/version", number, "/number");
		QuizCopy.Question question = numbered(current(which, account, version), number);
		int at = step == null ? 1 : step;
		int steps = types.asks().steps(question.design());
		if (at < 1 || at > steps) {
			throw new ValidationFailedException(List.of(FieldError.outOfRange("/step", 1, steps)));
		}
		return shown(question, at);
	}

	Checked check(Which which, UUID account, Integer version, Integer number, Integer step, JsonNode answer,
			JsonNode rulings) {
		require(version, "/version", number, "/number");
		QuizCopy.Question question = numbered(current(which, account, version), number);
		var errors = new ArrayList<FieldError>();
		Given given = given(question.design(), step, answer, rulings, "", errors);
		ValidationFailedException.throwIfAny(errors);
		Asks asks = types.asks();
		JsonNode design = question.design();
		JsonNode closed = asks.shown(design, false, true, given.step());
		JsonNode solution = asks.solution(design, given.texts(), given.rulings());
		return given.unruled().isEmpty() ? new Checked(closed, solution, judge(question, given), null)
				: new Checked(closed, solution, null, given.unruled());
	}

	/** @param answers one for each question, null for one without an answer */
	Kept results(Which which, UUID account, Integer version, List<PracticeController.Entry> answers) {
		require(version, "/version", answers, "/answers");
		List<QuizCopy.Question> questions = current(which, account, version).questions();
		if (answers.size() != questions.size()) {
			throw new ValidationFailedException(List.of(FieldError.mismatch("/answers")));
		}
		var errors = new ArrayList<FieldError>();
		int right = 0;
		int parts = 0;
		int points = 0;
		int maxPoints = 0;
		for (int i = 0; i < questions.size(); i++) {
			QuizCopy.Question question = questions.get(i);
			PracticeController.Entry entry = answers.get(i);
			int count = types.asks().parts(question.design());
			parts += count;
			// Every part can give the question's points, at the first step.
			maxPoints += count * question.maxPoints();
			if (entry == null) {
				continue;
			}
			Given given = given(question.design(), entry.step(), entry.answer(), entry.rulings(), "/answers/" + i,
					errors);
			if (given == null) {
				continue;
			}
			// A text without a ruling is wrong.
			given.unruled().forEach(ask -> types.asks()
					.keys(question.design(), given.value())
					.stream()
					.filter(key -> key.startsWith(ask + ":"))
					.forEach(key -> given.rulings().put(key, false)));
			Judged judged = judge(question, given);
			right += judged.right() != null ? judged.right() : judged.share() > 0 ? 1 : 0;
			points += judged.points();
		}
		ValidationFailedException.throwIfAny(errors);
		Result latest = new Result(right, parts, points, maxPoints, clock.instant().truncatedTo(ChronoUnit.MILLIS));
		try {
			return transaction.execute(status -> {
				accounts.hold(account);
				boolean better = repository.keep(account, which, version, latest);
				return new Kept(latest, repository.find(account, which).orElseThrow(), better);
			});
		}
		catch (DataIntegrityViolationException gone) {
			// The quiz was deleted after it was read.
			throw new ApiException(ErrorCode.QUIZ_NOT_FOUND);
		}
	}

	List<PracticeRepository.Listed> best(UUID account) {
		return repository.list(account);
	}

	private static void require(Object first, String firstPointer, Object second, String secondPointer) {
		var errors = new ArrayList<FieldError>();
		if (first == null) {
			errors.add(FieldError.required(firstPointer));
		}
		if (second == null) {
			errors.add(FieldError.required(secondPointer));
		}
		ValidationFailedException.throwIfAny(errors);
	}

	private Loaded load(Which which, UUID account) {
		QuizCopy copy;
		int version;
		if (which.quizId() != null) {
			copy = quizzes.playableCopy(which.quizId(), account);
			version = copy.version();
		}
		else {
			copy = quizzes.readyCopy(which.readyId(), which.language(), which.smallIslands());
			// The version of one language stands for all: it changes with the content only.
			version = which.language().equals("en") ? copy.version()
					: quizzes.readyCopy(which.readyId(), "en", which.smallIslands()).version();
		}
		// Only designs are practised: the older questions are gone in the same release.
		if (copy.questions().stream().anyMatch(question -> question.design() == null)) {
			throw new ApiException(ErrorCode.QUIZ_NOT_PLAYABLE);
		}
		return new Loaded(version, copy);
	}

	private QuizCopy current(Which which, UUID account, int version) {
		Loaded loaded = load(which, account);
		if (loaded.version() != version) {
			throw new ApiException(ErrorCode.QUIZ_CHANGED);
		}
		return loaded.copy();
	}

	private static QuizCopy.Question numbered(QuizCopy copy, int number) {
		if (number < 1 || number > copy.questions().size()) {
			throw new ValidationFailedException(
					List.of(FieldError.outOfRange("/number", 1, copy.questions().size())));
		}
		return copy.questions().get(number - 1);
	}

	private Question shown(QuizCopy.Question question, int step) {
		int steps = types.asks().steps(question.design());
		return new Question(types.asks().shown(question.design(), false, false, step), Timing.NONE,
				maxPoints(question, step), QuizCopy.Playback.PLAYERS, steps > 1 ? step : null,
				steps > 1 ? steps : null);
	}

	/** What a right part, or a right answer, gives at a step. */
	private static int maxPoints(QuizCopy.Question question, int step) {
		return step > 1 ? question.design().path("stepPoints").path(step - 2).asInt() : question.maxPoints();
	}

	/**
	 * Checks an answer and the rulings on it, adding every fault below {@code pointer}.
	 *
	 * @return null if there are faults
	 */
	private Given given(JsonNode design, Integer step, JsonNode answer, JsonNode rulings, String pointer,
			List<FieldError> errors) {
		Asks asks = types.asks();
		int before = errors.size();
		int at = step == null ? 1 : step;
		int steps = asks.steps(design);
		if (at < 1 || at > steps) {
			errors.add(FieldError.outOfRange(pointer + "/step", 1, steps));
		}
		JsonNode value = json.createObjectNode();
		if (answer != null && !answer.isNull()) {
			var faults = new ArrayList<FieldError>();
			value = asks.checkAnswer(design, answer, faults);
			faults.forEach(
					fault -> errors.add(new FieldError(pointer + fault.pointer(), fault.code(), fault.params())));
			if (value == null) {
				return null;
			}
		}
		// What needs a ruling is a typed text that is not listed: by ask, its key.
		var waiting = new LinkedHashMap<String, String>();
		for (String key : asks.keys(design, value)) {
			// The id of an ask holds no colon.
			String ask = key.substring(0, key.indexOf(':'));
			if (asks.share(design, ask, value, Map.of()) == null) {
				waiting.put(ask, key);
			}
		}
		var ruled = new HashMap<String, Boolean>();
		var texts = new LinkedHashMap<String, String>();
		if (rulings != null && !rulings.isNull()) {
			if (!(rulings instanceof ObjectNode sent)) {
				throw new ApiException(ErrorCode.MALFORMED_REQUEST);
			}
			for (var ruling : sent.properties()) {
				if (ruling.getValue().isNull()) {
					continue;
				}
				if (!ruling.getValue().isBoolean()) {
					throw new ApiException(ErrorCode.MALFORMED_REQUEST);
				}
				String key = waiting.remove(ruling.getKey());
				if (key == null) {
					errors.add(FieldError.unknown(pointer + "/rulings/"
							+ ruling.getKey().replace("~", "~0").replace("/", "~1")));
					// Only the first: a large request is not to give a far larger answer.
					break;
				}
				ruled.put(key, ruling.getValue().asBoolean());
				if (ruling.getValue().asBoolean()) {
					texts.put(key, value.path(ruling.getKey()).asString());
				}
			}
		}
		return errors.size() > before ? null
				: new Given(value, at, ruled, List.copyOf(waiting.keySet()), texts);
	}

	/** As a live game judges (ADR 0029), with the timing {@code none}. Every text must be ruled on. */
	private Judged judge(QuizCopy.Question question, Given given) {
		JsonNode design = question.design();
		Verdict verdict = types.asks()
				.judge(design, List.of(new Answer(given.value(), Duration.ZERO, 0, null)), given.rulings())
				.getFirst();
		int maxPoints = maxPoints(question, given.step());
		Tally tally = verdict.tally();
		if (tally == null) {
			return new Judged(verdict.share(), types.points(maxPoints, verdict.share(), Timing.NONE, Duration.ZERO,
					Duration.ofSeconds(question.timeLimitSeconds()), 0), null, null, null, null, maxPoints);
		}
		return new Judged(verdict.share(), types.points(maxPoints, tally, design.path("minus")), tally.right(),
				tally.wrong(), tally.missed(), types.asks().shares(design, given.value(), given.rulings()),
				maxPoints);
	}
}
