package sunquizzed.quiz;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.media.MediaLibrary;
import sunquizzed.questiontype.QuestionType;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.QuestionValues;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Every change of a quiz starts by raising its version from the one that the client saw
 * ({@link #claim}). That locks the quiz row until the transaction ends, so changes of one quiz run
 * one after the other, and what a change reads after it cannot be altered by another. A refused
 * change is rolled back, version and all.
 *
 * <p>A quiz has an owner or none, and each method takes who is asking: an account, or null for a
 * guest. A quiz of anyone else is {@code quiz_not_found}, like one that does not exist; a guest has
 * the quizzes without an owner. A change holds the account first, see {@link Accounts#hold}.
 *
 * <p>Errors are reported in the order of the contract: the request itself, {@code quiz_not_found},
 * {@code quiz_changed}, and then what depends on the stored questions.
 */
@Service
class QuizService {

	static final int MAX_QUESTIONS = 100;
	/** Quizzes that one account may make (ADR 0020). One that has more keeps them. */
	static final int MAX_QUIZZES_PER_ACCOUNT = 200;

	private final QuizRepository repository;
	private final QuestionTypes types;
	private final Clock clock;
	private final Accounts accounts;
	private final MediaLibrary media;
	private final ReadyQuizzes ready;

	QuizService(QuizRepository repository, QuestionTypes types, Clock clock, Accounts accounts,
			MediaLibrary media, ReadyQuizzes ready) {
		this.ready = ready;
		this.accounts = accounts;
		this.media = media;
		this.repository = repository;
		this.types = types;
		this.clock = clock;
	}

	List<QuizSummary> list(UUID owner) {
		return repository.list(owner);
	}

	/**
	 * Deliberately no transaction of its own: the quiz is read before its questions, so under a
	 * simultaneous change the version can only be too old.
	 */
	Quiz get(UUID quizId, UUID owner) {
		return repository.find(quizId, owner).orElseThrow(() -> new ApiException(ErrorCode.QUIZ_NOT_FOUND));
	}

	/** As {@link #get}, whoever has it: for the administrator. */
	Quiz getAnyones(UUID quizId) {
		return get(quizId, ownerOf(quizId));
	}

	/**
	 * As {@link #delete}, whoever has it and whatever its version: for the administrator. A running
	 * game goes on.
	 */
	@Transactional
	void deleteAnyones(UUID quizId) {
		UUID owner = ownerOf(quizId);
		// As in claim, the account first. Its deletion takes the quiz along.
		if (owner != null && !accounts.holdIfPresent(owner) || !repository.lock(quizId, owner)) {
			throw new ApiException(ErrorCode.QUIZ_NOT_FOUND);
		}
		media.release(repository.questionIds(quizId));
		repository.delete(quizId);
	}

	private UUID ownerOf(UUID quizId) {
		return repository.ownerOf(quizId).orElseThrow(() -> new ApiException(ErrorCode.QUIZ_NOT_FOUND)).account();
	}

	@Transactional
	Quiz create(NewQuizRequest request, UUID owner) {
		if (request.readyId() == null) {
			return insert(RequestChecks.title(new TitleRequest(request.title())), owner);
		}
		if (request.title() != null) {
			throw new ValidationFailedException(List.of(FieldError.invalid("/title")));
		}
		return copy(ready.get(request.readyId(), request.language(),
				!Boolean.FALSE.equals(request.smallIslands())), owner);
	}

	/** An own quiz like a ready one, which no new version of the app changes. */
	private Quiz copy(ReadyQuizzes.ReadyQuiz quiz, UUID owner) {
		UUID id = insert(quiz.title(), owner).id();
		repository.change(id, null, quiz.timing(), quiz.playback());
		for (ReadyQuizzes.Question question : quiz.questions()) {
			var errors = new ArrayList<FieldError>();
			JsonNode design = types.asks().check(question.design(), errors);
			ValidationFailedException.throwIfAny(errors);
			repository.insertQuestion(id, UUID.randomUUID(), new NewQuestion(null, null, question.timeLimitSeconds(),
					question.readingTimeSeconds(), question.maxPoints(), null, design, Map.of()));
		}
		SizeLimits.checkPlayable(repository.sizes(id));
		return get(id, owner);
	}

	private Quiz insert(String title, UUID owner) {
		UUID id = UUID.randomUUID();
		accounts.hold(owner);
		if (owner != null && repository.countForUpdate(owner) >= MAX_QUIZZES_PER_ACCOUNT) {
			throw new ApiException(ErrorCode.TOO_MANY_QUIZZES);
		}
		repository.insert(id, title, now(), owner);
		return get(id, owner);
	}

	@Transactional
	Quiz change(UUID quizId, int version, QuizChangeRequest request, UUID owner) {
		RequestChecks.QuizChange change = RequestChecks.change(request);
		claim(quizId, version, owner);
		if (change.timing() != null) {
			// Questions left at the default follow it, so that a quiz does not mix 1 and 1000 points.
			int before = defaultPoints(repository.timing(quizId));
			int after = defaultPoints(change.timing());
			if (before != after) {
				repository.repoint(quizId, before, after);
			}
		}
		repository.change(quizId, change.title(), change.timing(), change.playback());
		return get(quizId, owner);
	}

	/** What a new question of a quiz is worth: with a time bonus there is something to divide. */
	private static int defaultPoints(Timing quizTiming) {
		return quizTiming == Timing.SPEED ? 1000 : 1;
	}

	@Transactional
	void delete(UUID quizId, int version, UUID owner) {
		// Locks the quiz, so that no question is added meanwhile.
		claim(quizId, version, owner);
		media.release(repository.questionIds(quizId));
		repository.delete(quizId);
	}

	@Transactional
	Quiz addQuestion(UUID quizId, int version, QuestionRequest request, UUID owner) {
		var errors = new ArrayList<FieldError>();
		UUID id = RequestChecks.id(request.id());
		if (id == null) {
			errors.add(FieldError.required("/id"));
		}
		NewQuestion question = check(request, errors, owner, null);
		claim(quizId, version, owner);
		if (repository.questionCount(quizId) >= MAX_QUESTIONS) {
			errors.add(FieldError.tooMany("", MAX_QUESTIONS));
		}
		int faults = errors.size();
		question = withFiles(question, owner, errors);
		if (errors.size() > faults) {
			// Before anything is stored: a name that is no file's may not even fit in the database.
			throw new ValidationFailedException(errors);
		}
		long before = repository.sizes(quizId).total();
		// The database decides whether the id is free: another quiz may be adding it right now.
		if (!repository.insertQuestion(quizId, id, question)) {
			errors.add(FieldError.duplicate("/id"));
		}
		ValidationFailedException.throwIfAny(errors);
		// Measured as stored; a refusal takes the question back, with the rest of the change.
		SizeLimits.checkStored(repository.size(id), before, repository.sizes(quizId).total());
		media.setUses(id, question.files());
		return get(quizId, owner);
	}

	@Transactional
	Quiz replaceQuestion(UUID quizId, UUID questionId, int version, QuestionRequest request,
			UUID owner) {
		NewQuestion question = check(request, new ArrayList<>(), owner,
				repository.typeOf(quizId, questionId, owner).orElse(null));
		claim(quizId, version, owner);
		var errors = new ArrayList<FieldError>();
		question = withFiles(question, owner, errors);
		ValidationFailedException.throwIfAny(errors);
		long before = repository.sizes(quizId).total();
		if (!repository.updateQuestion(quizId, questionId, question)) {
			throw new ApiException(ErrorCode.QUESTION_NOT_FOUND);
		}
		SizeLimits.checkStored(repository.size(questionId), before, repository.sizes(quizId).total());
		media.setUses(questionId, question.files());
		return get(quizId, owner);
	}

	@Transactional
	Quiz deleteQuestion(UUID quizId, UUID questionId, int version, UUID owner) {
		claim(quizId, version, owner);
		// Only if it is this quiz's: a question of another is not to lose its files.
		if (repository.questionIds(quizId).contains(questionId)) {
			media.release(List.of(questionId));
		}
		if (!repository.deleteQuestion(quizId, questionId)) {
			throw new ApiException(ErrorCode.QUESTION_NOT_FOUND);
		}
		return get(quizId, owner);
	}

	@Transactional
	Quiz reorder(UUID quizId, int version, QuestionOrderRequest request, UUID owner) {
		List<UUID> order = RequestChecks.questionOrder(request);
		claim(quizId, version, owner);
		List<UUID> stored = repository.questionIds(quizId);
		// The same size and the same set, so every question is there exactly once.
		if (order.size() != stored.size() || !new HashSet<>(order).equals(new HashSet<>(stored))) {
			throw new ValidationFailedException(List.of(FieldError.mismatch("/questionIds")));
		}
		repository.reorder(quizId, order);
		return get(quizId, owner);
	}

	/**
	 * Checks everything that needs no stored question, and throws if there is any fault.
	 *
	 * @param kept the type that the question has already, which it may keep, or null
	 */
	private NewQuestion check(QuestionRequest request, List<FieldError> errors, UUID owner, UUID kept) {
		// First: a value that is no timing at all makes the request malformed.
		Timing timing = RequestChecks.timing(request.timing());
		boolean designed = sent(request.design());
		boolean typed = sent(request.typeId()) || request.content() != null || sent(request.input())
				|| sent(request.scoring());
		// One kind or the other: with both or neither, nothing else is told apart.
		if (designed == typed) {
			errors.add(FieldError.invalid("/design"));
			RequestChecks.timeAndPoints(request, errors);
			throw new ValidationFailedException(errors);
		}
		if (designed) {
			RequestChecks.timeAndPoints(request, errors);
			JsonNode design = types.asks().check(request.design(), errors);
			if (design != null && request.maxPoints() != null) {
				types.asks().checkPoints(design, request.maxPoints(), errors);
			}
			ValidationFailedException.throwIfAny(errors);
			return new NewQuestion(null, timing, request.timeLimitSeconds(), request.readingTimeSeconds(),
					request.maxPoints(), null, design, types.asks().files(design));
		}
		UUID typeId = RequestChecks.id(request.typeId());
		QuestionType type = typeId == null ? null
				: (typeId.equals(kept) ? types.findUsable(typeId) : types.findUsable(typeId, owner)).orElse(null);
		if (typeId == null) {
			errors.add(FieldError.required("/typeId"));
		}
		else if (type == null) {
			errors.add(FieldError.unknown("/typeId"));
		}
		RequestChecks.timeAndPoints(request, errors);
		QuestionValues values = types.check(type,
				new QuestionValues(request.content(), request.input(), request.scoring()), errors);
		ValidationFailedException.throwIfAny(errors);
		var files = new LinkedHashMap<String, String>();
		types.files(type, request.content())
				.forEach((index, name) -> files.put("/content/" + index + "/file", name));
		return new NewQuestion(typeId, timing, request.timeLimitSeconds(), request.readingTimeSeconds(),
				request.maxPoints(), values, null, files);
	}

	private static boolean sent(JsonNode value) {
		return value != null && !value.isNull();
	}

	/**
	 * Checks that the files are the owner's, and fills in the size of each image. After
	 * {@link #claim}, so that every change locks the quiz before the files.
	 */
	private NewQuestion withFiles(NewQuestion question, UUID owner, List<FieldError> errors) {
		media.lock(question.named().values(), owner);
		var sizes = new LinkedHashMap<String, MediaLibrary.Size>();
		question.named().forEach((pointer, name) -> media.find(name, owner).ifPresentOrElse(size -> {
			// A design takes pictures only; they alone have a size.
			if (question.design() != null && size.width() == null) {
				errors.add(FieldError.invalid(pointer));
			}
			sizes.put(pointer, size);
		}, () -> errors.add(FieldError.unknown(pointer))));
		sizes.values().removeIf(size -> size.width() == null);
		return sized(question, sizes);
	}

	/** With the width and height of each image, which only the server says. */
	private NewQuestion sized(NewQuestion question, Map<String, MediaLibrary.Size> sizes) {
		if (question.design() != null) {
			var found = new HashMap<String, int[]>();
			sizes.forEach((pointer, size) -> found.put(pointer, new int[] { size.width(), size.height() }));
			return question.with(null, types.asks().sized(question.design(), found));
		}
		var content = new ArrayList<>(question.values().content());
		sizes.forEach((pointer, size) -> {
			int index = Integer.parseInt(pointer.split("/")[2]);
			ObjectNode value = (ObjectNode) content.get(index).deepCopy();
			content.set(index, value.put("width", size.width()).put("height", size.height()));
		});
		return question.with(new QuestionValues(content, question.values().input(), question.values().scoring()),
				null);
	}

	private void claim(UUID quizId, int version, UUID owner) {
		accounts.hold(owner);
		if (!repository.raiseVersion(quizId, version, now(), owner)) {
			throw refusal(quizId, owner);
		}
	}

	private ApiException refusal(UUID quizId, UUID owner) {
		return new ApiException(repository.exists(quizId, owner) ? ErrorCode.QUIZ_CHANGED : ErrorCode.QUIZ_NOT_FOUND);
	}

	private Instant now() {
		return clock.instant().truncatedTo(ChronoUnit.MILLIS);
	}

	/**
	 * A checked question that is about to be stored: with {@code values} of a type, or with a
	 * {@code design}.
	 *
	 * @param named the names of the files that it uses, by where they are in the request
	 */
	record NewQuestion(UUID typeId, Timing timing, int timeLimitSeconds, int readingTimeSeconds, int maxPoints,
			QuestionValues values, JsonNode design, Map<String, String> named) {

		List<String> files() {
			return List.copyOf(named.values());
		}

		NewQuestion with(QuestionValues otherValues, JsonNode otherDesign) {
			return new NewQuestion(typeId, timing, timeLimitSeconds, readingTimeSeconds, maxPoints, otherValues,
					otherDesign, named);
		}
	}
}
